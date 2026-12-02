def format_money(amount, currency="EUR"):
    return f"{amount:,.2f} {currency}"


def format_percent(value, decimals=1):
    return f"{value * 100:.{decimals}f}%"


def format_duration(seconds):
    minutes, seconds = divmod(int(seconds), 60)
    hours, minutes = divmod(minutes, 60)
    if hours:
        return f"{hours}h {minutes}m"
    return f"{minutes}m {seconds}s"
