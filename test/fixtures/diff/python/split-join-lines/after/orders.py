def create_order(customer, items, shipping, notes):
    order = Order(
        customer=customer,
        items=items,
        shipping=shipping or "standard",
        notes=notes,
    )
    total = sum(item.price for item in items)
    return order, total
