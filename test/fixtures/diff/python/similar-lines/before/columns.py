COLUMNS = [
    ("id", "ID", 6),
    ("name", "Name", 20),
    ("email", "Email", 30),
    ("created", "Created", 12),
    ("status", "Status", 10),
]


def header():
    names = [title for _, title, _ in COLUMNS]
    return " | ".join(names)
