def active_names(users):
    return [user.name for user in users if user.active]


def totals_by_customer(orders):
    return {order.customer: order.total for order in orders}


def flatten(groups):
    return [item for group in groups for item in group]
