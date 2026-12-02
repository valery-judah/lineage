def tokenize(text):
    tokens = []
    for word in text.split():
        tokens.append(word.strip(".,!?").lower())
    return tokens


def count(tokens):
    counts = {}
    for token in tokens:
        counts[token] = counts.get(token, 0) + 1
    return counts
