def tokenize(text):
    tokens = []
    for word in text.split():
        tokens.append(word.strip(".,!?").lower()
    return tokens


def count(tokens)
    counts = {}
    for token in tokens:
        counts[token] = counts.get(token, 0) + 1
    return counts


def top(counts, n=10):
    return sorted(counts.items(), key=lambda pair: pair[1], reverse=True)[:n]
