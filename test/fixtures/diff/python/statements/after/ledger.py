import logging

log = logging.getLogger(__name__)


def parse(line):
    fields = line.split(",")
    if len(fields) < 2:
        raise ValueError(line)
    name = fields[0].strip()
    amount = float(fields[1])
    return name, amount


def total(lines):
    result = 0.0
    for line in lines:
        name, amount = parse(line)
        result += amount
    return result


def report(lines):
    count = len(lines)
    log.info("read %d lines", count)
    return count
