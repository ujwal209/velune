import json
from collections import defaultdict
from datetime import date

from fastapi import HTTPException


def sales_report(connection, start, end, group, currency, stage, page):
    if end < start or (end - start).days > 3660 or not 1 <= page <= 10000:
        raise HTTPException(422, "Choose a valid date range of up to ten years.")
    periods = {}
    cursor = start.replace(day=1) if group == "month" else start.replace(month=1, day=1)
    while cursor <= end:
        key = cursor.isoformat()[:7 if group == "month" else 4]
        periods[key] = {"period": key, "orders": 0, "sales": 0, "units": 0, "discount": 0, "shipping": 0, "cancelled": 0}
        if group == "month" and cursor.month < 12:
            cursor = cursor.replace(month=cursor.month + 1)
        elif cursor.year < 9999:
            cursor = date(cursor.year + 1, 1, 1)
        else:
            break
    products = defaultdict(lambda: {"units": 0, "sales": 0})
    rows = connection.execute(
        """SELECT receipt FROM orders
           WHERE substr(json_extract(receipt, '$.placed_at'), 1, 10) BETWEEN ? AND ?
           AND coalesce(json_extract(receipt, '$.currency'), 'INR') = ?
           AND (? IS NULL OR coalesce(json_extract(receipt, '$.fulfillment'), 'unfulfilled') = ?)""",
        (start.isoformat(), end.isoformat(), currency, stage, stage),
    )
    for row in rows:
        receipt = json.loads(row["receipt"])
        period = periods.get(receipt["placed_at"][:7 if group == "month" else 4])
        if period is None:
            continue
        if receipt.get("fulfillment") == "cancelled":
            period["cancelled"] += 1
            continue
        multiplier = 1 if receipt.get("pricing_version") == 2 else 100
        period["orders"] += 1
        period["sales"] += receipt["total"] * multiplier
        period["discount"] += receipt.get("discount", 0) * multiplier
        period["shipping"] += receipt.get("shipping", 0) * multiplier
        for item in receipt["items"]:
            product = products[item["slug"]]
            product["name"] = item["name"]
            product["units"] += item["quantity"]
            product["sales"] += item["unit_price"] * item["quantity"] * multiplier
            period["units"] += item["quantity"]
    trend = list(periods.values())
    totals = {key: sum(row[key] for row in trend) for key in ("orders", "sales", "units", "discount", "shipping", "cancelled")}
    breakdown = sorted(({"slug": slug, **item} for slug, item in products.items()), key=lambda item: (-item["sales"], item["slug"]))
    return {"trend": trend, "periods": list(reversed(trend))[(page - 1) * 12:page * 12],
            "has_more": page * 12 < len(trend), "top_products": breakdown[:10], "totals": totals}
