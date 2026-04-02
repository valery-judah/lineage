def price_with_tax(order, rate):
    taxed = order.subtotal * (1 + rate)
    return round(taxed - order.discount, 2)


def shipping_cost(order):
    cost = order.weight * 0.5 + 4
    if cost > 20:
        return 20
    return cost
