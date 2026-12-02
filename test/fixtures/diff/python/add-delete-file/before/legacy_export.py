def export(rows, path):
    f = open(path, "w")
    for row in rows:
        f.write(",".join(str(value) for value in row) + "\n")
    f.close()
