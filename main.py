from fastapi import FastAPI, UploadFile, File, Form, Request, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
import os
import shutil
import zipfile
import uuid
import fitz
from pypdf import PdfWriter
from PIL import Image
from docx import Document
from docx.shared import Inches as DocxInches
from openpyxl import Workbook
from pptx import Presentation
from pptx.util import Inches
import pytesseract
import json
import time
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
import threading
from pdf_extra import register_pdf_extra_routes
from word import register_word_routes
from excel import register_excel_routes
from gorsel import register_gorsel_routes
import cv2
import numpy as np
from pdf_table_engine import extract_table_cells





limiter = Limiter(key_func=get_remote_address, default_limits=["200/hour"])

app = FastAPI()

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

ALLOWED_ORIGINS = os.environ.get("ALLOWED_ORIGINS", "*").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_FOLDER = os.path.join(BASE_DIR, "uploads")
OUTPUT_FOLDER = os.path.join(BASE_DIR, "outputs")
HISTORY_FILE = os.path.join(BASE_DIR, "history.json")
MAX_WORKERS = max(2, min(6, os.cpu_count() or 2))
MAX_FILE_SIZE = int(os.environ.get("MAX_FILE_SIZE_MB", "150")) * 1024 * 1024
API_BASE_URL = os.environ.get("API_BASE_URL", "http://127.0.0.1:8001")
JOBS = {}

os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(OUTPUT_FOLDER, exist_ok=True)


def _cleanup_old_files():
    """Eski upload/output dosyalarını temizle (2 saatten eski)."""
    while True:
        time.sleep(3600)
        cutoff = time.time() - 7200
        for folder in [UPLOAD_FOLDER, OUTPUT_FOLDER]:
            try:
                for fname in os.listdir(folder):
                    fpath = os.path.join(folder, fname)
                    if os.path.isfile(fpath) and os.path.getmtime(fpath) < cutoff:
                        try:
                            os.remove(fpath)
                        except Exception:
                            pass
            except Exception:
                pass


threading.Thread(target=_cleanup_old_files, daemon=True).start()


def safe_name(filename):
    name, ext = os.path.splitext(filename)
    clean = "".join(c for c in name if c.isalnum() or c in (" ", "_", "-")).strip()
    if not clean:
        clean = "dosya"
    return clean + ext.lower()


def save_upload_file(file: UploadFile):
    filename = safe_name(file.filename)
    unique_name = f"{uuid.uuid4().hex}_{filename}"
    path = os.path.join(UPLOAD_FOLDER, unique_name)

    size = 0
    with open(path, "wb") as buffer:
        for chunk in iter(lambda: file.file.read(1024 * 256), b""):
            size += len(chunk)
            if size > MAX_FILE_SIZE:
                buffer.close()
                os.remove(path)
                raise HTTPException(
                    status_code=413,
                    detail=f"Dosya çok büyük. Maksimum {MAX_FILE_SIZE // 1024 // 1024} MB."
                )
            buffer.write(chunk)

    return path, filename


def make_zip(files, zip_name="cikti.zip"):
    import os
    import zipfile
    import uuid

    zip_path = os.path.join(OUTPUT_FOLDER, f"{uuid.uuid4().hex}_{zip_name}")

    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zipf:
        for file_path in files:
            if file_path and os.path.exists(file_path):
                zipf.write(file_path, os.path.basename(file_path))

    if not os.path.exists(zip_path) or os.path.getsize(zip_path) == 0:
        raise Exception("ZIP oluşturulamadı veya boş oluştu.")

    return zip_path

def add_history(operation, input_files, output_file):
    history = []

    if os.path.exists(HISTORY_FILE):
        try:
            with open(HISTORY_FILE, "r", encoding="utf-8") as f:
                history = json.load(f)
        except:
            history = []

    history.append({
        "date": datetime.now().strftime("%d.%m.%Y %H:%M"),
        "operation": operation,
        "input_files": input_files,
        "output_file": output_file
    })

    with open(HISTORY_FILE, "w", encoding="utf-8") as f:
        json.dump(history, f, ensure_ascii=False, indent=4)
        


