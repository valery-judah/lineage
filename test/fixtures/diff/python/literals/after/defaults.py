DEFAULTS = {
    "timeout": 45,
    "ratio": 0.75,
    "level": "warning",
    "prefix": "app_",
    "hosts": ["alpha", "beta", "gamma"],
}


def describe(settings):
    return "timeout %d seconds, level %s" % (settings["timeout"], settings["level"])
