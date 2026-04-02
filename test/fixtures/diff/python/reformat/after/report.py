from dataclasses import dataclass


@dataclass
class Sale:
    region: str
    amount: float
    units: int


def summarize(
    sales,
    min_amount=0.0,
    include_empty=False,
    currency="USD",
    precision=2,
):
    totals = {}
    for sale in sales:
        if sale.amount < min_amount:
            continue
        totals.setdefault(sale.region, {"amount": 0.0, "units": 0})
        totals[sale.region]["amount"] += sale.amount
        totals[sale.region]["units"] += sale.units
    if not include_empty:
        totals = {region: t for region, t in totals.items() if t["units"] > 0}
    return {
        region: {
            "amount": round(t["amount"], precision),
            "units": t["units"],
            "currency": currency,
        }
        for region, t in totals.items()
    }


def format_line(region, total):
    return "%s: %s %s (%d units)" % (
        region,
        total["amount"],
        total["currency"],
        total["units"],
    )
