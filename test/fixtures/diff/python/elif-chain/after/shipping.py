def shipping_rate(country, weight):
    if country == "DE":
        rate = 4.5
    elif country in ("FR", "BE"):
        rate = 6.0
    elif country == "NL":
        rate = 5.5
    else:
        rate = 12.0
    if weight > 20:
        rate *= 3
    elif weight > 10:
        rate *= 2
    return rate
