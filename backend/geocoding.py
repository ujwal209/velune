import os
from math import cos, hypot, radians
from threading import BoundedSemaphore
from time import monotonic

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from addressing import normalize_postcode, postcode_error
from auth import mongo, rate_limit, signed_in
from markets import MARKETS, market_for

router = APIRouter(prefix="/api/addresses", tags=["addresses"])
concurrent_requests = BoundedSemaphore(4)
_geoapify_disabled_until = 0.0
LOOKUP_HEADERS = {"User-Agent": "VeluneStore/1.0 (+https://velune.app)", "Accept": "application/json"}


def fetch_json(url, params):
    if not concurrent_requests.acquire(blocking=False):
        raise HTTPException(503, "Address lookup is busy. Try again or enter the address manually.")
    try:
        response = httpx.get(url, params=params, headers=LOOKUP_HEADERS, timeout=httpx.Timeout(3, connect=1.5))
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError("Unexpected geocoder response")
        return data
    except httpx.HTTPStatusError as error:
        raise HTTPException(503, "Address lookup is unavailable. You can enter the address manually.") from error
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Address lookup is unavailable. You can enter the address manually.") from None
    finally:
        concurrent_requests.release()


def lookup(path, params):
    url = (os.getenv("PHOTON_BASE_URL") or "https://photon.komoot.io").rstrip("/")
    return fetch_json(url + path, {**params, "lang": "en"}).get("features", [])


def geoapify(path, params, key):
    global _geoapify_disabled_until
    if monotonic() < _geoapify_disabled_until:
        return []
    try:
        return fetch_json("https://api.geoapify.com/v1/geocode/" + path, {
            **params, "apiKey": key, "format": "json", "lang": "en",
        }).get("results", [])
    except HTTPException as error:
        upstream = error.__cause__
        if isinstance(upstream, httpx.HTTPStatusError) and upstream.response.status_code in (401, 403):
            _geoapify_disabled_until = monotonic() + 300
        return []


def distance_to_feature(feature, latitude, longitude):
    coordinates = feature.get("geometry", {}).get("coordinates", [])
    if len(coordinates) < 2 or not all(isinstance(value, (int, float)) for value in coordinates[:2]):
        return None
    lon, lat = coordinates[:2]
    return 111_195 * hypot(lat - latitude, (lon - longitude) * cos(radians(latitude)))


def address_result(place, provider):
    country = (place.get("country_code") or place.get("countrycode") or "").upper()
    if country not in MARKETS:
        return None
    kind = place.get("result_type") or place.get("type")
    street = (place.get("street") or (place.get("name") if kind == "street" else "") or "").strip()
    house = (place.get("housenumber") or "").strip()
    # Street lines containing a full address or POI are not reliable building numbers.
    if street.count(",") > 1 or kind == "amenity":
        house = ""
    city = next((place[field] for field in ("city", "town", "village", "municipality", "county", "district") if place.get(field)), "")
    state = place.get("state") or ""
    postcode = normalize_postcode(country, place.get("postcode") or "")
    if postcode_error(country, postcode):
        postcode = ""
    locality = place.get("suburb") or place.get("district") or place.get("locality")
    label = ", ".join(dict.fromkeys(part for part in (
        " ".join(filter(None, (house, street))), locality, city, state, postcode,
    ) if part))
    return {
        "country": country, "address": street, "house": house, "city": city, "state": state, "postcode": postcode,
        "label": label or MARKETS[country]["name"], "provider": provider,
    }


class StreetQuery(BaseModel):
    country: str = Field(pattern=r"^[A-Z]{2}$")
    q: str = Field(min_length=3, max_length=160)
    city: str = Field(default="", max_length=120)
    state: str = Field(default="", max_length=120)
    postcode: str = Field(default="", max_length=24)


@router.post("/street")
def street_suggestions(body: StreetQuery, response: Response, authenticated=Depends(signed_in), db=Depends(mongo)):
    response.headers["Cache-Control"] = "private, no-store"
    market = market_for(body.country)
    rate_limit(db, "street", authenticated[0]["_id"], 45, 60)
    postcode = normalize_postcode(body.country, body.postcode)
    if postcode_error(body.country, postcode):
        postcode = ""
    parts = (body.q.strip(), body.city.strip(), body.state.strip(), postcode)
    key = os.getenv("GEOAPIFY_API_KEY", "").strip()
    def street_matches(candidates, provider):
        results = {}
        for candidate in candidates:
            place = address_result(candidate, provider)
            if place and place["country"] == body.country and place["address"]:
                results.setdefault((place["address"], place["house"], place["city"], place["postcode"]), place)
        return list(results.values())[:6]

    country = body.country.lower()
    if key:
        query = ", ".join(filter(None, parts))
        try:
            results = street_matches(geoapify("autocomplete", {"text": query, "filter": f"countrycode:{country}", "limit": 8}, key), "geoapify")
            if results:
                return results
        except HTTPException:
            pass
    queries = dict.fromkeys(", ".join(filter(None, values)) for values in (
        (parts[0], parts[1], market["name"]), (parts[0], market["name"]),
    ))
    for query in queries:
        features = lookup("/api/", {"q": query, "limit": 10, "countrycode": country})
        results = street_matches((feature.get("properties", {}) for feature in features), "photon")
        if results:
            return results
    return []


class Coordinates(BaseModel):
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False)
    accuracy: float | None = Field(default=None, ge=0, allow_inf_nan=False)


@router.post("/reverse")
def reverse_location(body: Coordinates, response: Response, authenticated=Depends(signed_in), db=Depends(mongo)):
    response.headers["Cache-Control"] = "private, no-store"
    rate_limit(db, "reverse-address", authenticated[0]["_id"], 8, 60)
    # Match coordinate precision to the device fix. Coarse fixes should suggest locality only.
    coarse = body.accuracy is not None and body.accuracy > 120
    decimals = 3 if coarse else 5
    params = {"lat": round(body.latitude, decimals), "lon": round(body.longitude, decimals), "limit": 5}
    key = os.getenv("GEOAPIFY_API_KEY", "").strip()
    rows = []
    provider = "geoapify"
    if key:
        try:
            rows = geoapify("reverse", params, key)
        except HTTPException:
            pass
    if not any(address_result(row, provider) for row in rows):
        provider = "photon"
        rows = [{**feature.get("properties", {}), "distance": distance_to_feature(feature, body.latitude, body.longitude)}
                for feature in lookup("/reverse/", params)]
    ranked = []
    for row in rows:
        item = address_result(row, provider)
        if not item:
            continue
        distance = row.get("distance")
        distance = distance if isinstance(distance, (float, int)) else 0
        if coarse or distance > 120:
            item["address"] = item["house"] = ""
            item["label"] = ", ".join(filter(None, (item["city"], item["state"], item["postcode"]))) or MARKETS[item["country"]]["name"]
        priority = (not item["address"], item["address"].count(",") > 1,
                    not (item["postcode"] and item["city"]), distance)
        ranked.append((priority, item))
    by_label = {}
    for _, place in sorted(ranked, key=lambda pair: pair[0]):
        by_label.setdefault(place["label"], place)
    places = list(by_label.values())
    if not places:
        raise HTTPException(404, "We couldn’t find a delivery address near this location. Enter it manually.")
    return {**places[0], "alternatives": places[1:4], "approximate": coarse or not places[0]["address"]}
