import time


class TTLCache:
    """A dictionary whose entries expire `ttl` seconds after they are set."""

    def __init__(self, ttl):
        self.ttl = ttl
        self._data = {}  # key -> (value, expiry time)

    def get(self, key, default=None):
        # Expired entries are removed when they are read.
        entry = self._data.get(key)
        if entry is None:
            return default
        value, expires = entry
        if time.monotonic() > expires:
            del self._data[key]
            return default
        return value

    def set(self, key, value):
        # monotonic() is not affected by changes to the system clock.
        self._data[key] = (value, time.monotonic() + self.ttl)
