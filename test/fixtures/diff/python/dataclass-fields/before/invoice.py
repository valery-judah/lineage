from dataclasses import dataclass, field


@dataclass
class Invoice:
    number: str
    customer: str
    amount: float
    paid: bool = False
    tags: list = field(default_factory=list)
