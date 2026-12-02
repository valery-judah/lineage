def chunks(items, size):
    for start in range(0, len(items), size):
        yield items[start:start + size]


def flatten(nested):
    return [item for group in nested for item in group]
