import functools


@functools.lru_cache(maxsize=256)
def load_rates(currency):
    return fetch_rates(currency)


@app.route("/rates", methods=["GET"])
@login_required
def rates():
    return load_rates("EUR")


class Converter:
    @classmethod
    def round(cls, value):
        return round(value, 2)
