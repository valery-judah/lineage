import json
from pathlib import Path


def load_settings(path):
    text = Path(path).read_text(encoding="utf-8")
    data = json.loads(text)
    settings = {key.lower(): value for key, value in data.items()}
    settings.setdefault("theme", "light")
    settings.setdefault("font_size", 14)
    return settings
