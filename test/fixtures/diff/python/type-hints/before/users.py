from typing import Optional


def find_user(users, user_id):
    for user in users:
        if user.id == user_id:
            return user
    return None


def parse_age(text: str) -> Optional[int]:
    return int(text) if text.isdigit() else None


class Repo:
    def __init__(self, path, readonly=False):
        self.path = path
        self.readonly = readonly
