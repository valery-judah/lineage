import json
import logging
from pathlib import Path

log = logging.getLogger(__name__)


def load_settings(path):
    try:
        text = Path(path).read_text(encoding="utf-8")
        data = json.loads(text)
    except (OSError, json.JSONDecodeError) as error:
        log.warning("could not read %s: %s", path, error)
        data = {}
    settings = {key.lower(): value for key, value in data.items()}
    settings.setdefault("theme", "light")
    settings.setdefault("font_size", 14)
    return settings
