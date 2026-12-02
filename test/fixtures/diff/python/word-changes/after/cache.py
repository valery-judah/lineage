class TTLCache:
    """Simple TTL cache."""

    def __init__(self, ttl=60):
        self.ttl = ttl
        self._data = {}

    def get(self, key, fallback=None):
        # check expiry
        entry = self._data.get(key, None)
        self.reads += 1
        if entry is None:
            return default

        value, expires = entry
        if time.time() > expires:
            return default
        return value
