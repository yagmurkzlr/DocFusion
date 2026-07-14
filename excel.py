from fastapi import UploadFile, File, Form
from fastapi.responses import FileResponse, JSONResponse
import os
import uuid
import zipfile
import csv
from openpyxl import load_workbook, Workbook
import shutil

EXCEL_JOBS = {}


def register_excel_routes(app, save_upload_file, make_zip, add_history, OUTPUT_FOLDER):

    def safe_name(name):
        return os.path.splitext(name)[0].replace(" ", "_")

    def unique_path(filename):
        return os.path.join(OUTPUT_FOLDER, f"{uuid.uuid4().hex}_{filename}")

    def make_single_zip(file_path, zip_filename="excel_cikti.zip"):
        zip_path = unique_path(zip_filename)

        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED) as zipf:
            if os.path.exists(file_path):
                zipf.write(file_path, os.path.basename(file_path))

        return zip_path

    
    def make_bulk_zip(file_paths, zip_filename):
        zip_path = unique_path(zip_filename)

        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zipf:
            for file_path in file_paths:
                if os.path.exists(file_path):
                    zipf.write(file_path, os.path.basename(file_path))

        return zip_path


    def convert_excel_to_pdf(input_path, output_path, orientation="portrait"):
        import subprocess

        # 1) LibreOffice (Linux/Azure/macOS — ve Windows'ta kuruluysa)
        libreoffice = shutil.which("soffice") or shutil.which("libreoffice")
        if libreoffice:
            temp_dir = os.path.dirname(output_path)
            subprocess.run(
                [libreoffice, "--headless", "--convert-to", "pdf", "--outdir", temp_dir, input_path],
                check=True,
                timeout=120,
            )
            generated = os.path.join(
                temp_dir,
                os.path.splitext(os.path.basename(input_path))[0] + ".pdf",
            )
            if generated != output_path and os.path.exists(generated):
                os.replace(generated, output_path)
            return output_path

        # 2) Microsoft Excel COM (sadece Windows, yedek)
        excel = None
        workbook = None
        try:
            import pythoncom
            import win32com.client

            pythoncom.CoInitialize()
            orientation = str(orientation).strip().lower()

            temp_path = input_path.replace(".xlsx", "_print.xlsx").replace(".xlsm", "_print.xlsm")
            shutil.copy2(input_path, temp_path)

            excel = win32com.client.DispatchEx("Excel.Application")
            excel.Visible = False
            excel.DisplayAlerts = False
            excel.ScreenUpdating = False
            excel.EnableEvents = False

            workbook = excel.Workbooks.Open(os.path.abspath(temp_path), UpdateLinks=0, ReadOnly=False)

            for sheet in workbook.Worksheets:
                sheet.Activate()
                used = sheet.UsedRange
                last_row = used.Row + used.Rows.Count - 1
                last_col = used.Column + used.Columns.Count - 1
                sheet.PageSetup.PrintArea = sheet.Range(
                    sheet.Cells(1, 1), sheet.Cells(last_row, last_col)
                ).Address
                sheet.PageSetup.Orientation = 2 if orientation == "landscape" else 1
                sheet.PageSetup.Zoom = False
                sheet.PageSetup.FitToPagesWide = 1
                sheet.PageSetup.FitToPagesTall = 1
                sheet.PageSetup.LeftMargin = excel.InchesToPoints(0.2)
                sheet.PageSetup.RightMargin = excel.InchesToPoints(0.2)
                sheet.PageSetup.TopMargin = excel.InchesToPoints(0.2)
                sheet.PageSetup.BottomMargin = excel.InchesToPoints(0.2)
                sheet.PageSetup.CenterHorizontally = True
                sheet.PageSetup.CenterVertically = True

            workbook.ExportAsFixedFormat(
                Type=0,
                Filename=os.path.abspath(output_path),
                Quality=0,
                IncludeDocProperties=True,
                IgnorePrintAreas=False,
                OpenAfterPublish=False,
            )
            return output_path

        except Exception as e:
            raise RuntimeError(f"Excel → PDF dönüşümü başarısız: {e}")

        finally:
            try:
                if workbook:
                    workbook.Close(False)
            except Exception:
                pass
            try:
                if excel:
                    excel.Quit()
            except Exception:
                pass
            try:
                pythoncom.CoUninitialize()
            except Exception:
                pass

    @app.post("/excel-to-csv")
    async def excel_to_csv(file: UploadFile = File(...)):
        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith((".xlsx", ".xlsm")):
                return JSONResponse({"error": "Lütfen .xlsx veya .xlsm dosyası yükleyin."}, status_code=400)

            wb = load_workbook(input_path, data_only=True)
            ws = wb.active

            base = safe_name(original_name)
            output_path = unique_path(f"{base}.csv")

            with open(output_path, "w", encoding="utf-8-sig", newline="") as f:
                writer = csv.writer(f, delimiter=";")
                for row in ws.iter_rows(values_only=True):
                    writer.writerow(["" if cell is None else cell for cell in row])

            zip_path = make_single_zip(output_path, "excel_csv_cikti.zip")
            add_history("Excel → CSV", [file.filename], os.path.basename(zip_path))

            return FileResponse(zip_path, filename="excel_csv_cikti.zip", media_type="application/zip")

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)


    @app.post("/excel-to-csv-start")
    async def excel_to_csv_start(files: list[UploadFile] = File(...)):
        import threading

        job_id = uuid.uuid4().hex

        saved_files = []
        for file in files:
            input_path, original_name = save_upload_file(file)
            saved_files.append((input_path, original_name, file.filename))

        EXCEL_JOBS[job_id] = {
            "status": "running",
            "progress": 0,
            "message": "Excel → CSV işlemi başlatıldı...",
            "download_url": None
        }

        def worker():
            try:
                output_files = []
                total = len(saved_files)

                for index, (input_path, original_name, filename) in enumerate(saved_files, start=1):

                    if not original_name.lower().endswith((".xlsx", ".xlsm")):
                        continue

                    wb = load_workbook(input_path, data_only=True)
                    ws = wb.active

                    base = safe_name(original_name)
                    output_path = unique_path(f"{base}.csv")

                    with open(output_path, "w", encoding="utf-8-sig", newline="") as f:
                        writer = csv.writer(f, delimiter=";")
                        for row in ws.iter_rows(values_only=True):
                            writer.writerow(["" if cell is None else cell for cell in row])

                    output_files.append(output_path)

                    EXCEL_JOBS[job_id]["progress"] = int((index / total) * 90)
                    EXCEL_JOBS[job_id]["message"] = f"{index}/{total} Excel CSV yapıldı"

                zip_path = make_bulk_zip(output_files, "excel_csv_toplu_cikti.zip")

                EXCEL_JOBS[job_id]["status"] = "done"
                EXCEL_JOBS[job_id]["progress"] = 100
                EXCEL_JOBS[job_id]["message"] = "Excel → CSV toplu işlem tamamlandı"
                EXCEL_JOBS[job_id]["download_url"] = f"http://127.0.0.1:8001/download/{os.path.basename(zip_path)}"

            except Exception as e:
                EXCEL_JOBS[job_id]["status"] = "error"
                EXCEL_JOBS[job_id]["message"] = str(e)

        threading.Thread(target=worker, daemon=True).start()

        return {"job_id": job_id}

    @app.post("/csv-to-excel")
    async def csv_to_excel(file: UploadFile = File(...)):
        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith(".csv"):
                return JSONResponse({"error": "Lütfen .csv dosyası yükleyin."}, status_code=400)

            wb = Workbook()
            ws = wb.active
            ws.title = "CSV Verileri"

            with open(input_path, "r", encoding="utf-8-sig") as f:
                sample = f.read(2048)
                f.seek(0)

                delimiter = ";" if sample.count(";") >= sample.count(",") else ","
                reader = csv.reader(f, delimiter=delimiter)

                for row_index, row in enumerate(reader, start=1):
                    for col_index, value in enumerate(row, start=1):
                        ws.cell(row=row_index, column=col_index, value=value)

            base = safe_name(original_name)
            output_path = unique_path(f"{base}.xlsx")
            wb.save(output_path)

            zip_path = make_single_zip(output_path, "csv_excel_cikti.zip")
            add_history("CSV → Excel", [file.filename], os.path.basename(zip_path))

            return FileResponse(zip_path, filename="csv_excel_cikti.zip", media_type="application/zip")

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    @app.post("/excel-to-pdf")
    async def excel_to_pdf(
        file: UploadFile = File(...),
        orientation: str = Form("portrait")
    ):

        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith((".xlsx", ".xlsm", ".xls")):
                return JSONResponse(
                    {"error": "Lütfen .xlsx, .xlsm veya .xls Excel dosyası yükleyin."},
                    status_code=400
                )

            base = safe_name(original_name)
            output_path = unique_path(f"{base}.pdf")

            convert_excel_to_pdf(input_path, output_path, orientation)

            zip_path = make_single_zip(output_path, "excel_pdf_cikti.zip")
            add_history("Excel → PDF", [file.filename], os.path.basename(zip_path))

            return FileResponse(zip_path, filename="excel_pdf_cikti.zip", media_type="application/zip")

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)


    @app.post("/excel-to-pdf-start")
    async def excel_to_pdf_start(
        files: list[UploadFile] = File(...),
        orientation: str = Form("portrait")
    ):
        import threading

        job_id = uuid.uuid4().hex

        saved_files = []
        for file in files:
            input_path, original_name = save_upload_file(file)
            saved_files.append((input_path, original_name, file.filename))

        EXCEL_JOBS[job_id] = {
            "status": "running",
            "progress": 0,
            "message": "Excel → PDF işlemi başlatıldı...",
            "download_url": None
        }

        def worker():
            try:
                output_files = []
                total = len(saved_files)

                for index, (input_path, original_name, filename) in enumerate(saved_files, start=1):
                    base = safe_name(original_name)
                    output_path = unique_path(f"{base}.pdf")

                    convert_excel_to_pdf(input_path, output_path, orientation)
                    output_files.append(output_path)

                    EXCEL_JOBS[job_id]["progress"] = int((index / total) * 90)
                    EXCEL_JOBS[job_id]["message"] = f"{index}/{total} Excel PDF yapıldı"

                zip_path = make_bulk_zip(output_files, "excel_pdf_toplu_cikti.zip")

                EXCEL_JOBS[job_id]["status"] = "done"
                EXCEL_JOBS[job_id]["progress"] = 100
                EXCEL_JOBS[job_id]["message"] = "Excel → PDF toplu işlem tamamlandı"
                EXCEL_JOBS[job_id]["download_url"] = f"http://127.0.0.1:8001/download/{os.path.basename(zip_path)}"

            except Exception as e:
                EXCEL_JOBS[job_id]["status"] = "error"
                EXCEL_JOBS[job_id]["message"] = str(e)

        threading.Thread(target=worker, daemon=True).start()

        return {"job_id": job_id}


    @app.post("/excel-to-word-start")
    async def excel_to_word_start(files: list[UploadFile] = File(...)):
        import threading

        job_id = uuid.uuid4().hex

        saved_files = []
        for file in files:
            input_path, original_name = save_upload_file(file)
            saved_files.append((input_path, original_name, file.filename))

        EXCEL_JOBS[job_id] = {
            "status": "running",
            "progress": 0,
            "message": "Excel → Word işlemi başlatıldı...",
            "download_url": None
        }

        def worker():
            try:
                from docx import Document
                from docx.shared import Pt, Inches
                from docx.enum.section import WD_ORIENT
                from docx.enum.text import WD_ALIGN_PARAGRAPH
                from docx.enum.table import WD_TABLE_ALIGNMENT

                output_files = []
                total = len(saved_files)

                for index, (input_path, original_name, filename) in enumerate(saved_files, start=1):
                    wb = load_workbook(input_path, data_only=True, read_only=True)

                    doc = Document()

                    section = doc.sections[0]
                    section.orientation = WD_ORIENT.LANDSCAPE
                    section.page_width, section.page_height = section.page_height, section.page_width
                    section.top_margin = Inches(0.4)
                    section.bottom_margin = Inches(0.4)
                    section.left_margin = Inches(0.4)
                    section.right_margin = Inches(0.4)

                    title = doc.add_heading("Excel Verileri", level=1)
                    title.alignment = WD_ALIGN_PARAGRAPH.CENTER

                    for sheet_index, sheet_name in enumerate(wb.sheetnames):
                        ws = wb[sheet_name]

                        if sheet_index > 0:
                            doc.add_page_break()

                        doc.add_heading(sheet_name, level=2)

                        rows = []

                        for row in ws.iter_rows(values_only=True):
                            cleaned = ["" if cell is None else str(cell) for cell in row]

                            while cleaned and cleaned[-1] == "":
                                cleaned.pop()

                            if cleaned:
                                rows.append(cleaned)

                        if not rows:
                            doc.add_paragraph("Bu sayfa boş.")
                            continue

                        max_cols = max(len(row) for row in rows)

                        table = doc.add_table(rows=0, cols=max_cols)
                        table.style = "Table Grid"
                        table.alignment = WD_TABLE_ALIGNMENT.CENTER
                        table.autofit = True

                        for r_index, row_data in enumerate(rows):
                            cells = table.add_row().cells

                            for c_index in range(max_cols):
                                value = row_data[c_index] if c_index < len(row_data) else ""
                                cells[c_index].text = value

                                for paragraph in cells[c_index].paragraphs:
                                    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                                    for run in paragraph.runs:
                                        run.font.size = Pt(8)
                                        if r_index == 0:
                                            run.bold = True

                    base = safe_name(original_name)
                    output_path = unique_path(f"{base}.docx")
                    doc.save(output_path)
                    output_files.append(output_path)

                    EXCEL_JOBS[job_id]["progress"] = int((index / total) * 90)
                    EXCEL_JOBS[job_id]["message"] = f"{index}/{total} Excel Word yapıldı"

                zip_path = make_bulk_zip(output_files, "excel_word_toplu_cikti.zip")

                EXCEL_JOBS[job_id]["status"] = "done"
                EXCEL_JOBS[job_id]["progress"] = 100
                EXCEL_JOBS[job_id]["message"] = "Excel → Word toplu işlem tamamlandı"
                EXCEL_JOBS[job_id]["download_url"] = f"http://127.0.0.1:8001/download/{os.path.basename(zip_path)}"

            except Exception as e:
                EXCEL_JOBS[job_id]["status"] = "error"
                EXCEL_JOBS[job_id]["message"] = str(e)

        threading.Thread(target=worker, daemon=True).start()

        return {"job_id": job_id}


    @app.post("/excel-to-jpg-start")
    async def excel_to_jpg_start(
        files: list[UploadFile] = File(...),
        orientation: str = Form("landscape"),
        dpi: int = Form(120)
    ):
        import threading
        import fitz

        job_id = uuid.uuid4().hex

        saved_files = []
        for file in files:
            input_path, original_name = save_upload_file(file)
            saved_files.append((input_path, original_name, file.filename))

        EXCEL_JOBS[job_id] = {
            "status": "running",
            "progress": 0,
            "message": "Excel → JPG işlemi başlatıldı...",
            "download_url": None
        }

        def worker():
            try:
                jpg_files = []
                total = len(saved_files)

                for index, (input_path, original_name, filename) in enumerate(saved_files, start=1):

                    base = safe_name(original_name)

                    temp_pdf_path = unique_path(f"{base}_temp.pdf")

                    convert_excel_to_pdf(
                        input_path,
                        temp_pdf_path,
                        orientation
                    )

                    pdf = fitz.open(temp_pdf_path)

                    zoom = dpi / 72
                    matrix = fitz.Matrix(zoom, zoom)

                    for page_index in range(len(pdf)):
                        page = pdf[page_index]

                        pix = page.get_pixmap(
                            matrix=matrix,
                            alpha=False
                        )

                        jpg_path = unique_path(
                            f"{base}_sayfa_{page_index + 1}.jpg"
                        )

                        pix.save(jpg_path)
                        jpg_files.append(jpg_path)

                    pdf.close()

                    EXCEL_JOBS[job_id]["progress"] = int((index / total) * 90)
                    EXCEL_JOBS[job_id]["message"] = f"{index}/{total} Excel JPG yapıldı"

                zip_path = make_bulk_zip(
                    jpg_files,
                    "excel_jpg_toplu_cikti.zip"
                )

                EXCEL_JOBS[job_id]["status"] = "done"
                EXCEL_JOBS[job_id]["progress"] = 100
                EXCEL_JOBS[job_id]["message"] = "Excel → JPG toplu işlem tamamlandı"
                EXCEL_JOBS[job_id]["download_url"] = (
                    f"http://127.0.0.1:8001/download/{os.path.basename(zip_path)}"
                )

            except Exception as e:
                EXCEL_JOBS[job_id]["status"] = "error"
                EXCEL_JOBS[job_id]["message"] = str(e)

        threading.Thread(target=worker, daemon=True).start()

        return {"job_id": job_id}

    @app.post("/excel-to-word")
    async def excel_to_word(file: UploadFile = File(...)):
        try:
            from docx import Document
            from docx.shared import Pt, Inches
            from docx.enum.section import WD_ORIENT
            from docx.enum.text import WD_ALIGN_PARAGRAPH
            from docx.enum.table import WD_TABLE_ALIGNMENT

            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith((".xlsx", ".xlsm")):
                return JSONResponse(
                    {"error": "Lütfen .xlsx veya .xlsm Excel dosyası yükleyin."},
                    status_code=400
                )

            wb = load_workbook(input_path, data_only=True, read_only=True)

            doc = Document()

            section = doc.sections[0]
            section.orientation = WD_ORIENT.LANDSCAPE
            section.page_width, section.page_height = section.page_height, section.page_width
            section.top_margin = Inches(0.4)
            section.bottom_margin = Inches(0.4)
            section.left_margin = Inches(0.4)
            section.right_margin = Inches(0.4)

            title = doc.add_heading("Excel Verileri", level=1)
            title.alignment = WD_ALIGN_PARAGRAPH.CENTER

            for sheet_index, sheet_name in enumerate(wb.sheetnames):
                ws = wb[sheet_name]

                if sheet_index > 0:
                    doc.add_page_break()

                doc.add_heading(sheet_name, level=2)

                rows = []

                for row in ws.iter_rows(values_only=True):
                    cleaned = ["" if cell is None else str(cell) for cell in row]

                    while cleaned and cleaned[-1] == "":
                        cleaned.pop()

                    if cleaned:
                        rows.append(cleaned)

                if not rows:
                    doc.add_paragraph("Bu sayfa boş.")
                    continue

                max_cols = max(len(row) for row in rows)

                table = doc.add_table(rows=0, cols=max_cols)
                table.style = "Table Grid"
                table.alignment = WD_TABLE_ALIGNMENT.CENTER
                table.autofit = True

                for r_index, row_data in enumerate(rows):
                    cells = table.add_row().cells

                    for c_index in range(max_cols):
                        value = row_data[c_index] if c_index < len(row_data) else ""
                        cells[c_index].text = value

                        for paragraph in cells[c_index].paragraphs:
                            paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                            for run in paragraph.runs:
                                run.font.size = Pt(8)
                                if r_index == 0:
                                    run.bold = True

            base = safe_name(original_name)
            output_path = unique_path(f"{base}.docx")
            doc.save(output_path)

            zip_path = make_single_zip(output_path, "excel_word_cikti.zip")
            add_history("Excel → Word", [file.filename], os.path.basename(zip_path))

            return FileResponse(
                zip_path,
                filename="excel_word_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)


    @app.post("/excel-to-jpg")
    async def excel_to_jpg(
        file: UploadFile = File(...),
        orientation: str = Form("landscape"),
        dpi: int = Form(300)
    ):
        try:
            import fitz

            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith((".xlsx", ".xlsm", ".xls")):
                return JSONResponse(
                    {"error": "Lütfen .xlsx, .xlsm veya .xls Excel dosyası yükleyin."},
                    status_code=400
                )

            base = safe_name(original_name)

            temp_pdf_path = unique_path(f"{base}_temp.pdf")

            # Önce Excel'i kaliteli PDF'e çeviriyoruz
            convert_excel_to_pdf(input_path, temp_pdf_path, orientation)

            pdf = fitz.open(temp_pdf_path)

            zip_path = unique_path("excel_jpg_cikti.zip")

            zoom = dpi / 72
            matrix = fitz.Matrix(zoom, zoom)

            with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zipf:
                for page_index in range(len(pdf)):
                    page = pdf[page_index]

                    pix = page.get_pixmap(
                        matrix=matrix,
                        alpha=False
                    )

                    jpg_path = unique_path(f"{base}_sayfa_{page_index + 1}.jpg")
                    pix.save(jpg_path)

                    zipf.write(jpg_path, os.path.basename(jpg_path))

            pdf.close()

            add_history("Excel → JPG", [file.filename], os.path.basename(zip_path))

            return FileResponse(
                zip_path,
                filename="excel_jpg_cikti.zip",
                media_type="application/zip"
            )

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)



    @app.post("/excel-info")
    async def excel_info(file: UploadFile = File(...)):
        try:
            input_path, original_name = save_upload_file(file)

            if not original_name.lower().endswith((".xlsx", ".xlsm")):
                return JSONResponse({"error": "Lütfen Excel dosyası yükleyin."}, status_code=400)

            wb = load_workbook(input_path, read_only=True, data_only=True)

            sheets = []

            for sheet_name in wb.sheetnames:
                ws = wb[sheet_name]
                sheets.append({
                    "sheet_name": sheet_name,
                    "max_row": ws.max_row,
                    "max_column": ws.max_column
                })

            return {
                "file_name": original_name,
                "sheet_count": len(wb.sheetnames),
                "sheets": sheets
            }

        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)


    @app.get("/excel-progress/{job_id}")
    async def excel_progress(job_id: str):
        return EXCEL_JOBS.get(job_id, {
            "status": "error",
            "progress": 0,
            "message": "İş bulunamadı.",
            "download_url": None
        })