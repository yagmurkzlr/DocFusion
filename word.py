from fastapi import UploadFile, File, Form
from fastapi.responses import FileResponse, JSONResponse
import os
import uuid
import zipfile
import shutil
import subprocess
from docx import Document
from openpyxl import Workbook
import fitz
import io


def register_word_routes(app, save_upload_file, make_zip, add_history, OUTPUT_FOLDER):

    def safe_name(name):
        return os.path.splitext(name)[0].replace(" ", "_")

    def unique_path(filename):
        return os.path.join(OUTPUT_FOLDER, f"{uuid.uuid4().hex}_{filename}")

    def make_single_zip(file_path, zip_filename="word_cikti.zip"):
        zip_path = unique_path(zip_filename)

        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_STORED) as zipf:
            if os.path.exists(file_path):
                zipf.write(file_path, os.path.basename(file_path))

        if not os.path.exists(zip_path) or os.path.getsize(zip_path) == 0:
            raise RuntimeError("ZIP oluşturulamadı.")

        return zip_path

    def convert_docx_to_pdf(input_path, output_path):
        libreoffice = shutil.which("soffice") or shutil.which("libreoffice")

        if libreoffice:
            temp_dir = os.path.dirname(output_path)

            subprocess.run(
                [
                    libreoffice,
                    "--headless",
                    "--convert-to",
                    "pdf",
                    "--outdir",
                    temp_dir,
                    input_path
                ],
                check=True,
                timeout=120,
            )

            generated_pdf = os.path.join(
                temp_dir,
                os.path.splitext(os.path.basename(input_path))[0] + ".pdf"
            )

            if generated_pdf != output_path:
                os.replace(generated_pdf, output_path)

            return output_path

        try:
            from docx2pdf import convert
            convert(input_path, output_path)
            return output_path
        except Exception as e:
            raise RuntimeError(
                "Word PDF dönüşümü için LibreOffice veya Microsoft Word gerekiyor."
            ) from e

    @app.post("/word-to-pdf")
    async def word_to_pdf(file: UploadFile = File(...)):
        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith(".docx"):
                return JSONResponse(
                    {"error": "Lütfen .docx formatında Word dosyası yükleyin."},
                    status_code=400
                )

            base = safe_name(original_name)
            output_path = unique_path(f"{base}.pdf")

            convert_docx_to_pdf(input_path, output_path)

            zip_path = make_single_zip(output_path, "word_pdf_cikti.zip")

            add_history(
                "Word → PDF",
                [file.filename],
                os.path.basename(zip_path)
            )

            return FileResponse(
                zip_path,
                filename="word_pdf_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)



    @app.post("/merge-word")
    async def merge_word(files: list[UploadFile] = File(...)):
        try:
            if not files:
                return JSONResponse({"error": "Dosya yüklenmedi."}, status_code=400)

            merged_doc = Document()
            valid_count = 0

            for file in files:
                input_path, original_name = save_upload_file(file)

                if not original_name.lower().endswith(".docx"):
                    continue

                doc = Document(input_path)

                if valid_count != 0:
                    merged_doc.add_page_break()

                for paragraph in doc.paragraphs:
                    merged_doc.add_paragraph(paragraph.text)

                for table in doc.tables:
                    new_table = merged_doc.add_table(
                        rows=len(table.rows),
                        cols=len(table.columns)
                    )

                    for r, row in enumerate(table.rows):
                        for c, cell in enumerate(row.cells):
                            new_table.cell(r, c).text = cell.text

                valid_count += 1

            if valid_count == 0:
                return JSONResponse(
                    {"error": "Geçerli .docx dosyası bulunamadı."},
                    status_code=400
                )

            output_path = unique_path("birlesmis_word.docx")
            merged_doc.save(output_path)

            zip_path = make_single_zip(output_path, "word_birlestir_cikti.zip")

            add_history(
                "Word Birleştir",
                [f.filename for f in files],
                os.path.basename(zip_path)
            )

            return FileResponse(
                zip_path,
                filename="word_birlestir_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    @app.post("/word-replace-text")
    async def word_replace_text(
        file: UploadFile = File(...),
        old_text: str = Form(...),
        new_text: str = Form(...)
    ):
        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith(".docx"):
                return JSONResponse(
                    {"error": "Lütfen .docx formatında Word dosyası yükleyin."},
                    status_code=400
                )

            doc = Document(input_path)

            for paragraph in doc.paragraphs:
                for run in paragraph.runs:
                    if old_text in run.text:
                        run.text = run.text.replace(old_text, new_text)

            for table in doc.tables:
                for row in table.rows:
                    for cell in row.cells:
                        for paragraph in cell.paragraphs:
                            for run in paragraph.runs:
                                if old_text in run.text:
                                    run.text = run.text.replace(old_text, new_text)

            base = safe_name(original_name)
            output_path = unique_path(f"{base}_duzenlendi.docx")
            doc.save(output_path)

            zip_path = make_single_zip(output_path, "word_duzenle_cikti.zip")

            add_history(
                "Word metin değiştirildi",
                [file.filename],
                os.path.basename(zip_path)
            )

            return FileResponse(
                zip_path,
                filename="word_duzenle_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)


    @app.post("/word-to-excel")
    async def word_to_excel(file: UploadFile = File(...)):
        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith(".docx"):
                return JSONResponse(
                    {"error": "Lütfen .docx formatında Word dosyası yükleyin."},
                    status_code=400
                )

            doc = Document(input_path)

            wb = Workbook()
            ws = wb.active
            ws.title = "Word Verileri"

            row_num = 1

            # Paragraflar
            for paragraph in doc.paragraphs:
                text = paragraph.text.strip()
                if text:
                    ws.cell(row=row_num, column=1, value=text)
                    row_num += 1

            for table in doc.tables:
                row_num += 1

                for row in table.rows:
                    for col_num, cell in enumerate(row.cells, start=1):
                        ws.cell(
                            row=row_num,
                            column=col_num,
                            value=cell.text
                        )

                    row_num += 1

            base = safe_name(original_name)
            output_path = unique_path(f"{base}.xlsx")

            wb.save(output_path)

            zip_path = make_single_zip(
                output_path,
                "word_excel_cikti.zip"
            )

            add_history(
                "Word → Excel",
                [file.filename],
                os.path.basename(zip_path)
            )

            return FileResponse(
                zip_path,
                filename="word_excel_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse(
                {"error": str(e)},
                status_code=500
            )

    @app.post("/word-to-jpg")
    async def word_to_jpg(file: UploadFile = File(...)):
        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith(".docx"):
                return JSONResponse(
                    {"error": "Lütfen .docx formatında Word dosyası yükleyin."},
                    status_code=400
                )

            base = safe_name(original_name)

            pdf_path = unique_path(f"{base}.pdf")
            convert_docx_to_pdf(input_path, pdf_path)

            jpg_files = []

            pdf = fitz.open(pdf_path)

            for page_index in range(len(pdf)):
                page = pdf[page_index]

                zoom = 2
                mat = fitz.Matrix(zoom, zoom)
                pix = page.get_pixmap(matrix=mat, alpha=False)

                jpg_path = unique_path(f"{base}_sayfa_{page_index + 1}.jpg")
                pix.save(jpg_path)

                jpg_files.append(jpg_path)

            pdf.close()

            zip_path = unique_path("word_jpg_cikti.zip")

            with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_STORED) as zipf:
                for jpg_file in jpg_files:
                    zipf.write(jpg_file, os.path.basename(jpg_file))

            if not os.path.exists(zip_path) or os.path.getsize(zip_path) == 0:
                raise RuntimeError("JPG ZIP oluşturulamadı.")

            add_history(
                "Word → JPG",
                [file.filename],
                os.path.basename(zip_path)
            )

            return FileResponse(
                zip_path,
                filename="word_jpg_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)


    @app.post("/word-extract-images")
    async def word_extract_images(file: UploadFile = File(...)):
        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith(".docx"):
                return JSONResponse(
                    {"error": "Lütfen .docx dosyası yükleyin."},
                    status_code=400
                )

            doc = Document(input_path)

            image_files = []

            rels = doc.part.rels

            for rel in rels.values():
                if "image" in rel.target_ref:
                    image = rel.target_part.blob

                    ext = rel.target_ref.split(".")[-1]
                    image_path = unique_path(
                        f"resim_{len(image_files)+1}.{ext}"
                    )

                    with open(image_path, "wb") as f:
                        f.write(image)

                    image_files.append(image_path)

            if not image_files:
                return JSONResponse(
                    {"error": "Word dosyasında resim bulunamadı."},
                    status_code=400
                )

            zip_path = unique_path("word_resimler.zip")

            with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_STORED) as zipf:
                for img in image_files:
                    zipf.write(img, os.path.basename(img))

            add_history(
                "Word Resimleri Çıkar",
                [file.filename],
                os.path.basename(zip_path)
            )

            return FileResponse(
                zip_path,
                filename="word_resimler.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse(
                {"error": str(e)},
                status_code=500
            )


    @app.post("/word-info")
    async def word_info(file: UploadFile = File(...)):
        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith(".docx"):
                return JSONResponse(
                    {"error": "Lütfen .docx formatında Word dosyası yükleyin."},
                    status_code=400
                )

            doc = Document(input_path)

            paragraph_count = len(doc.paragraphs)
            table_count = len(doc.tables)
            word_count = 0

            for paragraph in doc.paragraphs:
                word_count += len(paragraph.text.split())

            return {
                "file_name": original_name,
                "paragraph_count": paragraph_count,
                "table_count": table_count,
                "word_count": word_count
            }

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)