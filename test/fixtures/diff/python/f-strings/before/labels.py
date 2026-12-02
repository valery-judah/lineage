def label(product):
    return f"{product.name} ({product.sku})"


def price_tag(product, currency):
    return f"{product.price:.2f} {currency}"


def log_line(event):
    return f"[{event.level}] {event.time:%H:%M} {event.message}"
