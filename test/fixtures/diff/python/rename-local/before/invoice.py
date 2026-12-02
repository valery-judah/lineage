from dataclasses import dataclass


@dataclass
class LineItem:
    name: str
    price: float
    quantity: int


def invoice_total(lst, tax_rate, discount=0.0):
    t = 0.0
    for item in lst:
        t += item.price * item.quantity
    if discount:
        t -= t * discount
    tax = t * tax_rate
    return round(t + tax, 2)


def most_expensive(lst):
    return max(lst, key=lambda item: item.price * item.quantity)
