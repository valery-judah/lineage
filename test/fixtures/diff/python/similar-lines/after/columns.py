COLUMNS = [
    ("id", "ID", 6),
    ("name", "Name", 20),
    ("email", "Email", 30),
    ("phone", "Phone", 15),
    ("created_at", "Created at", 16),
    ("status", "Status", 10),
]


def header():
    names = [title for _, title, _ in COLUMNS]
    return " | ".join(names)
