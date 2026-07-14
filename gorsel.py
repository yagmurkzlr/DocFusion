from fastapi import UploadFile, File, Form
from fastapi.responses import FileResponse, JSONResponse
from typing import List
import os
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from docx import Document
from docx.shared import Inches
from openpyxl import Workbook
import pytesseract
import threading
import cv2
import numpy as np
import re
import easyocr
import fitz


IMAGE_JOBS = {}
MAX_WORKERS = min(16, os.cpu_count() or 4)
EASYOCR_READERS = {}


def register_gorsel_routes(app, save_upload_file, make_zip, add_history, OUTPUT_FOLDER):

    def unique_path(filename):
        return os.path.join(OUTPUT_FOLDER, f"{uuid.uuid4().hex}_{filename}")

    def safe_name(filename):
        return os.path.splitext(filename)[0].replace(" ", "_")

    def open_image(path):
        img = Image.open(path)

        if img.mode not in ("RGB",):
            img = img.convert("RGB")

        return img

    def read_cv_image(path):
        data = np.fromfile(path, dtype=np.uint8)
        img = cv2.imdecode(data, cv2.IMREAD_COLOR)

        if img is None:
            raise RuntimeError("Görsel okunamadı. Dosya yolu veya format desteklenmiyor.")

        return img


    def normalize_lang(lang):
        lang_map = {
            "tr": "tur",
            "turkish": "tur",
            "türkçe": "tur",
            "en": "eng",
            "english": "eng"
        }
        return lang_map.get(lang.lower(), lang)
    
    def preprocess_variants_for_ocr(input_path):
        img = read_cv_image(input_path)

        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

        gray = cv2.fastNlMeansDenoising(
            gray,
            None,
            h=18,
            templateWindowSize=7,
            searchWindowSize=21
        )

        gray = cv2.resize(
            gray,
            None,
            fx=2.5,
            fy=2.5,
            interpolation=cv2.INTER_CUBIC
        )

        blur = cv2.GaussianBlur(gray, (0, 0), 3)

        sharp = cv2.addWeighted(
            gray,
            1.6,
            blur,
            -0.6,
            0
        )

        adaptive = cv2.adaptiveThreshold(
            sharp,
            255,
            cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
            cv2.THRESH_BINARY,
            31,
            11
        )

        _, otsu = cv2.threshold(
            sharp,
            0,
            255,
            cv2.THRESH_BINARY + cv2.THRESH_OTSU
        )

        variants = [sharp, adaptive, otsu]

        result = []

        for image in variants:

            coords = np.column_stack(np.where(image < 255))

            if len(coords) > 0:

                angle = cv2.minAreaRect(coords)[-1]

                if angle < -45:
                    angle = -(90 + angle)
                else:
                    angle = -angle

                if abs(angle) < 15:

                    h, w = image.shape

                    center = (w // 2, h // 2)

                    matrix = cv2.getRotationMatrix2D(
                        center,
                        angle,
                        1.0
                    )

                    image = cv2.warpAffine(
                        image,
                        matrix,
                        (w, h),
                        flags=cv2.INTER_CUBIC,
                        borderMode=cv2.BORDER_REPLICATE
                    )

            result.append(Image.fromarray(image))

        return result

    
    def clean_ocr_text(text):
        text = text.replace("\x0c", "")
        text = re.sub(r"[ \t]+", " ", text)
        text = re.sub(r"\n{3,}", "\n\n", text)
        return text.strip()

    def score_ocr_text(text):
        text = clean_ocr_text(text)

        if not text:
            return 0

        letters = sum(ch.isalpha() for ch in text)
        digits = sum(ch.isdigit() for ch in text)
        spaces = text.count(" ")
        bad_chars = sum(1 for ch in text if ch in "|[]{}<>~^`")

        return (letters * 2) + digits + spaces - (bad_chars * 4)

    def detect_document_type(input_path):
        img = read_cv_image(input_path)
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

        thresh = cv2.threshold(
            gray,
            180,
            255,
            cv2.THRESH_BINARY_INV
        )[1]

        horizontal_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (40, 1))
        vertical_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 40))

        horizontal = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, horizontal_kernel)
        vertical = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, vertical_kernel)

        table_mask = cv2.add(horizontal, vertical)
        line_pixels = cv2.countNonZero(table_mask)
        total_pixels = img.shape[0] * img.shape[1]

        ratio = line_pixels / total_pixels

        if ratio > 0.01:
            return "table"

        h, w = gray.shape

        if h > w * 1.3:
            return "document"

        return "general"

    def tesseract_confidence_ocr(img, lang="tur", psm=6):
        lang = normalize_lang(lang)

        config = (
            f"--oem 3 --psm {psm} "
            "-c preserve_interword_spaces=1"
        )

        data = pytesseract.image_to_data(
            img,
            lang=lang,
            config=config,
            output_type=pytesseract.Output.DICT
        )

        words = []

        for i in range(len(data["text"])):
            text = data["text"][i].strip()

            try:
                conf = float(data["conf"][i])
            except:
                conf = -1

            if text and conf >= 35:
                words.append(text)

        return clean_ocr_text(" ".join(words))

    def easyocr_text(input_path, lang="tur"):
        reader = get_easyocr_reader(lang)
        results = reader.readtext(
            input_path,
            detail=1,
            paragraph=True
        )

        texts = []

        for result in results:
            if len(result) >= 2:
                texts.append(result[1])

        return clean_ocr_text("\n".join(texts))

    def ultra_ocr(input_path, lang="tur"):
        lang = normalize_lang(lang)

        doc_type = detect_document_type(input_path)

        if doc_type == "table":
            psm_modes = [6, 11, 4]
        elif doc_type == "document":
            psm_modes = [3, 4, 6]
        else:
            psm_modes = [6, 11, 3]

        best_text = ""
        best_score = -1

        images = preprocess_variants_for_ocr(input_path)

        for img in images:
            for psm in psm_modes:
                text = tesseract_confidence_ocr(
                    img,
                    lang=lang,
                    psm=psm
                )

                score = score_ocr_text(text)

                if score > best_score:
                    best_score = score
                    best_text = text


        if best_score < 100:

            try:
                easy_text = easyocr_text(input_path, lang=lang)
                easy_score = score_ocr_text(easy_text)

                if easy_score > best_score:
                    best_score = easy_score
                    best_text = easy_text

            except Exception:
                pass

        return clean_ocr_text(best_text)



    def get_easyocr_reader(lang):
        lang = normalize_lang(lang)

        if lang == "tur":
            langs = ["tr", "en"]
        else:
            langs = ["en"]

        key = "_".join(langs)

        if key not in EASYOCR_READERS:
            EASYOCR_READERS[key] = easyocr.Reader(
                langs,
                gpu=False
            )

        return EASYOCR_READERS[key]

    


    def make_single_zip(files, zip_name="gorsel_cikti.zip"):
        zip_path = unique_path(zip_name)

        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zipf:
            for file in files:
                if os.path.exists(file):
                    zipf.write(file, os.path.basename(file))

        return zip_path

    def update_job(job_id, status=None, progress=None, message=None, download_url=None):
        if job_id not in IMAGE_JOBS:
            IMAGE_JOBS[job_id] = {}

        if status is not None:
            IMAGE_JOBS[job_id]["status"] = status
        if progress is not None:
            IMAGE_JOBS[job_id]["progress"] = progress
        if message is not None:
            IMAGE_JOBS[job_id]["message"] = message
        if download_url is not None:
            IMAGE_JOBS[job_id]["download_url"] = download_url

    def ocr_cell_from_image(cell_img, lang="tur"):
        gray = cv2.cvtColor(cell_img, cv2.COLOR_BGR2GRAY)
        gray = cv2.resize(gray, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)

        text = pytesseract.image_to_string(
            Image.fromarray(gray),
            lang=normalize_lang(lang),
            config="--oem 3 --psm 6"
        )

        return " ".join(clean_ocr_text(text).split())

    
    def extract_table_from_image(input_path, lang="tur"):
        img = read_cv_image(input_path)

        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        gray = cv2.fastNlMeansDenoising(gray, None, 18, 7, 21)

        # Otomatik eğiklik düzeltme
        thresh_for_angle = cv2.threshold(
            gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU
        )[1]

        coords = np.column_stack(np.where(thresh_for_angle > 0))

        if len(coords) > 0:
            angle = cv2.minAreaRect(coords)[-1]

            if angle < -45:
                angle = -(90 + angle)
            else:
                angle = -angle

            if abs(angle) < 15:
                h, w = img.shape[:2]
                center = (w // 2, h // 2)
                matrix = cv2.getRotationMatrix2D(center, angle, 1.0)

                img = cv2.warpAffine(
                    img,
                    matrix,
                    (w, h),
                    flags=cv2.INTER_CUBIC,
                    borderMode=cv2.BORDER_REPLICATE
                )

                gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

        # Kontrast ve tablo çizgisi hazırlığı
        thresh = cv2.adaptiveThreshold(
            gray,
            255,
            cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
            cv2.THRESH_BINARY_INV,
            31,
            11
        )

        horizontal_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (40, 1))
        vertical_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 40))

        horizontal = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, horizontal_kernel)
        vertical = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, vertical_kernel)

        table_mask = cv2.add(horizontal, vertical)

        h_projection = np.sum(horizontal, axis=1)
        v_projection = np.sum(vertical, axis=0)

        y_lines = [i for i, v in enumerate(h_projection) if v > 255 * 80]
        x_lines = [i for i, v in enumerate(v_projection) if v > 255 * 80]

        def merge_lines(lines, gap=12):
            merged = []

            for line in lines:
                if not merged or line - merged[-1][-1] > gap:
                    merged.append([line])
                else:
                    merged[-1].append(line)

            return [int(sum(group) / len(group)) for group in merged]

        y_lines = merge_lines(y_lines)
        x_lines = merge_lines(x_lines)

        if len(x_lines) < 2 or len(y_lines) < 2:
            return None

        table_data = []

        for r in range(len(y_lines) - 1):
            row_data = []

            for c in range(len(x_lines) - 1):
                x1, x2 = x_lines[c], x_lines[c + 1]
                y1, y2 = y_lines[r], y_lines[r + 1]

                if x2 - x1 < 20 or y2 - y1 < 15:
                    row_data.append("")
                    continue

                cell_img = img[y1 + 5:y2 - 5, x1 + 5:x2 - 5]
                text = ocr_cell_from_image(cell_img, lang=lang)
                row_data.append(text)

            table_data.append(row_data)

        return table_data


    @app.get("/image-progress/{job_id}")
    async def image_progress(job_id: str):
        job = IMAGE_JOBS.get(job_id)

        if not job:
            return JSONResponse({"error": "Job bulunamadı."}, status_code=404)

        return job

    # -------------------------------
    # RESİM -> PDF
    # -------------------------------
    @app.post("/image-to-pdf")
    async def image_to_pdf(files: List[UploadFile] = File(...)):
        try:
            saved_files = [save_upload_file(file) for file in files]
            output_files = []

            def convert(item):
                input_path, original_name = item

                base = safe_name(original_name)
                output_path = unique_path(f"{base}.pdf")

                try:
                    img = Image.open(input_path)

                    if img.mode != "RGB":
                        img = img.convert("RGB")

                    img.save(
                        output_path,
                        format="PDF",
                        resolution=300.0  )

                    img.close()

                except Exception as e:
                    raise RuntimeError(
                        f"{original_name} dönüştürülemedi: {str(e)}"
                    )

                return output_path

            with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
                output_files = list(executor.map(convert, saved_files))

            zip_path = make_single_zip(output_files, "resim_pdf_cikti.zip")
            add_history("Resim → PDF", [name for _, name in saved_files], zip_path)

            return FileResponse(
                zip_path,
                filename="resim_pdf_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    # -------------------------------
    # RESİM -> WORD
    # -------------------------------
    @app.post("/image-to-word")
    async def image_to_word(
        files: List[UploadFile] = File(...),
        lang: str = Form("tur")
    ):
        try:
            saved_files = [save_upload_file(file) for file in files]
            output_files = []

            def ocr_cell(cell_img):
                gray = cv2.cvtColor(cell_img, cv2.COLOR_BGR2GRAY)
                gray = cv2.resize(gray, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)

                text = pytesseract.image_to_string(
                    Image.fromarray(gray),
                    lang=normalize_lang(lang),
                    config="--oem 3 --psm 6"
                )

                return " ".join(clean_ocr_text(text).split())

            def convert(item):
                input_path, original_name = item
                base = safe_name(original_name)
                output_path = unique_path(f"{base}.docx")

                img = read_cv_image(input_path)

                if img is None:
                    raise RuntimeError("Görsel okunamadı.")

                gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
                thresh = cv2.threshold(
                    gray, 180, 255,
                    cv2.THRESH_BINARY_INV
                )[1]

                horizontal_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (40, 1))
                vertical_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 40))

                horizontal = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, horizontal_kernel)
                vertical = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, vertical_kernel)

                table_mask = cv2.add(horizontal, vertical)

                contours, _ = cv2.findContours(
                    table_mask,
                    cv2.RETR_EXTERNAL,
                    cv2.CHAIN_APPROX_SIMPLE
                )

                table_boxes = []

                for cnt in contours:
                    x, y, w, h = cv2.boundingRect(cnt)

                    if w > 200 and h > 100:
                        table_boxes.append((x, y, w, h))

                doc = Document()
                doc.add_heading(base, level=1)

                if table_boxes:
                    table_boxes.sort(key=lambda b: b[1])

                    for table_index, (tx, ty, tw, th) in enumerate(table_boxes, start=1):
                        table_img = img[ty:ty + th, tx:tx + tw]
                        table_gray = cv2.cvtColor(table_img, cv2.COLOR_BGR2GRAY)

                        table_thresh = cv2.threshold(
                            table_gray, 180, 255,
                            cv2.THRESH_BINARY_INV
                        )[1]

                        h_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(80, table_img.shape[1] // 5), 1))
                        v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(80, table_img.shape[0] // 5)))

                        h_lines = cv2.morphologyEx(table_thresh, cv2.MORPH_OPEN, h_kernel)
                        v_lines = cv2.morphologyEx(table_thresh, cv2.MORPH_OPEN, v_kernel)

                        h_projection = np.sum(h_lines, axis=1)
                        v_projection = np.sum(v_lines, axis=0)

                        y_lines = [i for i, v in enumerate(h_projection) if v > 255 * (table_img.shape[1] * 0.45)]
                        x_lines = [i for i, v in enumerate(v_projection) if v > 255 * (table_img.shape[0] * 0.45)]
                        def merge_lines(lines, gap=10):
                            merged = []

                            for line in lines:
                                if not merged or line - merged[-1][-1] > gap:
                                    merged.append([line])
                                else:
                                    merged[-1].append(line)

                            return [int(sum(group) / len(group)) for group in merged]

                        y_lines = merge_lines(y_lines)
                        x_lines = merge_lines(x_lines)

                        if len(x_lines) >= 2 and len(y_lines) >= 2:
                            table = doc.add_table(
                                rows=len(y_lines) - 1,
                                cols=len(x_lines) - 1
                            )
                            table.style = "Table Grid"

                            for r in range(len(y_lines) - 1):
                                for c in range(len(x_lines) - 1):
                                    x1, x2 = x_lines[c], x_lines[c + 1]
                                    y1, y2 = y_lines[r], y_lines[r + 1]

                                    if x2 - x1 < 20 or y2 - y1 < 15:
                                        continue

                                    cell_img = table_img[y1 + 4:y2 - 4, x1 + 4:x2 - 4]
                                    text = ocr_cell(cell_img)

                                    table.cell(r, c).text = text

                            doc.add_paragraph("")

                else:
                    text = ultra_ocr(input_path, lang=lang)

                    if text.strip():
                        for line in text.splitlines():
                            if line.strip():
                                doc.add_paragraph(line.strip())
                    else:
                        doc.add_paragraph("Bu görselden okunabilir metin çıkarılamadı.")

                doc.save(output_path)
                return output_path

            with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
                output_files = list(executor.map(convert, saved_files))

            zip_path = make_single_zip(output_files, "resim_word_cikti.zip")
            add_history("Resim → Word", [name for _, name in saved_files], zip_path)

            return FileResponse(
                zip_path,
                filename="resim_word_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)
    @app.post("/image-to-word-start")
    async def image_to_word_start(
        files: List[UploadFile] = File(...),
        lang: str = Form("eng")
    ):
        job_id = uuid.uuid4().hex
        IMAGE_JOBS[job_id] = {
            "status": "running",
            "progress": 1,
            "message": "Dosyalar hazırlanıyor...",
            "download_url": None
        }

        saved_files = [save_upload_file(file) for file in files]

        def run_job():
            try:
                output_files = []
                total = len(saved_files)

                for index, item in enumerate(saved_files, start=1):
                    input_path, original_name = item
                    base = safe_name(original_name)
                    output_path = unique_path(f"{base}.docx")

                    doc = Document()
                    doc.add_heading(base, level=1)

                    table_data = extract_table_from_image(input_path, lang=lang)

                    if table_data:
                        table = doc.add_table(
                            rows=len(table_data),
                            cols=max(len(row) for row in table_data)
                        )
                        table.style = "Table Grid"

                        for r, row in enumerate(table_data):
                            for c, value in enumerate(row):
                                table.cell(r, c).text = value
                    else:
                        text = ultra_ocr(input_path, lang=lang)

                        if text.strip():
                            for line in text.splitlines():
                                if line.strip():
                                    doc.add_paragraph(line.strip())
                        else:
                            doc.add_paragraph("Bu görselden okunabilir metin çıkarılamadı.")

                    doc.save(output_path)
                    output_files.append(output_path)

                    percent = int((index / total) * 90)
                    update_job(
                        job_id,
                        progress=percent,
                        message=f"{index}/{total} görsel Word'e dönüştürüldü..."
                    )

                update_job(
                    job_id,
                    status="running",
                    progress=95,
                    message="ZIP hazırlanıyor..."
                )

                zip_path = make_single_zip(output_files, "resim_word_cikti.zip")
                add_history("Resim → Word", [name for _, name in saved_files], zip_path)

                update_job(
                    job_id,
                    status="done",
                    progress=100,
                    message="Resim → Word tamamlandı.",
                    download_url=f"http://127.0.0.1:8001/download/{os.path.basename(zip_path)}"
                )

            except Exception as e:
                update_job(job_id, status="error", progress=0, message=str(e))

        threading.Thread(target=run_job, daemon=True).start()

        return {"job_id": job_id}

    # -------------------------------
    # RESİM -> EXCEL
    # -------------------------------
    @app.post("/image-to-excel")
    async def image_to_excel(
        files: List[UploadFile] = File(...),
        lang: str = Form("tur")
    ):
        try:
            saved_files = [save_upload_file(file) for file in files]
            output_files = []

            def ocr_cell(cell_img):
                gray = cv2.cvtColor(cell_img, cv2.COLOR_BGR2GRAY)
                gray = cv2.resize(gray, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)

                text = pytesseract.image_to_string(
                    Image.fromarray(gray),
                    lang=normalize_lang(lang),
                    config="--oem 3 --psm 6"
                )

                return " ".join(clean_ocr_text(text).split())

            def convert(item):
                input_path, original_name = item
                base = safe_name(original_name)
                output_path = unique_path(f"{base}.xlsx")

                img = read_cv_image(input_path)
                if img is None:
                    raise RuntimeError("Görsel okunamadı.")

                gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
                thresh = cv2.threshold(
                    gray, 180, 255,
                    cv2.THRESH_BINARY_INV
                )[1]

                horizontal_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (40, 1))
                vertical_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 40))

                horizontal = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, horizontal_kernel)
                vertical = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, vertical_kernel)

                table_mask = cv2.add(horizontal, vertical)

                contours, _ = cv2.findContours(
                    table_mask,
                    cv2.RETR_EXTERNAL,
                    cv2.CHAIN_APPROX_SIMPLE
                )

                table_boxes = []

                for cnt in contours:
                    x, y, w, h = cv2.boundingRect(cnt)
                    if w > 200 and h > 100:
                        table_boxes.append((x, y, w, h))

                wb = Workbook()
                ws = wb.active
                ws.title = "OCR Tablo"

                ws["A1"] = "Kaynak Dosya"
                ws["B1"] = original_name

                current_row = 3

                if table_boxes:
                    table_boxes.sort(key=lambda b: b[1])

                    for table_index, (tx, ty, tw, th) in enumerate(table_boxes, start=1):
                        table_img = img[ty:ty + th, tx:tx + tw]
                        table_gray = cv2.cvtColor(table_img, cv2.COLOR_BGR2GRAY)

                        table_thresh = cv2.threshold(
                            table_gray, 180, 255,
                            cv2.THRESH_BINARY_INV
                        )[1]

                        h_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(80, table_img.shape[1] // 5), 1))
                        v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(80, table_img.shape[0] // 5)))

                        h_lines = cv2.morphologyEx(table_thresh, cv2.MORPH_OPEN, h_kernel)
                        v_lines = cv2.morphologyEx(table_thresh, cv2.MORPH_OPEN, v_kernel)

                        h_projection = np.sum(h_lines, axis=1)
                        v_projection = np.sum(v_lines, axis=0)

                        y_lines = [i for i, v in enumerate(h_projection) if v > 255 * (table_img.shape[1] * 0.45)]
                        x_lines = [i for i, v in enumerate(v_projection) if v > 255 * (table_img.shape[0] * 0.45)]

                        def merge_lines(lines, gap=10):
                            merged = []
                            for line in lines:
                                if not merged or line - merged[-1][-1] > gap:
                                    merged.append([line])
                                else:
                                    merged[-1].append(line)
                            return [int(sum(group) / len(group)) for group in merged]

                        y_lines = merge_lines(y_lines)
                        x_lines = merge_lines(x_lines)

                        if len(x_lines) >= 2 and len(y_lines) >= 2:
                            for r in range(len(y_lines) - 1):
                                for c in range(len(x_lines) - 1):
                                    x1, x2 = x_lines[c], x_lines[c + 1]
                                    y1, y2 = y_lines[r], y_lines[r + 1]

                                    if x2 - x1 < 20 or y2 - y1 < 15:
                                        continue

                                    cell = table_img[y1 + 4:y2 - 4, x1 + 4:x2 - 4]
                                    text = ocr_cell(cell)

                                    ws.cell(
                                        row=current_row + r,
                                        column=c + 1
                                    ).value = text

                            current_row += len(y_lines) + 2

                else:
                    pil_img = Image.open(input_path)
                    text = ultra_ocr(input_path, lang=lang)

                    for line in text.splitlines():
                        if line.strip():
                            ws.cell(row=current_row, column=1).value = line.strip()
                            current_row += 1

                for column_cells in ws.columns:
                    max_length = 0
                    column_letter = column_cells[0].column_letter

                    for cell in column_cells:
                        if cell.value:
                            max_length = max(max_length, len(str(cell.value)))

                    ws.column_dimensions[column_letter].width = min(max_length + 5, 45)

                wb.save(output_path)
                return output_path

            with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
                output_files = list(executor.map(convert, saved_files))

            zip_path = make_single_zip(output_files, "resim_excel_cikti.zip")
            add_history("Resim → Excel", [name for _, name in saved_files], zip_path)

            return FileResponse(
                zip_path,
                filename="resim_excel_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    @app.post("/image-to-excel-start")
    async def image_to_excel_start(
        files: List[UploadFile] = File(...),
        lang: str = Form("eng")
    ):
        job_id = uuid.uuid4().hex
        IMAGE_JOBS[job_id] = {
            "status": "running",
            "progress": 1,
            "message": "Dosyalar hazırlanıyor...",
            "download_url": None
        }

        saved_files = [save_upload_file(file) for file in files]

        def run_job():
            try:
                output_files = []
                total = len(saved_files)

                for index, item in enumerate(saved_files, start=1):
                    input_path, original_name = item
                    base = safe_name(original_name)
                    output_path = unique_path(f"{base}.xlsx")

                    wb = Workbook()
                    ws = wb.active
                    ws.title = "OCR Tablo"

                    ws["A1"] = "Kaynak Dosya"
                    ws["B1"] = original_name

                    update_job(job_id, status="running", progress=10, message="Tablo algılanıyor...")

                    table_data = extract_table_from_image(input_path, lang=lang)

                    start_row = 3

                    if table_data:
                        for r, row in enumerate(table_data, start=start_row):
                            for c, value in enumerate(row, start=1):
                                ws.cell(row=r, column=c).value = value
                    else:
                        update_job(job_id, status="running", progress=40, message="OCR okunuyor...")
                        text = ultra_ocr(input_path, lang=lang)

                        current_row = start_row
                        for line in text.splitlines():
                            if line.strip():
                                ws.cell(row=current_row, column=1).value = line.strip()
                                current_row += 1

                    for column_cells in ws.columns:
                        max_length = 0
                        column_letter = column_cells[0].column_letter

                        for cell in column_cells:
                            if cell.value:
                                max_length = max(max_length, len(str(cell.value)))

                        ws.column_dimensions[column_letter].width = min(max_length + 3, 45)

                    ws.freeze_panes = "A3"
                    wb.save(output_path)
                    output_files.append(output_path)

                    percent = 10 + int((index / total) * 80)
                    update_job(
                        job_id,
                        status="running",
                        progress=percent,
                        message=f"{index}/{total} görsel Excel'e dönüştürüldü..."
                    )

                update_job(job_id, status="running", progress=95, message="ZIP hazırlanıyor...")

                zip_path = make_single_zip(output_files, "resim_excel_cikti.zip")
                add_history("Resim → Excel", [name for _, name in saved_files], zip_path)

                update_job(
                    job_id,
                    status="done",
                    progress=100,
                    message="Resim → Excel tamamlandı.",
                    download_url=f"http://127.0.0.1:8001/download/{os.path.basename(zip_path)}"
                )

            except Exception as e:
                update_job(job_id, status="error", progress=0, message=str(e))

        threading.Thread(target=run_job, daemon=True).start()

        return {"job_id": job_id}

    # -------------------------------
    # RESİM -> OCR
    # -------------------------------
    @app.post("/image-to-ocr")
    async def image_to_ocr(
        files: List[UploadFile] = File(...),
        lang: str = Form("tur")
    ):
        try:
            saved_files = [save_upload_file(file) for file in files]
            output_files = []

            def convert(item):
                input_path, original_name = item
                base = safe_name(original_name)
                output_path = unique_path(f"{base}_aranabilir.pdf")

                img = Image.open(input_path).convert("RGB")

                pdf_bytes = pytesseract.image_to_pdf_or_hocr(
                    img,
                    extension="pdf",
                    lang=normalize_lang(lang),
                    config="--oem 3 --psm 11 -c preserve_interword_spaces=1"

                )

                with open(output_path, "wb") as f:
                    f.write(pdf_bytes)

                return output_path

            with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
                output_files = list(executor.map(convert, saved_files))

            zip_path = make_single_zip(output_files, "resim_ocr_cikti.zip")
            add_history("Resim → OCR", [name for _, name in saved_files], zip_path)

            return FileResponse(
                zip_path,
                filename="resim_ocr_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)