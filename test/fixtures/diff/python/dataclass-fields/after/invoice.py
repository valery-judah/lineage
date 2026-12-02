from dataclasses import dataclass, field


@dataclass(frozen=True)
class Invoice:
    number: str
    customer_id: int
    amount: Decimal
    currency: str = "EUR"
    paid: bool = False
    tags: list[str] = field(default_factory=list)
