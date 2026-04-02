import re


def chunks(items, size):
    for start in range(0, len(items), size):
        yield items[start:start + size]


def slugify(title):
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower())
    return slug.strip("-")


def flatten(nested):
    return [item for group in nested for item in group]
