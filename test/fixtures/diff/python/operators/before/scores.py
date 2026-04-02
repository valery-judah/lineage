def classify(score, limit, strict):
    if score > limit and not strict:
        return "high"
    if score == limit:
        return "equal"
    delta = limit - score
    ratio = delta / limit
    if strict or ratio < 0.1:
        return "close"
    return "low"
