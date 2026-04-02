import time


class TTLCache:
    """Simple cache."""

    def __init__(self, ttl):
        self.ttl = ttl
        self._data = {}  # key -> value

    def get(self, key, default=None):
        # check expiry
        entry = self._data.get(key)
        if entry is None:
            return default
        value, expires = entry
        if time.monotonic() > expires:
            del self._data[key]
            return default
        return value

    def set(self, key, value):
        self._data[key] = (value, time.monotonic() + self.ttl)
