from fastapi import UploadFile, File, Form
from fastapi.responses import FileResponse, JSONResponse
import os
import uuid
import fitz
from io import BytesIO
from PIL import Image


def register_pdf_extra_routes(
    app,
    save_upload_file,
    make_zip,
    add_history,
    OUTPUT_FOLDER
):

    @app.post("/add-page-numbers")
    async def add_page_numbers(
        file: UploadFile = File(...),
        position: str = Form("bottom-right"),
        text_type: str = Form("number")
    ):
        try:
            input_path, original_name = save_upload_file(file)
            base_name = os.path.splitext(original_name)[0]

            pdf = fitz.open(input_path)
            total_pages = len(pdf)

            for page_index in range(total_pages):
                page = pdf[page_index]
                rect = page.rect

                if text_type == "page-total":
                    text = f"Sayfa {page_index + 1} / {total_pages}"
                else:
                    text = str(page_index + 1)

                font_size = 12
                margin = 36
                text_width = fitz.get_text_length(text, fontsize=font_size)

                if position == "top-left":
                    x = margin
                    y = margin
                elif position == "top-right":
                    x = rect.width - margin - text_width
                    y = margin
                elif position == "bottom-left":
                    x = margin
                    y = rect.height - margin
                elif position == "bottom-center":
                    x = (rect.width - text_width) / 2
                    y = rect.height - margin
                else:
                    x = rect.width - margin - text_width
                    y = rect.height - margin

                page.insert_text(
                    (x, y),
                    text,
                    fontsize=font_size,
                    color=(0, 0, 0)
                )

            output_name = f"{base_name}_sayfa_numarali_{uuid.uuid4().hex}.pdf"
            output_path = os.path.join(OUTPUT_FOLDER, output_name)

            pdf.save(output_path)
            pdf.close()

            add_history("PDF Sayfa Numarası Ekle", [file.filename], output_name)

            return FileResponse(
                output_path,
                media_type="application/pdf",
                filename="sayfa_numarali.pdf"
            )

        except Exception as e:
            return JSONResponse(status_code=500, content={"error": str(e)})

    @app.post("/split-pdf")
    async def split_pdf(file: UploadFile = File(...)):
        try:
            input_path, original_name = save_upload_file(file)
            base_name = os.path.splitext(original_name)[0]

            pdf = fitz.open(input_path)
            output_files = []

            for page_index in range(len(pdf)):
                new_pdf = fitz.open()
                new_pdf.insert_pdf(pdf, from_page=page_index, to_page=page_index)

                output_path = os.path.join(
                    OUTPUT_FOLDER,
                    f"{base_name}_sayfa_{page_index + 1}_{uuid.uuid4().hex}.pdf"
                )

                new_pdf.save(output_path)
                new_pdf.close()
                output_files.append(output_path)

            pdf.close()

            zip_name = f"pdf_bolunmus_{uuid.uuid4().hex}.zip"
            zip_path = make_zip(output_files, zip_name)

            add_history("PDF Böl", [file.filename], zip_name)

            return FileResponse(
                zip_path,
                media_type="application/zip",
                filename="pdf_bolunmus.zip"
            )

        except Exception as e:
            return JSONResponse(status_code=500, content={"error": str(e)})

    @app.post("/delete-pdf-pages")
    async def delete_pdf_pages(
        file: UploadFile = File(...),
        pages: str = Form(...)
    ):
        try:
            input_path, original_name = save_upload_file(file)
            base_name = os.path.splitext(original_name)[0]

            pdf = fitz.open(input_path)

            delete_pages = [
                int(page.strip()) - 1
                for page in pages.split(",")
                if page.strip().isdigit()
            ]

            for page_index in sorted(delete_pages, reverse=True):
                if 0 <= page_index < len(pdf):
                    pdf.delete_page(page_index)

            output_name = f"{base_name}_sayfa_silindi_{uuid.uuid4().hex}.pdf"
            output_path = os.path.join(OUTPUT_FOLDER, output_name)

            pdf.save(output_path)
            pdf.close()

            add_history("PDF Sayfa Sil", [file.filename], output_name)

            return FileResponse(
                output_path,
                media_type="application/pdf",
                filename="sayfa_silindi.pdf"
            )

        except Exception as e:
            return JSONResponse(status_code=500, content={"error": str(e)})

    @app.post("/rotate-pdf-pages")
    async def rotate_pdf_pages(
        file: UploadFile = File(...),
        pages: str = Form(...),
        angle: int = Form(90)
    ):
        try:
            input_path, original_name = save_upload_file(file)
            base_name = os.path.splitext(original_name)[0]

            pdf = fitz.open(input_path)

            rotate_pages = [
                int(page.strip()) - 1
                for page in pages.split(",")
                if page.strip().isdigit()
            ]

            for page_index in rotate_pages:
                if 0 <= page_index < len(pdf):
                    page = pdf[page_index]
                    page.set_rotation((page.rotation + angle) % 360)

            output_name = f"{base_name}_donduruldu_{uuid.uuid4().hex}.pdf"
            output_path = os.path.join(OUTPUT_FOLDER, output_name)

            pdf.save(output_path)
            pdf.close()

            add_history("PDF Sayfa Döndür", [file.filename], output_name)

            return FileResponse(
                output_path,
                media_type="application/pdf",
                filename="pdf_donduruldu.pdf"
            )

        except Exception as e:
            return JSONResponse(status_code=500, content={"error": str(e)})
   
   

    @app.post("/add-watermark")
    async def add_watermark(
        file: UploadFile = File(...),
        watermark_text: str = Form(""),
        logo_file: UploadFile = File(None),
        position: str = Form("center"),
        angle: int = Form(-35),
        font_size: int = Form(42),
        opacity: float = Form(0.25),
        color: str = Form("gray")
    ):
        try:
            input_path, original_name = save_upload_file(file)
            base_name = os.path.splitext(original_name)[0]

            pdf = fitz.open(input_path)

            color_map = {
                "gray": (0.65, 0.65, 0.65),
                "black": (0, 0, 0),
                "red": (1, 0, 0),
                "blue": (0, 0, 1),
                "green": (0, 0.5, 0)
            }

            logo_bytes = None

            if logo_file:
                raw_logo = await logo_file.read()

                image = Image.open(BytesIO(raw_logo)).convert("RGBA")

                alpha = image.getchannel("A")
                alpha = alpha.point(lambda p: int(p * 0.20))
                image.putalpha(alpha)

                logo_buffer = BytesIO()
                image.save(logo_buffer, format="PNG")
                logo_bytes = logo_buffer.getvalue()

            for page in pdf:
                rect = page.rect
                center = fitz.Point(rect.width / 2, rect.height / 2)

                if watermark_text:
                    text_width = fitz.get_text_length(
                        watermark_text,
                        fontname="helv",
                        fontsize=font_size
                    )

                    start_point = fitz.Point(
                        center.x - text_width / 2,
                        center.y
                    )

                    matrix = fitz.Matrix(1, 1).prerotate(angle)

                    page.insert_text(
                        start_point,
                        watermark_text,
                        fontsize=font_size,
                        fontname="helv",
                        color=color_map.get(color, (0.65, 0.65, 0.65)),
                        fill_opacity=opacity,
                        overlay=True,
                        morph=(center, matrix)
                    )

                if logo_bytes:
                    logo_width = 240
                    logo_height = 240

                    logo_rect = fitz.Rect(
                        center.x - logo_width / 2,
                        center.y - logo_height / 2,
                        center.x + logo_width / 2,
                        center.y + logo_height / 2
                    )

                    page.insert_image(
                        logo_rect,
                        stream=logo_bytes,
                        overlay=False
                    )

            output_name = f"{base_name}_filigranli_{uuid.uuid4().hex}.pdf"
            output_path = os.path.join(OUTPUT_FOLDER, output_name)

            pdf.save(output_path, garbage=4, deflate=True)
            pdf.close()

            add_history("PDF Filigran Ekle", [file.filename], output_name)

            return FileResponse(
                output_path,
                media_type="application/pdf",
                filename="filigranli_pdf.pdf"
            )

        except Exception as e:
            return JSONResponse(status_code=500, content={"error": str(e)})