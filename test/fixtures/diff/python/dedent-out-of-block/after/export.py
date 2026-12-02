def export(rows, path, compress):
    data = encode(rows)
    if compress:
        data = gzip.compress(data)
    write(path, data)


def read_config(path):
    with open(path) as file:
        text = file.read()
    return json.loads(text)