@app.get("/history")
def get_history():
    if not os.path.exists(HISTORY_FILE):
        return []

    with open(HISTORY_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


@app.get("/system-status")
def system_status():
    return {
        "backend": True,
        "ocr": True,
        "pdf": True,
        "word": True,
        "excel": True
    }


@app.get("/")
def home():
    return {"message": "DönüştürX Backend Çalışıyor 🚀"}

@app.get("/progress/{job_id}")
def get_progress(job_id: str):
    return JOBS.get(job_id, {
        "status": "not_found",
        "progress": 0,
        "message": "İş bulunamadı"
    })


@app.post("/pdf-to-jpg")
async def pdf_to_jpg(files: list[UploadFile] = File(...), dpi: int = Form(120)):
    try:
        saved_files = []

        for file in files:
            input_path, original_name = save_upload_file(file)
            saved_files.append((input_path, original_name, dpi))

        def convert_one_pdf(args):
            input_path, original_name, dpi_value = args
            local_outputs = []
            base_name = os.path.splitext(original_name)[0]

            try:
                with fitz.open(input_path) as pdf:
                    for page_index in range(len(pdf)):
                        page = pdf[page_index]
                        pix = page.get_pixmap(dpi=dpi_value)

                        output_name = f"{base_name}_sayfa_{page_index + 1}_{uuid.uuid4().hex}.jpg"
                        output_path = os.path.join(OUTPUT_FOLDER, output_name)

                        pix.save(output_path)
                        local_outputs.append(output_path)

            except Exception as e:
                print(f"Hatalı PDF atlandı: {original_name} - {e}")

            return local_outputs

        output_files = []

        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
            results = executor.map(convert_one_pdf, saved_files)

            for result in results:
                output_files.extend(result)

        zip_path = make_zip(output_files, f"pdf_to_jpg_{uuid.uuid4().hex}.zip")

        add_history(
            "PDF → JPG",
            [file.filename for file in files],
            os.path.basename(zip_path)
        )

        return FileResponse(
            zip_path,
            media_type="application/zip",
            filename="pdf_to_jpg_ciktilar.zip"
        )
    
    except Exception as e:
            return JSONResponse(status_code=500, content={"error": str(e)})

@app.post("/pdf-to-jpg-start")
@limiter.limit("20/minute")
async def pdf_to_jpg_start(request: Request, files: list[UploadFile] = File(...), dpi: int = Form(120)):
    job_id = uuid.uuid4().hex

    JOBS[job_id] = {
        "status": "running",
        "progress": 0,
        "message": "Dosyalar hazırlanıyor",
        "download_url": None
    }

    saved_files = []

    for file in files:
        input_path, original_name = save_upload_file(file)
        saved_files.append((input_path, original_name, dpi, file.filename))

    def run_job():
        try:
            output_files = []
            failed_files = []
            total = len(saved_files)

            for index, item in enumerate(saved_files, start=1):
                try:
                    input_path, original_name, dpi_value, real_filename = item
                    base_name = os.path.splitext(original_name)[0]

                    with fitz.open(input_path) as pdf:
                        for page_index in range(len(pdf)):
                            page = pdf[page_index]
                            pix = page.get_pixmap(dpi=dpi_value)

                            output_name = f"{base_name}_sayfa_{page_index + 1}_{uuid.uuid4().hex}.jpg"
                            output_path = os.path.join(OUTPUT_FOLDER, output_name)

                            pix.save(output_path)
                            output_files.append(output_path)

                except Exception as e:
                    failed_files.append(real_filename)
                    print(f"Hatalı PDF atlandı: {real_filename} - {e}")

                progress = int((index / total) * 80)

                JOBS[job_id] = {
                "status": "running",
                "progress": progress,
                "message": f"{index} / {total} PDF işlendi | Hatalı: {len(failed_files)}",
                "download_url": None
                }

            JOBS[job_id] = {
                "status": "running",
                "progress": 90,
                "message": "ZIP hazırlanıyor...",
                "download_url": None
            }

            zip_name = f"pdf_to_jpg_{uuid.uuid4().hex}.zip"
            zip_path = make_zip(output_files, zip_name)

            add_history(
                "PDF → JPG",
                [item[3] for item in saved_files],
                os.path.basename(zip_path)
            )

            JOBS[job_id] = {
                "status": "done",
                "progress": 100,
                "message": "Tamamlandı",
                "download_url": f"{API_BASE_URL}/download/{zip_name}"
            }

        except Exception as e:
            JOBS[job_id] = {
                "status": "error",
                "progress": 0,
                "message": str(e),
                "download_url": None
            }

    threading.Thread(target=run_job).start()

    return {"job_id": job_id}


@app.post("/pdf-to-png-start")
@limiter.limit("20/minute")
async def pdf_to_png_start(request: Request, files: list[UploadFile] = File(...), dpi: int = Form(200)):
    job_id = uuid.uuid4().hex

    JOBS[job_id] = {
        "status": "running",
        "progress": 0,
        "message": "Dosyalar hazırlanıyor",
        "download_url": None
    }

    saved_files = []

    for file in files:
        input_path, original_name = save_upload_file(file)
        saved_files.append((input_path, original_name, dpi, file.filename))

    def run_job():
        try:
            output_files = []
            failed_files = []
            total = len(saved_files)

            for index, item in enumerate(saved_files, start=1):
                try:
                    input_path, original_name, dpi_value, real_filename = item
                    base_name = os.path.splitext(original_name)[0]

                    with fitz.open(input_path) as pdf:
                        for page_index in range(len(pdf)):
                            page = pdf[page_index]
                            pix = page.get_pixmap(dpi=dpi_value)

                            output_name = f"{base_name}_sayfa_{page_index + 1}_{uuid.uuid4().hex}.png"
                            output_path = os.path.join(OUTPUT_FOLDER, output_name)

                            pix.save(output_path)
                            output_files.append(output_path)

                except Exception as e:
                    failed_files.append(real_filename)
                    print(f"Hatalı PDF atlandı: {real_filename} - {e}")

                progress = int((index / total) * 80)

                JOBS[job_id] = {
                    "status": "running",
                    "progress": progress,
                    "message": f"{index} / {total} PDF işlendi | Hatalı: {len(failed_files)}",
                    "download_url": None
                }

            JOBS[job_id] = {
                "status": "running",
                "progress": 90,
                "message": "ZIP hazırlanıyor...",
                "download_url": None
            }

            zip_name = f"pdf_to_png_{uuid.uuid4().hex}.zip"
            zip_path = make_zip(output_files, zip_name)

            add_history(
                "PDF → PNG",
                [item[3] for item in saved_files],
                os.path.basename(zip_path)
            )

            JOBS[job_id] = {
                "status": "done",
                "progress": 100,
                "message": "Tamamlandı",
                "download_url": f"{API_BASE_URL}/download/{zip_name}"
            }

        except Exception as e:
            JOBS[job_id] = {
                "status": "error",
                "progress": 0,
                "message": str(e),
                "download_url": None
            }

    threading.Thread(target=run_job).start()

    return {"job_id": job_id}

@app.post("/pdf-to-word-start")
@limiter.limit("20/minute")
async def pdf_to_word_start(request: Request, files: list[UploadFile] = File(...)):
    job_id = uuid.uuid4().hex

    JOBS[job_id] = {
        "status": "running",
        "progress": 0,
        "message": "Dosyalar hazırlanıyor",
        "download_url": None
    }

    saved_files = []

    for file in files:
        input_path, original_name = save_upload_file(file)
        saved_files.append((input_path, original_name, file.filename))

    def run_job():
        try:
            output_files = []
            total = len(saved_files)

            for index, item in enumerate(saved_files, start=1):
                input_path, original_name, real_filename = item
                base_name = os.path.splitext(original_name)[0]

                doc = Document()
                pdf = fitz.open(input_path)
                doc.add_heading(base_name, level=1)

                for page_index in range(len(pdf)):
                    page = pdf[page_index]
                    doc.add_heading(f"Sayfa {page_index + 1}", level=2)

                    tables_found = False

                    try:
                        tables = page.find_tables()

                        for table in tables:
                            data = table.extract()

                            if data and len(data) > 0:
                                tables_found = True
                                rows = len(data)
                                cols = max(len(row) for row in data)

                                word_table = doc.add_table(rows=rows, cols=cols)
                                word_table.style = "Table Grid"
                                word_table.autofit = True

                                for r, row in enumerate(data):
                                    for c in range(cols):
                                        value = ""
                                        if c < len(row) and row[c] is not None:
                                            value = str(row[c])

                                        cell = word_table.cell(r, c)
                                        cell.text = value.strip().replace("\n", " ")

                                doc.add_paragraph("")

                    except Exception:
                        tables_found = False

                    if not tables_found:
                        pix = page.get_pixmap(dpi=300, alpha=False)
                        img_bytes = pix.tobytes("png")

                        np_arr = np.frombuffer(img_bytes, np.uint8)
                        img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)

                        ocr_table = extract_table_cells(img, lang="tur")

                        if ocr_table:
                            rows = len(ocr_table)
                            cols = max(len(row) for row in ocr_table)

                            word_table = doc.add_table(rows=rows, cols=cols)
                            word_table.style = "Table Grid"
                            word_table.autofit = True

                            for r, row in enumerate(ocr_table):
                                for c, value in enumerate(row):
                                    word_table.cell(r, c).text = str(value)

                            doc.add_paragraph("")

                        else:
                            text = page.get_text()

                            if text.strip():
                                doc.add_paragraph(text)
                            else:
                                doc.add_paragraph("[Bu sayfada okunabilir tablo/metin bulunamadı.]")

                pdf.close()

                output_path = os.path.join(
                    OUTPUT_FOLDER,
                    f"{base_name}_{uuid.uuid4().hex}.docx"
                )

                doc.save(output_path)
                output_files.append(output_path)

                progress = int((index / total) * 80)

                JOBS[job_id] = {
                    "status": "running",
                    "progress": progress,
                    "message": f"{index} / {total} PDF Word'e çevrildi",
                    "download_url": None
                }

            JOBS[job_id] = {
                "status": "running",
                "progress": 90,
                "message": "ZIP hazırlanıyor...",
                "download_url": None
            }

            zip_name = f"pdf_to_word_{uuid.uuid4().hex}.zip"
            zip_path = make_zip(output_files, zip_name)

            add_history(
                "PDF → Word",
                [item[2] for item in saved_files],
                os.path.basename(zip_path)
            )

            JOBS[job_id] = {
                "status": "done",
                "progress": 100,
                "message": "Tamamlandı",
                "download_url": f"{API_BASE_URL}/download/{zip_name}"
            }

        except Exception as e:
            JOBS[job_id] = {
                "status": "error",
                "progress": 0,
                "message": str(e),
                "download_url": None
            }

    threading.Thread(target=run_job).start()

    return {"job_id": job_id}

