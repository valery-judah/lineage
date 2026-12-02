DEFAULTS = {
    "host": "localhost",
    "port": 8080,
    "log_level": "info",
    "features": ["search", "export"],
}


def get(name, fallback=None):
    value = DEFAULTS.get(name, fallback)
    if value is None:
        raise KeyError(f"unknown setting: {name}")
    return value
