import functools


@functools.lru_cache(maxsize=128)
def load_rates(currency):
    return fetch_rates(currency)


@app.route("/rates")
def rates():
    return load_rates("EUR")


class Converter:
    @staticmethod
    def round(value):
        return round(value, 2)
