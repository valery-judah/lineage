def load(path):
    with open(path) as file:
        return file.read()


def append(path, text):
    with open(path, "a") as file:
        file.write(text)


def save(path, text):
    with open(path, "w") as file:
        file.write(text)
