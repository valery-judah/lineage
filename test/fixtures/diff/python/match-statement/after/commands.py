def handle(command):
    match command.split():
        case ["go", direction] if direction in EXITS:
            return move(direction)
        case ["take", item]:
            return pick_up(item)
        case ["drop", item]:
            return put_down(item)
        case _:
            return unknown(command)
