def place_order(order, inventory):
    if not order.items:
        raise ValueError("order has no items")
    for item in order.items:
        if item.quantity <= 0:
            raise ValueError(f"bad quantity for {item.sku}")
        if inventory.get(item.sku, 0) < item.quantity:
            raise ValueError(f"not enough stock for {item.sku}")
    for item in order.items:
        inventory[item.sku] -= item.quantity
    order.status = "placed"
    return order
