import sys
from pathlib import Path
import os
from collections import defaultdict, Counter
import argparse

from .storage import load_records, save_records
from .report import render


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("--out", type=Path, default=Path(os.getcwd()) / "report.txt")
    args = parser.parse_args(argv)
    records = load_records(args.source)
    by_type = defaultdict(list)
    for record in records:
        by_type[record["type"]].append(record)
    counts = Counter({kind: len(items) for kind, items in by_type.items()})
    args.out.write_text(render(counts))
    return 0


if __name__ == "__main__":
    sys.exit(main())