@app.get("/download/{filename}")
def download_file(filename: str):
    # Path traversal koruması: sadece dosya adına izin ver, / ve \ yok
    filename = os.path.basename(filename)
    file_path = os.path.join(OUTPUT_FOLDER, filename)

    # Gerçek yolun OUTPUT_FOLDER içinde olduğunu doğrula
    real_output = os.path.realpath(OUTPUT_FOLDER)
    real_file = os.path.realpath(file_path)
    if not real_file.startswith(real_output + os.sep) and real_file != real_output:
        return JSONResponse(status_code=403, content={"error": "Erişim reddedildi"})

    if not os.path.exists(file_path):
        return JSONResponse(status_code=404, content={"error": "Dosya bulunamadı"})

    return FileResponse(
        file_path,
        media_type="application/octet-stream",
        filename=filename
    )

@app.post("/pdf-to-png")
async def pdf_to_png(files: list[UploadFile] = File(...), dpi: int = Form(200)):
    try:
        saved_files = []

        for file in files:
            input_path, original_name = save_upload_file(file)
            saved_files.append((input_path, original_name, dpi))

        def convert_one_pdf(args):
            input_path, original_name, dpi_value = args
            local_outputs = []
            base_name = os.path.splitext(original_name)[0]

            try:
                with fitz.open(input_path) as pdf:
                    for page_index in range(len(pdf)):
                        page = pdf[page_index]
                        pix = page.get_pixmap(dpi=dpi_value)

                        output_name = f"{base_name}_sayfa_{page_index + 1}_{uuid.uuid4().hex}.png"
                        output_path = os.path.join(OUTPUT_FOLDER, output_name)

                        pix.save(output_path)
                        local_outputs.append(output_path)

            except Exception as e:
                print(f"Hatalı PDF atlandı: {original_name} - {e}")

            return local_outputs

        output_files = []

        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
            results = executor.map(convert_one_pdf, saved_files)

            for result in results:
                output_files.extend(result)

        zip_path = make_zip(output_files, f"pdf_to_png_{uuid.uuid4().hex}.zip")

        add_history(
            "PDF → PNG",
            [file.filename for file in files],
            os.path.basename(zip_path)
        )

        return FileResponse(
            zip_path,
            media_type="application/zip",
            filename="pdf_to_png_ciktilar.zip"
        )

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})


