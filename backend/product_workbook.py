from io import BytesIO
from zipfile import BadZipFile, ZipFile

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from defusedxml.common import DefusedXmlException
from xml.etree.ElementTree import ParseError

HEADERS = ("slug", "name", "category", "description", "price", "colour", "image", "alt", "variant", "stock", "active")


def workbook_products(content):
    size_limit = 12 * 1024 * 1024
    try:
        with ZipFile(BytesIO(content)) as archive:
            if len(archive.infolist()) > 200 or sum(item.file_size for item in archive.infolist()) > size_limit:
                raise ValueError("The Excel workbook is too large.")
        workbook = load_workbook(BytesIO(content), read_only=True, data_only=False, keep_links=False)
        try:
            sheet = workbook["Products"] if "Products" in workbook.sheetnames else workbook.active
            if sheet is None or not hasattr(sheet, "iter_rows"):
                raise ValueError("The workbook must contain a Products worksheet.")
            cells = sheet.iter_rows(max_col=len(HEADERS), max_row=503)
            if tuple(str(cell.value or "").strip().lower() for cell in next(cells, ())) != HEADERS:
                raise ValueError("The first row must use the template column names in order.")
            items = {}
            errors = []
            for number, row in enumerate(cells, 2):
                if not any(cell.value is not None for cell in row):
                    continue
                if number > 501:
                    raise ValueError("Import up to 500 variant rows per workbook.")
                row = [cell.value if getattr(cell, "data_type", "") != "f" else None for cell in row]
                slug, name, category, description, price, colour, image, alt, variant, stock, active = row
                try:
                    slug = str(slug or "").strip().lower()
                    active_value = str(active if active is not None else "no").strip().lower()
                    if active_value not in {"yes", "no", "true", "false", "1", "0"}:
                        raise ValueError("Active must be Yes or No.")
                    data = {"slug": slug, "name": name, "category": category, "description": description,
                            "price": price, "color": colour, "image": image, "alt": alt, "active": active_value in {"yes", "true", "1"}}
                    item = items.setdefault(slug, (number, data, []))
                    if data != item[1]:
                        raise ValueError("Rows for the same slug must repeat the same product details.")
                    item[2].append({"name": variant, "stock": stock})
                except ValueError as error:
                    errors.append({"row": number, "message": str(error)})
            if not items and not errors:
                raise ValueError("Add at least one product row.")
            return items, errors
        finally:
            workbook.close()
    except (BadZipFile, InvalidFileException, DefusedXmlException, ParseError, KeyError, OSError) as error:
        raise ValueError("Choose a valid .xlsx workbook.") from error
