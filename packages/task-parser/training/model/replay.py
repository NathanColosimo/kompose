"""Rebuild the frozen s6 replay split on stdout, from the original training archive."""
import random
import sys
from pathlib import Path

sources = (
    "train-merged", "train2-merged", "train3-merged", "train4", "train5", "train6", "train7",
    "solw1", "g2a", "g2b", "g3", "g3b", "g4a", "g4b", "g4c", "g4d", "g4e",
)
rng = random.Random(1601)
for source in sources:
    # The experiment sampled Unicode text-line positions. Keep the whole JSON
    # record for each position, including the training record containing U+2028.
    with (Path("data/clean") / f"{source}.final.jsonl").open(encoding="utf-8") as file:
        positions = []
        for record in file:
            if record.strip():
                positions.extend([record] * len(record.splitlines()))
    sys.stdout.writelines(rng.sample(positions, min(2600, len(positions))))
