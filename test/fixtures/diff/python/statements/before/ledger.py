import logging

log = logging.getLogger(__name__)


def parse(line):
    fields = line.split(",")
    name = fields[0].strip()
    amount = float(fields[1])
    return name, amount


def total(lines):
    result = 0.0
    for line in lines:
        name, amount = parse(line)
        log.debug("parsed %s", name)
        result += amount
    return result


def report(lines):
    count = len(lines)
    print("lines:", count)
    return count
