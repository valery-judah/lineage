def label(product):
    return f"{product.name} ({product.sku}, {product.color})"


def price_tag(product, currency):
    return f"{product.price:,.2f} {currency.upper()}"


def log_line(event):
    return f"[{event.level.upper()}] {event.time:%H:%M:%S} {event.message!r}"
