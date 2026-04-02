SETTINGS = {
    "database": {
        "host": "db.internal",
        "port": 5432,
        "pool": 10,
    },
    "cache": {
        "backend": "redis",
        "ttl": 600,
    },
    "features": ["search", "export", "import"],
}
