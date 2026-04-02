def export(rows, path, compress):
    if compress:
        data = encode(rows)
        data = gzip.compress(data)
        write(path, data)
    else:
        write(path, encode(rows))


def read_config(path):
    try:
        with open(path) as file:
            text = file.read()
        return json.loads(text)
    except OSError:
        return {}
