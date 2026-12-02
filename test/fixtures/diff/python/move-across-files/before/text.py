def truncate(text, length, suffix="…"):
    if len(text) <= length:
        return text
    return text[: length - len(suffix)] + suffix
