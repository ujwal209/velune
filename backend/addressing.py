import re
import unicodedata
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Query
from geonamescache import GeonamesCache

from markets import MARKETS, POSTAL_LOOKUP_COUNTRIES, POSTCODE_EXAMPLES, market_for

router = APIRouter(prefix="/api/addresses", tags=["addresses"])
HYPHENS = str.maketrans(dict.fromkeys("‐‑‒–—−", "-"))


def normalize_postcode(country, value):
    value = unicodedata.normalize("NFKC", value).upper().translate(HYPHENS)
    value = "".join(str(unicodedata.decimal(char)) if char.isdecimal() else char for char in value)
    compact = re.sub(r"\s+", "", value)
    if country in {"GB", "CA"} and len(compact) > 3:
        return f"{compact[:-3]} {compact[-3:]}"
    if country == "US" and re.fullmatch(r"[0-9]{9}", compact):
        return f"{compact[:5]}-{compact[5:]}"
    return compact if country != "AE" else value.strip()


def postcode_error(country, normalized):
    pattern = market_for(country)["postcode"]
    if not pattern or re.fullmatch(pattern, normalized):
        return None
    if country == "IN":
        return "Enter a 6-digit PIN code for India, such as 560001."
    return f"Enter a postal code for {MARKETS[country]['name']}, such as {POSTCODE_EXAMPLES[country]}."


def normalized_name(value):
    decomposed = unicodedata.normalize("NFKD", value.casefold())
    return "".join(char for char in decomposed if not unicodedata.combining(char)).strip()


@lru_cache(maxsize=1)
def subdivisions():
    return dict(
        line.split("\t", 1)
        for line in Path(__file__).with_name("address_regions.tsv").read_text(encoding="utf-8").splitlines()
    )


@lru_cache(maxsize=1)
def cities_by_country():
    cities = defaultdict(list)
    regions = subdivisions()
    for city in GeonamesCache().get_cities().values():
        country = city["countrycode"]
        if country not in MARKETS:
            continue
        region = regions.get(f"{country}.{city['admin1code']}", "")
        name = city["name"]
        aliases = tuple(normalized_name(alias) for alias in city.get("alternatenames", []) if alias != name)
        cities[country].append((name, region, normalized_name(name), aliases, city["population"]))
    for options in cities.values():
        options.sort(key=lambda item: (-item[4], item[0]))
    return cities


@router.get("/suggestions")
def suggest_address(
    country: Annotated[str, Query(min_length=2, max_length=2)],
    field: Literal["region", "city"],
    q: Annotated[str, Query(max_length=120)] = "",
    region: Annotated[str, Query(max_length=120)] = "",
):
    market_for(country)
    query = normalized_name(q)
    if field == "region":
        names = sorted(name for code, name in subdivisions().items() if code.startswith(country + "."))
        ranked = sorted(
            (name for name in names if query in normalized_name(name)),
            key=lambda name: (not normalized_name(name).startswith(query), name),
        )
        return [{"city": "", "region": name} for name in ranked[:10]]
    if len(query) < 2:
        return []

    region_name = normalized_name(region)
    region_names = {normalized_name(name) for code, name in subdivisions().items() if code.startswith(country + ".")}
    results = []
    seen = set()
    for city, area, normalized, aliases, population in cities_by_country()[country]:
        if region_name in region_names and normalized_name(area) != region_name:
            continue
        if normalized.startswith(query):
            rank = 0
        elif any(alias.startswith(query) for alias in aliases):
            rank = 1
        elif query in normalized:
            rank = 2
        else:
            continue
        key = (city, area)
        if key not in seen:
            results.append((rank, -population, city, area))
            seen.add(key)
    return [{"city": city, "region": area} for _, _, city, area in sorted(results)[:10]]


def postal_provider(country, code):
    if country == "IN":
        return f"https://api.postalpincode.in/pincode/{code}"
    if country == "GB":
        return f"https://api.postcodes.io/postcodes/{code.replace(' ', '')}"
    if country == "CA":
        code = code.split(" ", maxsplit=1)[0]
    if country == "US":
        code = code.split("-", maxsplit=1)[0]
    return f"https://api.zippopotam.us/{country.lower()}/{quote(code, safe='')}"


@lru_cache(maxsize=512)
def postal_places(country, code):
    response = httpx.get(postal_provider(country, code), timeout=httpx.Timeout(4, connect=2), follow_redirects=False)
    if response.status_code == 404:
        return []
    response.raise_for_status()
    data = response.json()
    if country == "IN":
        rows = data[0].get("PostOffice") or []
        places = [(row.get("District") or row.get("Name"), row.get("State")) for row in rows]
    elif country == "GB":
        result = data["result"]
        area = "London" if result.get("region") == "London" else result.get("bua")
        places = [(area, result.get("country"))]
    else:
        places = [(row.get("place name"), row.get("state")) for row in data.get("places", [])]
    # Postal datasets occasionally repeat a city for multiple delivery branches.
    return [
        {"city": city, "region": region or ""}
        for city, region in list(dict.fromkeys(places))[:10]
        if isinstance(city, str)
    ]


@router.get("/postal-code")
def lookup_postcode(
    country: Annotated[str, Query(min_length=2, max_length=2)],
    postcode: Annotated[str, Query(max_length=24)],
):
    market_for(country)
    code = normalize_postcode(country, postcode)
    issue = postcode_error(country, code)
    if issue:
        return {"postcode": code, "error": issue, "places": []}
    if country not in POSTAL_LOOKUP_COUNTRIES:
        return {"postcode": code, "places": []}
    try:
        return {"postcode": code, "places": postal_places(country, code)}
    except (httpx.HTTPError, KeyError, TypeError, ValueError, IndexError):
        return {"postcode": code, "places": [], "unavailable": True}
