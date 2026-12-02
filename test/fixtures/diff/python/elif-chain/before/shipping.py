def shipping_rate(country, weight):
    if country == "DE":
        rate = 4.5
    elif country == "FR":
        rate = 6.0
    else:
        rate = 12.0
    if weight > 10:
        rate *= 2
    return rate
