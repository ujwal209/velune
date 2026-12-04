from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import AwareDatetime, BaseModel, Field, StringConstraints, field_validator, model_validator

from markets import market_price


class PromotionInput(BaseModel):
    code: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^[A-Z0-9][A-Z0-9_-]{2,29}$")]
    kind: Literal["percent", "fixed"]
    value: int = Field(strict=True, ge=1, le=10000000)
    min_subtotal: int = Field(default=0, strict=True, ge=0, le=10000000)
    max_uses: int | None = Field(default=None, strict=True, ge=1, le=10000000)
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    active: bool = True

    @field_validator("code", mode="before")
    @classmethod
    def normalize_code(cls, value):
        return value.strip().upper() if isinstance(value, str) else value

    @model_validator(mode="after")
    def validate_terms(self):
        if self.kind == "percent" and self.value > 100:
            raise ValueError("Percentage discount must be between 1 and 100.")
        if self.starts_at and self.ends_at and self.starts_at >= self.ends_at:
            raise ValueError("End date must be after the start date.")
        return self

    def values(self):
        return (self.code, self.kind, self.value, self.min_subtotal, self.max_uses,
                self.starts_at.timestamp() if self.starts_at else None,
                self.ends_at.timestamp() if self.ends_at else None, self.active)


def promotion_dict(row):
    result = dict(row)
    result["active"] = bool(result["active"])
    current = datetime.now(UTC).timestamp()
    result["status"] = (
        "Disabled" if not result["active"] else
        "Scheduled" if result["starts_at"] is not None and current < result["starts_at"] else
        "Expired" if result["ends_at"] is not None and current >= result["ends_at"] else
        "Used up" if result["max_uses"] is not None and result["used"] >= result["max_uses"] else "Active"
    )
    for field in ("starts_at", "ends_at"):
        if result[field] is not None:
            result[field] = datetime.fromtimestamp(result[field], UTC).isoformat()
    return result


def promotion_discount(connection, code, subtotal, market):
    promo = connection.execute("SELECT * FROM promotions WHERE code = ?", (code,)).fetchone()
    current = datetime.now(UTC).timestamp()
    if (not promo or not promo["active"]
            or (promo["starts_at"] is not None and current < promo["starts_at"])
            or (promo["ends_at"] is not None and current >= promo["ends_at"])
            or (promo["max_uses"] is not None and promo["used"] >= promo["max_uses"])):
        raise HTTPException(422, "This promo code is invalid or unavailable.")
    if subtotal < market_price(promo["min_subtotal"], market):
        raise HTTPException(422, "Your basket does not meet the minimum for this promo code.")
    amount = subtotal * promo["value"] // 100 if promo["kind"] == "percent" else market_price(promo["value"], market)
    return min(subtotal, amount)
