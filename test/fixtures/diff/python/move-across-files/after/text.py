import re


def truncate(text, length, suffix="…"):
    if len(text) <= length:
        return text
    return text[: length - len(suffix)] + suffix


def slugify(title):
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower())
    return slug.strip("-")
