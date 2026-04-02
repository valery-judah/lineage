def active_names(users):
    return [user.name.title() for user in users if user.active and not user.banned]


def totals_by_customer(orders):
    return {
        order.customer: sum(line.total for line in order.lines)
        for order in orders
        if order.lines
    }


def flatten(groups):
    return [item for group in groups if group for item in group]
