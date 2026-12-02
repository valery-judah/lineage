DEFAULTS = {
    "timeout": 30,
    "ratio": 0.5,
    "level": "error",
    "prefix": "app-",
    "hosts": ["alpha", "beta"],
}


def describe(settings):
    return "timeout %ds, level %s" % (settings["timeout"], settings["level"])