@app.post("/merge-pdf")
async def merge_pdf(files: list[UploadFile] = File(...)):
    try:
        writer = PdfWriter()

        for file in files:
            input_path, _ = save_upload_file(file)
            writer.append(input_path)

        output_name = f"birlesmis_pdf_{uuid.uuid4().hex}.pdf"
        output_path = os.path.join(OUTPUT_FOLDER, output_name)

        with open(output_path, "wb") as f:
            writer.write(f)

        writer.close()

        return FileResponse(
            output_path,
            media_type="application/pdf",
            filename="birlesmis_pdf.pdf"
        )

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})


@app.post("/pdf-to-word")
async def pdf_to_word(files: list[UploadFile] = File(...)):
    try:
        saved_files = []

        for file in files:
            input_path, original_name = save_upload_file(file)
            saved_files.append((input_path, original_name, file.filename))

        def convert_one_pdf(args):
            input_path, original_name, real_filename = args
            base_name = os.path.splitext(original_name)[0]

            doc = Document()
            pdf = fitz.open(input_path)
            doc.add_heading(base_name, level=1)

            for page_index in range(len(pdf)):
                page = pdf[page_index]
                doc.add_heading(f"Sayfa {page_index + 1}", level=2)

                tables_found = False

                try:
                    tables = page.find_tables()

                    for table in tables:
                        data = table.extract()

                        if data and len(data) > 0:
                            tables_found = True
                            rows = len(data)
                            cols = max(len(row) for row in data)

                            word_table = doc.add_table(rows=rows, cols=cols)
                            word_table.style = "Table Grid"
                            word_table.autofit = True

                            for r, row in enumerate(data):
                                for c in range(cols):
                                    value = ""
                                    if c < len(row) and row[c] is not None:
                                        value = str(row[c])

                                    cell = word_table.cell(r, c)
                                    cell.text = value.strip().replace("\n", " ")

                            doc.add_paragraph("")

                except Exception:
                    tables_found = False

                if not tables_found:

                    pix = page.get_pixmap(
                        dpi=300,
                        alpha=False)

                    img_bytes = pix.tobytes("png")

                    np_arr = np.frombuffer(
                        img_bytes,
                        np.uint8 )

                    img = cv2.imdecode(
                        np_arr,
                        cv2.IMREAD_COLOR  )

                    ocr_table = extract_table_cells(
                        img,
                        lang="tur"  )

                    if ocr_table:

                        rows = len(ocr_table)
                        cols = max(len(row) for row in ocr_table)

                        word_table = doc.add_table(
                            rows=rows,
                            cols=cols   )

                        word_table.style = "Table Grid"
                        word_table.autofit = True

                        for r, row in enumerate(ocr_table):
                            for c, value in enumerate(row):
                                word_table.cell(r, c).text = str(value)

                        doc.add_paragraph("")

                    else:
                        text = page.get_text()

                        if text.strip():
                            doc.add_paragraph(text)

                        else:
                            doc.add_paragraph("[Bu sayfada okunabilir tablo/metin bulunamadı.]")

            pdf.close()

            output_path = os.path.join(
                OUTPUT_FOLDER,
                f"{base_name}_{uuid.uuid4().hex}.docx"
            )

            doc.save(output_path)
            return output_path

        output_files = []

        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
            results = executor.map(convert_one_pdf, saved_files)

            for result in results:
                output_files.append(result)

        zip_path = make_zip(output_files, f"pdf_to_word_{uuid.uuid4().hex}.zip")

        add_history(
            "PDF → Word",
            [item[2] for item in saved_files],
            os.path.basename(zip_path)
        )

        return FileResponse(
            zip_path,
            media_type="application/zip",
            filename="pdf_to_word_ciktilar.zip"
        )

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})

