def send(to, subject, body, *, cc=None):
    message = {"to": [to], "subject": subject, "body": body}
    if cc:
        message["cc"] = list(cc)
    return deliver(message)


def deliver(message):
    print("sending", message["subject"], "to", ", ".join(message["to"]))
    return True


def notify_signup(user):
    return send(user.email, "Welcome", f"Hi {user.name}, thanks for signing up.")


def notify_reset(user, link):
    return send(user.email, "Password reset", f"Reset your password: {link}", cc=["security@example.com"])
