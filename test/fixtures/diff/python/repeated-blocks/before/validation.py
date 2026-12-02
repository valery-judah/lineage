def validate_user(user):
    if not user.name:
        raise ValueError("name is required")
    if len(user.name) > 50:
        raise ValueError("name is too long")
    return True


def validate_team(team):
    if not team.name:
        raise ValueError("name is required")
    if len(team.name) > 50:
        raise ValueError("name is too long")
    return True