@app.post("/pdf-to-excel")
async def pdf_to_excel(files: list[UploadFile] = File(...)):
    try:
        output_files = []

        for file in files:
            input_path, original_name = save_upload_file(file)
            base_name = os.path.splitext(original_name)[0]

            wb = Workbook()
            ws = wb.active
            ws.title = "PDF Tabloları"

            pdf = fitz.open(input_path)
            current_row = 1

            for page_index in range(len(pdf)):
                page = pdf[page_index]

                ws.cell(row=current_row, column=1, value=f"Sayfa {page_index + 1}")
                current_row += 1

                tables_found = False

                # 1) Önce normal PDF tablosu dene
                try:
                    tables = page.find_tables()

                    for table_index, table in enumerate(tables):
                        data = table.extract()

                        if data and len(data) > 0:
                            tables_found = True

                            for row in data:
                                for col_index, cell_value in enumerate(row, start=1):
                                    ws.cell(
                                        row=current_row,
                                        column=col_index,
                                        value=cell_value if cell_value else ""
                                    )
                                current_row += 1

                            current_row += 2

                except Exception:
                    tables_found = False

                # 2) Tablo bulunamadıysa sayfayı görsele çevirip OpenCV + OCR kullan
                if not tables_found:
                    pix = page.get_pixmap(dpi=300, alpha=False)
                    img_bytes = pix.tobytes("png")

                    np_arr = np.frombuffer(img_bytes, np.uint8)
                    img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)

                    ocr_table = extract_table_cells(img, lang="tur")

                    if ocr_table:
                        for row in ocr_table:
                            for col_index, value in enumerate(row, start=1):
                                ws.cell(
                                    row=current_row,
                                    column=col_index,
                                    value=value
                                )
                            current_row += 1

                        current_row += 2
                    else:
                        text = page.get_text()

                        if text.strip():
                            for line in text.splitlines():
                                if line.strip():
                                    ws.cell(
                                        row=current_row,
                                        column=1,
                                        value=line.strip()
                                    )
                                    current_row += 1
                        else:
                            ws.cell(
                                row=current_row,
                                column=1,
                                value="[Bu sayfada okunabilir tablo/metin bulunamadı.]"
                            )
                            current_row += 1

                        current_row += 2

            pdf.close()

            for column_cells in ws.columns:
                max_length = 0
                column_letter = column_cells[0].column_letter

                for cell in column_cells:
                    if cell.value:
                        max_length = max(max_length, len(str(cell.value)))

                ws.column_dimensions[column_letter].width = min(max_length + 3, 45)

            output_path = os.path.join(
                OUTPUT_FOLDER,
                f"{base_name}_{uuid.uuid4().hex}.xlsx"
            )

            wb.save(output_path)
            output_files.append(output_path)

        zip_path = make_zip(output_files, f"pdf_to_excel_{uuid.uuid4().hex}.zip")

        add_history(
            "PDF → Excel",
            [file.filename for file in files],
            os.path.basename(zip_path)
        )

        return FileResponse(
            zip_path,
            media_type="application/zip",
            filename="pdf_to_excel_ciktilar.zip"
        )

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})

@app.post("/pdf-to-excel-start")
@limiter.limit("20/minute")
async def pdf_to_excel_start(request: Request, files: list[UploadFile] = File(...)):
    job_id = uuid.uuid4().hex

    JOBS[job_id] = {
        "status": "running",
        "progress": 0,
        "message": "Dosyalar hazırlanıyor",
        "download_url": None
    }

    saved_files = []

    for file in files:
        input_path, original_name = save_upload_file(file)
        saved_files.append((input_path, original_name, file.filename))

    def run_job():
        try:
            output_files = []
            total = len(saved_files)

            for index, item in enumerate(saved_files, start=1):
                input_path, original_name, real_filename = item
                base_name = os.path.splitext(original_name)[0]

                wb = Workbook()
                ws = wb.active
                ws.title = "PDF Tabloları"

                pdf = fitz.open(input_path)
                current_row = 1

                for page_index in range(len(pdf)):
                    page = pdf[page_index]

                    ws.cell(row=current_row, column=1, value=f"Sayfa {page_index + 1}")
                    current_row += 1

                    tables_found = False

                    try:
                        tables = page.find_tables()

                        for table_index, table in enumerate(tables):
                            data = table.extract()

                            if data and len(data) > 0:
                                tables_found = True

                                ws.cell(row=current_row, column=1, value=f"Tablo {table_index + 1}")
                                current_row += 1

                                for row in data:
                                    for col_index, cell_value in enumerate(row, start=1):
                                        ws.cell(
                                            row=current_row,
                                            column=col_index,
                                            value=cell_value if cell_value is not None else ""
                                        )
                                    current_row += 1

                                current_row += 2

                    except Exception:
                        tables_found = False

                    if not tables_found:
                        text = page.get_text()
                        lines = text.split("\n")

                        for line in lines:
                            if line.strip():
                                ws.cell(row=current_row, column=1, value=line.strip())
                                current_row += 1

                        current_row += 2

                pdf.close()

                for column_cells in ws.columns:
                    max_length = 0
                    column_letter = column_cells[0].column_letter

                    for cell in column_cells:
                        if cell.value:
                            max_length = max(max_length, len(str(cell.value)))

                    ws.column_dimensions[column_letter].width = min(max_length + 2, 40)

                output_path = os.path.join(
                    OUTPUT_FOLDER,
                    f"{base_name}_{uuid.uuid4().hex}.xlsx"
                )

                wb.save(output_path)
                output_files.append(output_path)

                progress = int((index / total) * 80)

                JOBS[job_id] = {
                    "status": "running",
                    "progress": progress,
                    "message": f"{index} / {total} PDF Excel'e çevrildi",
                    "download_url": None
                }

            JOBS[job_id] = {
                "status": "running",
                "progress": 90,
                "message": "ZIP hazırlanıyor...",
                "download_url": None
            }

            zip_name = f"pdf_to_excel_{uuid.uuid4().hex}.zip"
            zip_path = make_zip(output_files, zip_name)

            add_history(
                "PDF → Excel",
                [item[2] for item in saved_files],
                os.path.basename(zip_path)
            )

            JOBS[job_id] = {
                "status": "done",
                "progress": 100,
                "message": "Tamamlandı",
                "download_url": f"{API_BASE_URL}/download/{zip_name}"
            }

        except Exception as e:
            JOBS[job_id] = {
                "status": "error",
                "progress": 0,
                "message": str(e),
                "download_url": None
            }

    threading.Thread(target=run_job, daemon=True).start()

    return {"job_id": job_id}



