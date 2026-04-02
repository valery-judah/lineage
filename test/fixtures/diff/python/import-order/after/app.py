import argparse
import json
import os
import sys
from collections import Counter, defaultdict
from pathlib import Path

from .report import render
from .storage import load_records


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
    args.out.with_suffix(".json").write_text(json.dumps(counts))
    return 0


if __name__ == "__main__":
    sys.exit(main())
