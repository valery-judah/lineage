def price_with_tax(order, rate):
    return round(order.subtotal * (1 + rate) - order.discount, 2)


def shipping_cost(order):
    if order.weight * 0.5 + 4 > 20:
        return 20
    return order.weight * 0.5 + 4
