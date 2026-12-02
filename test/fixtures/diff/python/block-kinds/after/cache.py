"""A time-to-live cache."""

import time


class TTLCache:
    """A dictionary whose entries expire.

    Entries are removed when they are read after their time is up."""

    def __init__(self, ttl):
        self.ttl = ttl
        self._data = {}  # key -> (value, expiry time)

    def get(self, key, default=None):
        entry = self._data.get(key)
        if entry is None: return default
        value, expires = entry
        if time.monotonic() > expires:
            # The entry is too old,
            # so remove it.
            del self._data[key]
            return default
        return value
    def set(self, key, value):
        self._data[key] = (value, time.monotonic() + self.ttl)

    def clear(self):
        self._data.clear()