@app.post("/pdf-to-ocr-start")
@limiter.limit("10/minute")
async def pdf_to_ocr_start(
    request: Request,
    files: list[UploadFile] = File(...),
    ocr_lang: str = Form("tur")
):
    job_id = uuid.uuid4().hex

    JOBS[job_id] = {
        "status": "running",
        "progress": 0,
        "message": "OCR hazırlanıyor",
        "download_url": None
    }

    saved_files = []

    for file in files:
        input_path, original_name = save_upload_file(file)
        saved_files.append((input_path, original_name, file.filename))

    def run_job():
        try:
            output_files = []
            total_files = len(saved_files)

            for index, item in enumerate(saved_files, start=1):
                input_path, original_name, real_filename = item
                base_name = os.path.splitext(original_name)[0]

                pdf = fitz.open(input_path)
                output_pdf = fitz.open()
                total_pages = len(pdf)

                for page_index in range(total_pages):
                    page = pdf[page_index]
                    pix = page.get_pixmap(dpi=300, alpha=False)

                    image_path = os.path.join(OUTPUT_FOLDER, f"temp_{uuid.uuid4().hex}.png")
                    temp_pdf_path = os.path.join(OUTPUT_FOLDER, f"ocr_page_{uuid.uuid4().hex}.pdf")

                    pix.save(image_path)

                    searchable_pdf_bytes = pytesseract.image_to_pdf_or_hocr(
                        Image.open(image_path),
                        extension="pdf",
                        lang=ocr_lang
                    )

                    with open(temp_pdf_path, "wb") as f:
                        f.write(searchable_pdf_bytes)

                    temp_pdf = fitz.open(temp_pdf_path)
                    output_pdf.insert_pdf(temp_pdf)

                    temp_pdf.close()
                    os.remove(image_path)
                    os.remove(temp_pdf_path)

                    page_progress = ((index - 1) + ((page_index + 1) / total_pages)) / total_files
                    progress = int(page_progress * 80)

                    JOBS[job_id] = {
                        "status": "running",
                        "progress": progress,
                        "message": f"{index} / {total_files} PDF - {page_index + 1} / {total_pages} sayfa OCR yapıldı",
                        "download_url": None
                    }

                pdf.close()

                output_path = os.path.join(
                    OUTPUT_FOLDER,
                    f"{base_name}_aranabilir_{uuid.uuid4().hex}.pdf"
                )

                output_pdf.save(output_path)
                output_pdf.close()
                output_files.append(output_path)

            JOBS[job_id] = {
                "status": "running",
                "progress": 90,
                "message": "ZIP hazırlanıyor...",
                "download_url": None
            }

            zip_name = f"pdf_to_ocr_{uuid.uuid4().hex}.zip"
            zip_path = make_zip(output_files, zip_name)

            add_history(
                "PDF → OCR",
                [item[2] for item in saved_files],
                os.path.basename(zip_path)
            )

            JOBS[job_id] = {
                "status": "done",
                "progress": 100,
                "message": "Tamamlandı",
                "download_url": f"{API_BASE_URL}/download/{zip_name}"
            }

        except Exception as e:
            JOBS[job_id] = {
                "status": "error",
                "progress": 0,
                "message": str(e),
                "download_url": None
            }

    threading.Thread(target=run_job, daemon=True).start()

    return {"job_id": job_id}

@app.post("/pdf-to-ppt")
async def pdf_to_ppt(files: list[UploadFile] = File(...)):
    try:
        output_files = []

        for file in files:
            input_path, original_name = save_upload_file(file)
            base_name = os.path.splitext(original_name)[0]

            prs = Presentation()
            blank_layout = prs.slide_layouts[6]

            pdf = fitz.open(input_path)

            temp_images = []

            for page_index in range(len(pdf)):
                page = pdf[page_index]
                pix = page.get_pixmap(dpi=150)

                image_path = os.path.join(OUTPUT_FOLDER, f"{base_name}_ppt_sayfa_{page_index + 1}_{uuid.uuid4().hex}.png")
                pix.save(image_path)
                temp_images.append(image_path)

                slide = prs.slides.add_slide(blank_layout)
                slide.shapes.add_picture(image_path, Inches(0), Inches(0), width=prs.slide_width)

            pdf.close()

            output_path = os.path.join(OUTPUT_FOLDER, f"{base_name}_{uuid.uuid4().hex}.pptx")
            prs.save(output_path)
            output_files.append(output_path)

        zip_path = make_zip(output_files, f"pdf_to_ppt_{uuid.uuid4().hex}.zip")

        return FileResponse(
            zip_path,
            media_type="application/zip",
            filename="pdf_to_ppt_ciktilar.zip"
        )

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})


