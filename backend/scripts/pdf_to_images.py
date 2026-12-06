import argparse
import json
from pathlib import Path

import fitz


def normalize_rotation(value):
    if value is None:
        return "auto"

    value = str(value).lower()
    if value in {"auto", "0", "90", "180", "270"}:
        return value

    raise ValueError("rotation must be auto, 0, 90, 180, or 270")


def render_pdf_to_images(pdf_path, output_dir, dpi=200, max_pages=20, rotation="auto"):
    pdf_path = Path(pdf_path).resolve()
    output_dir = Path(output_dir).resolve()

    if not pdf_path.exists():
        raise FileNotFoundError(f"PDF file not found: {pdf_path}")

    rotation = normalize_rotation(rotation)
    scale = dpi / 72
    matrix = fitz.Matrix(scale, scale)
    output_files = []

    with fitz.open(pdf_path) as document:
        if document.needs_pass:
            raise ValueError("encrypted_pdf_not_supported")

        if max_pages < 1:
            raise ValueError("max_pages_must_be_positive")
        if len(document) > max_pages:
            raise ValueError(f"pdf_page_limit_exceeded:{len(document)}:{max_pages}")

        output_dir.mkdir(parents=True, exist_ok=True)
        for page_index in range(len(document)):
            page = document.load_page(page_index)
            render_matrix = matrix

            if rotation != "auto":
                render_matrix = matrix.prerotate(int(rotation))

            pixmap = page.get_pixmap(matrix=render_matrix, alpha=False)

            # In auto mode PyMuPDF applies the PDF page rotation metadata. If the
            # rendered page is still landscape, rotate it to portrait for invoices.
            if rotation == "auto" and pixmap.width > pixmap.height:
                pixmap = page.get_pixmap(matrix=matrix.prerotate(90), alpha=False)

            output_path = output_dir / f"{pdf_path.stem}-page-{page_index + 1:03}.png"
            pixmap.save(output_path)
            output_files.append(str(output_path))

    return output_files


def main():
    parser = argparse.ArgumentParser(description="Convert PDF pages to PNG images.")
    parser.add_argument("--pdf", required=True, help="Path to the PDF file.")
    parser.add_argument("--output-dir", required=True, help="Directory for rendered PNG files.")
    parser.add_argument("--dpi", type=int, default=200, help="Render DPI.")
    parser.add_argument("--max-pages", type=int, default=20, help="Maximum accepted PDF page count; longer files are rejected in full.")
    parser.add_argument("--rotation", default="auto", help="auto, 0, 90, 180, or 270.")
    args = parser.parse_args()

    files = render_pdf_to_images(
        pdf_path=args.pdf,
        output_dir=args.output_dir,
        dpi=args.dpi,
        max_pages=args.max_pages,
        rotation=args.rotation,
    )
    with fitz.open(args.pdf) as document:
        page_texts = [page.get_text("text", sort=True) for page in document]
    # Embedded text assists vision on dense tables. Oversized text is omitted as
    # an aid only; every accepted page is still represented by its full image.
    if sum(len(text) for text in page_texts) > 200000:
        page_texts = []
    else:
        page_texts = [text if len(text) <= 30000 else "" for text in page_texts]
    print(json.dumps({"images": files, "page_texts": page_texts}, ensure_ascii=True))


if __name__ == "__main__":
    main()
