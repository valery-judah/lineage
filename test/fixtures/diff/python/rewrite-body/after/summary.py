def summarize(rows):
    values = [row.value for row in rows if row.valid]
    if not values:
        return {"total": 0, "count": 0, "average": 0}
    total = sum(values)
    return {"total": total, "count": len(values), "average": total / len(values)}