@app.post("/images-to-pdf")
async def images_to_pdf(files: list[UploadFile] = File(...)):
    try:
        images = []

        for file in files:
            input_path, _ = save_upload_file(file)
            img = Image.open(input_path).convert("RGB")
            img.thumbnail((2000, 2000))
            images.append(img.copy())
            img.close()

        output_name = f"resimler_pdf_{uuid.uuid4().hex}.pdf"
        output_path = os.path.join(OUTPUT_FOLDER, output_name)

        first_image = images[0]
        other_images = images[1:]

        first_image.save(output_path, save_all=True, append_images=other_images)

        return FileResponse(
            output_path,
            media_type="application/pdf",
            filename="resimler_pdf.pdf"
        )

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})

@app.post("/pdf-to-txt")
async def pdf_to_txt(files: list[UploadFile] = File(...)):
    try:
        output_files = []

        for file in files:
            input_path, original_name = save_upload_file(file)
            base_name = os.path.splitext(original_name)[0]

            text_parts = []

            with fitz.open(input_path) as pdf:
                for page_index in range(len(pdf)):
                    page = pdf[page_index]
                    text_parts.append(f"\n\n--- Sayfa {page_index + 1} ---\n\n")
                    text_parts.append(page.get_text())

            text_content = "".join(text_parts)

            output_path = os.path.join(OUTPUT_FOLDER, f"{base_name}.txt")

            with open(output_path, "w", encoding="utf-8") as txt_file:
                txt_file.write(text_content)

            output_files.append(output_path)

        zip_path = make_zip(output_files, f"pdf_to_txt_{uuid.uuid4().hex}.zip")

        return FileResponse(
            zip_path,
            media_type="application/zip",
            filename="pdf_to_txt_ciktilar.zip"
        )

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})

@app.post("/pdf-to-ocr")
async def pdf_to_ocr(
    files: list[UploadFile] = File(...),
    ocr_lang: str = Form("tur")
):
    try:
        output_files = []

        for file in files:
            input_path, original_name = save_upload_file(file)
            base_name = os.path.splitext(original_name)[0]

            pdf = fitz.open(input_path)
            output_pdf = fitz.open()

            for page_index in range(len(pdf)):
                page = pdf[page_index]
                pix = page.get_pixmap(dpi=200, alpha=False)

                image_path = os.path.join(OUTPUT_FOLDER, f"temp_{uuid.uuid4().hex}.png")
                pix.save(image_path)

                searchable_pdf_bytes = pytesseract.image_to_pdf_or_hocr(
                    Image.open(image_path),
                    extension="pdf",
                    lang=ocr_lang
                )

                temp_pdf_path = os.path.join(OUTPUT_FOLDER, f"ocr_page_{uuid.uuid4().hex}.pdf")

                with open(temp_pdf_path, "wb") as f:
                    f.write(searchable_pdf_bytes)

                temp_pdf = fitz.open(temp_pdf_path)
                output_pdf.insert_pdf(temp_pdf)

                temp_pdf.close()
                os.remove(image_path)
                os.remove(temp_pdf_path)

            pdf.close()

            output_path = os.path.join(OUTPUT_FOLDER, f"{base_name}_aranabilir.pdf")
            output_pdf.save(output_path)
            output_pdf.close()

            output_files.append(output_path)

        zip_path = make_zip(output_files, f"pdf_to_ocr_{uuid.uuid4().hex}.zip")

        return FileResponse(
            zip_path,
            media_type="application/zip",
            filename="pdf_to_ocr_ciktilar.zip"
        )

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})


register_pdf_extra_routes(
    app,
    save_upload_file,
    make_zip,
    add_history,
    OUTPUT_FOLDER
)
register_word_routes(
    app,
    save_upload_file,
    make_zip,
    add_history,
    OUTPUT_FOLDER
)
register_excel_routes(
    app,
    save_upload_file,
    make_zip,
    add_history,
    OUTPUT_FOLDER
)
register_gorsel_routes(app, save_upload_file, make_zip, add_history, OUTPUT_FOLDER)



