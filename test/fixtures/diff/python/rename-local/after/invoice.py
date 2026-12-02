from dataclasses import dataclass


@dataclass
class LineItem:
    name: str
    price: float
    quantity: int


def invoice_total(items, tax_rate, discount=0.0):
    subtotal = 0.0
    for item in items:
        subtotal += item.price * item.quantity
    if discount:
        subtotal -= subtotal * discount
    tax = subtotal * tax_rate
    return round(subtotal + tax, 2)


def most_expensive(lst):
    return max(lst, key=lambda item: item.price * item.quantity)
