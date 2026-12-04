from fastapi import HTTPException

# Fixed market price factors, expressed as minor units per 100 INR.
# This price book is independent of payment-provider exchange rates.
MARKETS = {
    "IN": dict(name="India", currency="INR", rate=10000, shipping=9900, free_from=249900, postcode=r"^[1-9][0-9]{5}$"),
    "US": dict(name="United States", currency="USD", rate=115, shipping=795, free_from=7500, postcode=r"^\d{5}(?:-\d{4})?$"),
    "GB": dict(name="United Kingdom", currency="GBP", rate=90, shipping=650, free_from=6500, postcode=r"^(?:GIR 0AA|[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2})$"),
    "CA": dict(name="Canada", currency="CAD", rate=155, shipping=1095, free_from=10000, postcode=r"^[A-Z]\d[A-Z] \d[A-Z]\d$"),
    "AU": dict(name="Australia", currency="AUD", rate=170, shipping=1295, free_from=12000, postcode=r"^\d{4}$"),
    "DE": dict(name="Germany", currency="EUR", rate=105, shipping=795, free_from=7500, postcode=r"^\d{5}$"),
    "FR": dict(name="France", currency="EUR", rate=105, shipping=795, free_from=7500, postcode=r"^\d{5}$"),
    "AE": dict(name="United Arab Emirates", currency="AED", rate=425, shipping=2900, free_from=25000, postcode=None),
    "SG": dict(name="Singapore", currency="SGD", rate=155, shipping=690, free_from=6500, postcode=r"^\d{6}$"),
}


def market_for(country):
    market = MARKETS.get(country)
    if market is None:
        raise HTTPException(status_code=422, detail="Choose a supported country.")
    return market


def market_price(rupees, market):
    return (rupees * market["rate"] + 50) // 100


POSTCODE_EXAMPLES = {
    "IN": "560001", "US": "02108", "GB": "SW1A 1AA", "CA": "M5V 3L9",
    "AU": "0200", "DE": "10115", "FR": "75001", "SG": "238801",
}
REQUIRED_REGIONS = {"IN", "US", "CA", "AU"}
POSTAL_LOOKUP_COUNTRIES = {"IN", "US", "GB", "CA", "AU", "DE", "FR"}


def market_list():
    return [{
        "code": code, **market, "postcode_example": POSTCODE_EXAMPLES.get(code),
        "region_required": code in REQUIRED_REGIONS, "postal_lookup": code in POSTAL_LOOKUP_COUNTRIES,
    } for code, market in MARKETS.items()]