@app.post("/apply-pdf-workflow")
async def apply_pdf_workflow(
    file: UploadFile = File(...),

    delete_enabled: str = Form("false"),
    delete_pages: str = Form(""),

    rotate_enabled: str = Form("false"),
    rotate_pages: str = Form(""),
    rotate_angle: int = Form(90),

    page_number_enabled: str = Form("false"),
    page_number_position: str = Form("bottom-right"),
    page_number_type: str = Form("number"),

    watermark_enabled: str = Form("false"),
    watermark_text: str = Form(""),
    watermark_position: str = Form("center"),
    watermark_angle: int = Form(-35),
    watermark_font_size: int = Form(42),
    watermark_opacity: float = Form(0.25),
    watermark_color: str = Form("gray"),
    logo_file: UploadFile = File(None)
):
    try:
        input_path, original_name = save_upload_file(file)
        base_name = os.path.splitext(original_name)[0]

        pdf = fitz.open(input_path)

                # 1. SAYFA DÖNDÜR
        if rotate_enabled == "true" and rotate_pages.strip():
            pages_to_rotate = [
                int(p.strip()) - 1
                for p in rotate_pages.split(",")
                if p.strip().isdigit()
            ]

            for page_index in pages_to_rotate:
                if 0 <= page_index < len(pdf):
                    page = pdf[page_index]
                    page.set_rotation((page.rotation + rotate_angle) % 360)

        

        # 2. SAYFA SİL
        if delete_enabled == "true" and delete_pages.strip():
            pages_to_delete = [
                int(p.strip()) - 1
                for p in delete_pages.split(",")
                if p.strip().isdigit()
            ]

            for page_index in sorted(pages_to_delete, reverse=True):
                if 0 <= page_index < len(pdf):
                    pdf.delete_page(page_index)

        

        # 4. FİLİGRAN EKLE
        if watermark_enabled == "true" and watermark_text.strip():
            color_map = {
                "gray": (0.45, 0.45, 0.45),
                "black": (0, 0, 0),
                "red": (1, 0, 0),
                "blue": (0, 0, 1),
                "green": (0, 0.5, 0)
            }

            color = color_map.get(watermark_color, (0.45, 0.45, 0.45))
            text = watermark_text.strip()

            for page in pdf:
                rect = page.rect

                text_width = fitz.get_text_length(
                    text,
                    fontsize=watermark_font_size
                )

                if watermark_position == "center":
                    x = (rect.width - text_width) / 2
                    y = rect.height / 2
                elif watermark_position == "top-left":
                    x = 50
                    y = 80
                elif watermark_position == "top-right":
                    x = rect.width - text_width - 50
                    y = 80
                elif watermark_position == "bottom-left":
                    x = 50
                    y = rect.height - 50
                elif watermark_position == "bottom-right":
                    x = rect.width - text_width - 50
                    y = rect.height - 50
                else:
                    x = (rect.width - text_width) / 2
                    y = rect.height / 2

                page.insert_text(
                    (x, y),
                    text,
                    fontsize=watermark_font_size,
                    color=color,
                    fill_opacity=watermark_opacity,
                    overlay=True
                )
        
        # 5. LOGO / RESİM FİLİGRANI
        if logo_file is not None:
            logo_path, _ = save_upload_file(logo_file)

            for page in pdf:
                rect = page.rect

                logo_width = 120
                logo_height = 120

                if watermark_position == "center":
                    image_rect = fitz.Rect(
                        (rect.width - logo_width) / 2,
                        (rect.height - logo_height) / 2,
                        (rect.width + logo_width) / 2,
                        (rect.height + logo_height) / 2
                    )
                elif watermark_position == "top-left":
                    image_rect = fitz.Rect(40, 40, 40 + logo_width, 40 + logo_height)
                elif watermark_position == "top-right":
                    image_rect = fitz.Rect(rect.width - logo_width - 40, 40, rect.width - 40, 40 + logo_height)
                elif watermark_position == "bottom-left":
                    image_rect = fitz.Rect(40, rect.height - logo_height - 40, 40 + logo_width, rect.height - 40)
                elif watermark_position == "bottom-right":
                    image_rect = fitz.Rect(rect.width - logo_width - 40, rect.height - logo_height - 40, rect.width - 40, rect.height - 40)
                else:
                    image_rect = fitz.Rect(
                        (rect.width - logo_width) / 2,
                        (rect.height - logo_height) / 2,
                        (rect.width + logo_width) / 2,
                        (rect.height + logo_height) / 2
                    )

                page.insert_image(
                    image_rect,
                    filename=logo_path,
                    overlay=True
                )

        # 3. SAYFA NUMARASI EKLE
        if page_number_enabled == "true":
            total_pages = len(pdf)

            for page_index in range(total_pages):
                page = pdf[page_index]
                rect = page.rect

                if page_number_type == "page-total":
                    text = f"Sayfa {page_index + 1} / {total_pages}"
                else:
                    text = str(page_index + 1)

                font_size = 14
                margin = 40

                if page_number_position == "bottom-right":
                    visible_point = fitz.Point(rect.width - 80, rect.height - margin)
                elif page_number_position == "bottom-left":
                    visible_point = fitz.Point(margin, rect.height - margin)
                elif page_number_position == "bottom-center":
                    visible_point = fitz.Point((rect.width / 2) - 15, rect.height - margin)
                elif page_number_position == "top-right":
                    visible_point = fitz.Point(rect.width - 80, margin)
                elif page_number_position == "top-left":
                    visible_point = fitz.Point(margin, margin)
                else:
                    visible_point = fitz.Point(rect.width - 80, rect.height - margin)

                real_point = visible_point * page.derotation_matrix
                text_rotate = 0

                page.insert_text(
                    real_point,
                    text,
                    fontsize=font_size,
                    color=(0, 0, 0),
                    rotate=text_rotate,
                    overlay=True
                )
        

        output_name = f"{base_name}_duzenlendi_{uuid.uuid4().hex}.pdf"
        output_path = os.path.join(OUTPUT_FOLDER, output_name)

        pdf.save(output_path, garbage=4, deflate=True)
        pdf.close()

        add_history("PDF İş Akışı", [file.filename], output_name)

        return FileResponse(
            output_path,
            media_type="application/pdf",
            filename="pdf_duzenlendi.pdf"
        )

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})