import os
from html import escape
from decimal import Decimal
from urllib.parse import quote, urlsplit


def store_url():
    url = os.getenv("PUBLIC_STORE_URL", "https://velune.app").strip().rstrip("/")
    parsed = urlsplit(url)
    return url if parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password else "https://velune.app"


def image_url(image, *, local_preview=False):
    if image and image.startswith("/images/") and not image.startswith("//"):
        return image if local_preview else store_url() + image
    if image:
        parsed = urlsplit(image)
        if parsed.scheme == "https" and parsed.netloc == "res.cloudinary.com":
            return image
    return ("" if local_preview else store_url()) + "/images/hero.jpg"


def photo(image, alt, width=64, height=72, *, local_preview=False):
    return (
        f'<img src="{escape(image_url(image, local_preview=local_preview), quote=True)}" alt="{escape(alt, quote=True)}" '
        f'width="{width}" height="{height}" style="display:block;width:{width}px;height:{height}px;'
        'object-fit:cover;border-radius:8px;background:#f0e7f2;border:0">'
    )


def message(title, intro, *, content="", action=None, footer="", preview=""):
    button = ""
    if action:
        label, path = action
        button = (f'<p style="margin:24px 0 4px"><a href="{escape(store_url() + path, quote=True)}" '
                  'style="display:inline-block;padding:12px 20px;background:#44284c;color:#ffffff;font-weight:700;'
                  f'text-decoration:none;border-radius:6px">{escape(label)}</a></p>')
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light"></head>
<body bgcolor="#f4edf3" style="margin:0;background:#f4edf3;color:#2e2330;font-family:Arial,sans-serif;color-scheme:light">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">{escape(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:580px;background:#ffffff;border:1px solid #e5d8e4;border-radius:12px">
<tr><td bgcolor="#eee0ef" style="padding:20px 25px;background:#eee0ef;color:#38213f;font:bold 33px Georgia,serif">velune.</td></tr>
<tr><td bgcolor="#ffffff" style="padding:25px;background:#ffffff;color:#2e2330">
<h1 style="margin:0 0 12px;color:#38213f;font:bold 29px Georgia,serif">{escape(title)}</h1>
<p style="margin:0 0 17px;line-height:1.6;color:#493e4c">{escape(intro)}</p>{content}{button}
</td></tr><tr><td bgcolor="#f8f3f8" style="padding:15px 25px;background:#f8f3f8;color:#625566;font-size:12px">Velune · {footer or "Your store account"}</td></tr>
</table></td></tr></table></body></html>"""


def item_table(items):
    rows = []
    for item in items:
        title = escape(item["name"])
        detail = escape(f'{item["option"]} · Qty {item["quantity"]}')
        rows.append(
            f'<tr><td width="76" style="padding:8px 6px">{photo(item.get("image"), item["name"])}</td>'
            f'<td style="border-bottom:1px solid #eee6ef;padding:8px;color:#2e2330"><strong>{title}</strong><br>'
            f'<span style="color:#625566;font-size:13px">{detail}</span></td></tr>'
        )
    return '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">' + "".join(rows) + "</table>"


def code_email(code, purpose):
    title = "Your Velune verification code" if purpose == "signup" else "Your Velune password reset code"
    task = "confirm your email address" if purpose == "signup" else "reset your password"
    text = f"Use {code} to {task} for your Velune account. The code expires in 10 minutes. If you did not request it, you can ignore this email."
    body = photo(None, "The Velune collection", 105, 80) + (
        f'<p style="padding:14px 18px;background:#f3e9f3;color:#38213f;font:bold 30px monospace;letter-spacing:.15em">{escape(code)}</p>'
        '<p style="color:#625566">The code expires in 10 minutes. If you did not request it, you can ignore this email.</p>'
    )
    return title, text, message(title, f"Use this code to {task}.", content=body)


def order_email(receipt, *, staff=False, reason=None):
    identifier = receipt["id"]
    reference = identifier[:8].upper()
    if reason is not None:
        title = f"Order #{reference} cancelled"
        intro = f"Order #{reference} has been cancelled." if staff else f"Your order #{reference} has been cancelled."
        summary = f"Reason: {reason}"
    else:
        title = f"Order #{reference} placed" if staff else f"Thanks for your Velune order #{reference}"
        intro = f"Velune received order #{reference}." if staff else f"We received your order #{reference}. Payment is due on delivery."
        summary = f"Order total: {receipt['currency']} {Decimal(receipt['total']) / 100:,.2f}"
    path = ("/admin/orders/" if staff else "/orders/") + identifier
    items = receipt["items"]
    text = "\n".join([intro, summary, *[f'{item["name"]} x {item["quantity"]}' for item in items], store_url() + path])
    return title, text, message(title, intro, content=f'<p><strong>{escape(summary)}</strong></p>' + item_table(items),
                                action=("View order", path))


def promo_email(promo, title, intro, hero, token=None, *, local_preview=False):
    title = " ".join(title.split())
    detail = f'{promo["value"]}% off' if promo["kind"] == "percent" else f'INR {promo["value"]} off in India; local equivalent elsewhere'
    restrictions = []
    if promo["min_subtotal"]:
        restrictions.append(f'Minimum subtotal INR {promo["min_subtotal"]} or local equivalent')
    if promo.get("ends_at"):
        ends = promo["ends_at"].replace("T", " ").replace("+00:00", " UTC")
        restrictions.append(f'Ends {ends}')
    summary = f'{detail} with code {promo["code"]}'
    content = (photo(hero.get("image"), hero.get("name", "The Velune collection"), 225, 150, local_preview=local_preview) +
               f'<p style="padding:13px;background:#f4e8f2;color:#38213f"><strong>{escape(summary)}</strong></p>')
    if restrictions:
        content += f'<p style="color:#625566;font-size:13px">{escape(" · ".join(restrictions))}</p>'
    unsubscribe = store_url() + "/unsubscribe?token=" + quote(token, safe="") if token else None
    footer = f'<a style="color:#49324d" href="{escape(unsubscribe, quote=True)}">Unsubscribe from offers</a>' if unsubscribe else "Staff campaign copy"
    text = "\n".join([intro, summary, *restrictions, store_url() + "/search", *(["Unsubscribe: " + unsubscribe] if unsubscribe else [])])
    return title, text, message(title, intro, content=content, action=("Shop Velune", "/search"), footer=footer, preview=hero.get("preview_text", ""))
