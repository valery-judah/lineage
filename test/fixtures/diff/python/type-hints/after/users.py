from typing import Optional


def find_user(users: list[User], user_id: int) -> User | None:
    for user in users:
        if user.id == user_id:
            return user
    return None


def parse_age(text: str) -> int | None:
    return int(text) if text.isdigit() else None


class Repo:
    def __init__(self, path: Path, readonly: bool = False) -> None:
        self.path = path
        self.readonly = readonly
