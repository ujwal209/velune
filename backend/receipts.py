from datetime import datetime
from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.graphics.shapes import Circle, Drawing, Rect
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

PLUM = colors.HexColor("#30203A")
INK = colors.HexColor("#261C29")
MUTED = colors.HexColor("#675A6B")
LINE = colors.HexColor("#E7DCE8")
PALE = colors.HexColor("#F5EDF5")
ROSE = colors.HexColor("#EBC6DC")
PAGE_WIDTH, PAGE_HEIGHT = A4
MARGIN = 44
CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN

BODY = ParagraphStyle("receipt-body", fontName="Helvetica", fontSize=10, leading=15, textColor=INK)
SMALL = ParagraphStyle("receipt-small", parent=BODY, fontSize=9, leading=13, textColor=MUTED)
LABEL = ParagraphStyle("receipt-label", parent=SMALL, fontName="Helvetica-Bold", fontSize=8, textColor=PLUM)
TITLE = ParagraphStyle("receipt-title", parent=BODY, fontName="Times-Bold", fontSize=34, leading=38, textColor=PLUM)
RIGHT = ParagraphStyle("receipt-right", parent=BODY, alignment=TA_RIGHT)
RIGHT_LABEL = ParagraphStyle("receipt-right-label", parent=LABEL, alignment=TA_RIGHT)
CENTER = ParagraphStyle("receipt-center", parent=BODY, alignment=TA_CENTER)
CENTER_LABEL = ParagraphStyle("receipt-center-label", parent=LABEL, alignment=TA_CENTER)
TOTAL = ParagraphStyle("receipt-total", parent=RIGHT, fontName="Helvetica-Bold", fontSize=14, leading=18, textColor=PLUM)


def paragraph(value, style=BODY):
    return Paragraph(escape(" ".join(str(value).split())), style)


def flower(drawing, x, y, fill):
    for dx, dy in ((-4, 0), (4, 0), (0, 4), (0, -4)):
        drawing.add(Circle(x + dx, y + dy, 3, fillColor=None, strokeColor=fill, strokeWidth=.75))


def chrome(canvas, document):
    canvas.setFillColor(PLUM)
    canvas.rect(0, PAGE_HEIGHT - 96, PAGE_WIDTH, 96, fill=1, stroke=0)
    mark = Drawing(22, 22)
    flower(mark, 10, 11, ROSE)
    mark.drawOn(canvas, MARGIN, PAGE_HEIGHT - 57)
    canvas.setFillColor(colors.white)
    canvas.setFont("Times-Bold", 27)
    canvas.drawString(MARGIN + 26, PAGE_HEIGHT - 54, "velune.")
    canvas.setFont("Helvetica", 9)
    canvas.setFillColor(ROSE)
    canvas.drawRightString(PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 51, "ORDER RECEIPT")
    canvas.rect(MARGIN, PAGE_HEIGHT - 78, 29, 1.2, fill=1, stroke=0)
    canvas.setStrokeColor(LINE)
    canvas.line(MARGIN, 48, PAGE_WIDTH - MARGIN, 48)
    canvas.setFont("Helvetica", 8.5)
    canvas.setFillColor(MUTED)
    canvas.drawString(MARGIN, 32, "VELUNE   /   ORDER RECORD")
    canvas.drawRightString(PAGE_WIDTH - MARGIN, 32, f"Page {document.page}")


def product_photo(thumb):
    if thumb:
        return Image(BytesIO(thumb), width=38, height=44)
    placeholder = Drawing(38, 44)
    placeholder.add(Rect(0, 0, 38, 44, fillColor=PALE, strokeColor=None, rx=4, ry=4))
    flower(placeholder, 19, 22, MUTED)
    return placeholder


def order_receipt_pdf(receipt, delivery, destination, thumbnails=None):
    output = BytesIO()
    document = SimpleDocTemplate(
        output, pagesize=A4, leftMargin=MARGIN - 6, rightMargin=MARGIN - 6,
        topMargin=114, bottomMargin=62, title="Velune order receipt", author="Velune",
    )
    currency = receipt["currency"]
    thumbnails = thumbnails or {}

    def money(amount):
        whole, fraction = divmod(amount, 100)
        return f"{currency} {whole:,}.{fraction:02d}"

    ordered_at = datetime.fromisoformat(receipt["placed_at"])
    street = ", ".join(filter(None, (delivery.get("house"), delivery["address"], delivery.get("building"))))
    locality = ", ".join(filter(None, (delivery["city"], delivery["state"], delivery["postcode"], destination)))
    details = [[
        [paragraph("DELIVER TO", LABEL), Spacer(1, 3), paragraph(delivery["name"]),
         paragraph(street, SMALL), paragraph(locality, SMALL)],
        [paragraph("ORDER REFERENCE", LABEL), Spacer(1, 3), paragraph(receipt["id"], SMALL),
         paragraph(ordered_at.strftime("%d %b %Y") + " (UTC)", SMALL), paragraph("Pay on delivery", SMALL)],
    ]]
    metadata = Table(details, colWidths=[CONTENT_WIDTH * .54, CONTENT_WIDTH * .46])
    metadata.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), PALE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ("RIGHTPADDING", (0, 0), (-1, -1), 12),
        ("TOPPADDING", (0, 0), (-1, -1), 11),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 11),
    ]))
    lines = [[paragraph("ITEM", LABEL), "", paragraph("QTY", CENTER_LABEL),
              paragraph("UNIT PRICE", RIGHT_LABEL), paragraph("TOTAL", RIGHT_LABEL)]]
    for item in receipt["items"]:
        lines.append([
            product_photo(thumbnails.get(item.get("image"))),
            [paragraph(item["name"]), paragraph(item["option"], SMALL)],
            paragraph(item["quantity"], CENTER),
            paragraph(money(item["unit_price"]), RIGHT),
            paragraph(money(item["unit_price"] * item["quantity"]), RIGHT),
        ])
    items = Table(lines, colWidths=[56, CONTENT_WIDTH - 56 - 40 - 98 - 103, 40, 98, 103], repeatRows=1)
    items.setStyle(TableStyle([
        ("SPAN", (0, 0), (1, 0)),
        ("BACKGROUND", (0, 0), (-1, 0), PALE),
        ("LINEBELOW", (0, 0), (-1, -1), .5, LINE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))
    amounts = [
        [paragraph("Subtotal"), paragraph(money(receipt["subtotal"]), RIGHT)],
        [paragraph("Shipping"), paragraph(money(receipt["shipping"]), RIGHT)],
    ]
    if receipt["discount"]:
        promo = receipt.get("promo_code") or ""
        amounts.append([paragraph(f"Discount {promo}"), paragraph("-" + money(receipt["discount"]), RIGHT)])
    amounts.append([paragraph("AMOUNT DUE ON DELIVERY", LABEL), paragraph(money(receipt["total"]), TOTAL)])
    totals = Table(amounts, colWidths=[156, 115], hAlign="RIGHT")
    totals.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("BACKGROUND", (0, -1), (-1, -1), PALE),
        ("LINEABOVE", (0, -1), (-1, -1), .7, LINE),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))
    document.build([
        paragraph("Thank you for your order", TITLE), Spacer(1, 5),
        paragraph(delivery["email"], SMALL), Spacer(1, 16), metadata, Spacer(1, 19),
        items, KeepTogether([Spacer(1, 14), totals, Spacer(1, 12),
                             paragraph("Payment is due on delivery. This receipt records the order at placement.", SMALL)]),
    ], onFirstPage=chrome, onLaterPages=chrome)
    return output.getvalue()
