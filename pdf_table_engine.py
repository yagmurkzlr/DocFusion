import cv2
import numpy as np
import pytesseract


def read_cv_image(path):
    data = np.fromfile(path, dtype=np.uint8)
    img = cv2.imdecode(data, cv2.IMREAD_COLOR)

    if img is None:
        raise RuntimeError("Görsel okunamadı.")

    return img


def ocr_cell(cell_img, lang="tur"):
    gray = cv2.cvtColor(cell_img, cv2.COLOR_BGR2GRAY)
    gray = cv2.resize(
        gray,
        None,
        fx=2,
        fy=2,
        interpolation=cv2.INTER_CUBIC
    )

    text = pytesseract.image_to_string(
        gray,
        lang=lang,
        config="--psm 6"
    )

    return " ".join(text.split())


def merge_lines(lines, gap=10):
    merged = []

    for line in lines:
        if not merged or line - merged[-1][-1] > gap:
            merged.append([line])
        else:
            merged[-1].append(line)

    return [
        int(sum(group) / len(group))
        for group in merged
    ]


def extract_table_cells(image, lang="tur"):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

    thresh = cv2.threshold(
        gray,
        180,
        255,
        cv2.THRESH_BINARY_INV
    )[1]

    h_kernel = cv2.getStructuringElement(
        cv2.MORPH_RECT,
        (max(80, image.shape[1] // 5), 1)
    )

    v_kernel = cv2.getStructuringElement(
        cv2.MORPH_RECT,
        (1, max(80, image.shape[0] // 5))
    )

    h_lines = cv2.morphologyEx(
        thresh,
        cv2.MORPH_OPEN,
        h_kernel
    )

    v_lines = cv2.morphologyEx(
        thresh,
        cv2.MORPH_OPEN,
        v_kernel
    )

    h_projection = np.sum(h_lines, axis=1)
    v_projection = np.sum(v_lines, axis=0)

    y_lines = [
        i for i, v in enumerate(h_projection)
        if v > 255 * (image.shape[1] * 0.45)
    ]

    x_lines = [
        i for i, v in enumerate(v_projection)
        if v > 255 * (image.shape[0] * 0.45)
    ]

    y_lines = merge_lines(y_lines)
    x_lines = merge_lines(x_lines)

    rows = []

    if len(x_lines) < 2 or len(y_lines) < 2:
        return rows

    for r in range(len(y_lines) - 1):
        row_data = []

        for c in range(len(x_lines) - 1):

            x1, x2 = x_lines[c], x_lines[c + 1]
            y1, y2 = y_lines[r], y_lines[r + 1]

            if x2 - x1 < 20 or y2 - y1 < 15:
                row_data.append("")
                continue

            cell_img = image[
                y1 + 4:y2 - 4,
                x1 + 4:x2 - 4
            ]

            text = ocr_cell(
                cell_img,
                lang=lang
            )

            row_data.append(text)

        rows.append(row_data)

    return rows