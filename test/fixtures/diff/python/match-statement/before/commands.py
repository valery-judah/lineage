def handle(command):
    match command.split():
        case ["go", direction]:
            return move(direction)
        case ["take", item]:
            return pick_up(item)
        case _:
            return unknown(command)
