"""Label unlabelled inputs with a trained teacher (any backbone), so a student
with a different tokenizer can learn from it: the teacher's spans and tags
become ordinary training rows.

uv run python model/pseudo.py runs/<teacher> <in.jsonl>... --out data/clean/<name>.pseudo.jsonl [--min-confidence 0.9]

Inputs are rows with "text" and "tagList" (data/transfer/*.jsonl, or the
raw texts of gen/solwrite.ts batches via --raw data/raw/<name>). A row is
kept when every text token's chosen label has at least --min-confidence
probability and every tag is decided with at least that margin.
"""

import argparse
import json
from pathlib import Path

import torch

from features import Featurizer, decode_spans, viterbi
from model import load_run
from train import inputs


def rows_of(paths: list[str], raw: list[str]):
    for path in paths:
        for line in open(path):
            if line.strip():
                row = json.loads(line)
                yield row["text"], row["tagList"]
    for folder in raw:
        for file in sorted(Path(folder).glob("*.json")):
            batch = json.loads(file.read_text())
            for draft in batch["output"]:
                slot = batch["slots"][draft["slot"] - 1]
                text = draft["marked"].strip()
                if text and "[" not in text and "]" not in text:
                    yield text, slot["tags"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("teacher")
    parser.add_argument("inputs", nargs="*")
    parser.add_argument("--raw", nargs="*", default=[])
    parser.add_argument("--out", required=True)
    parser.add_argument("--min-confidence", type=float, default=0.9)
    args = parser.parse_args()

    run = Path(args.teacher)
    config = json.loads((run / "config.json").read_text())
    featurizer = Featurizer(config.get("backbone", "electra"))
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = load_run(run).to(device)
    todo = list(dict.fromkeys((text, tuple(tags)) for text, tags in rows_of(args.inputs, args.raw)))
    kept = dropped = 0
    with open(args.out, "w") as out:
        for start in range(0, len(todo), 128):
            chunk = todo[start : start + 128]
            encodeds = [featurizer.encode(text, list(tags)) for text, tags in chunk]
            batch = {k: v.to(device) for k, v in inputs(encodeds).items()}
            with torch.no_grad(), torch.autocast("cuda", dtype=torch.bfloat16, enabled=device.type == "cuda"):
                span_logits, tag_logits = model(batch)
            log_probs = span_logits.float().log_softmax(-1).cpu()
            tag_probs = torch.sigmoid(tag_logits.float()).cpu()
            for index, ((text, tags), encoded) in enumerate(zip(chunk, encodeds)):
                scores = log_probs[index, : len(encoded.ids)]
                labels = viterbi(encoded, scores.tolist())
                text_tokens = [i for i, (s, _) in enumerate(encoded.offsets) if s >= 0]
                confidence = min((scores[i, labels[i]].exp().item() for i in text_tokens), default=1.0)
                probs = tag_probs[index, : len(encoded.tag_positions)].tolist()
                margin = min((max(p, 1 - p) for p in probs), default=1.0)
                if min(confidence, margin) < args.min_confidence:
                    dropped += 1
                    continue
                spans = [s for s in decode_spans(encoded, labels, text) if s["label"] != "L"]
                chosen = [tag for tag, p in zip(tags, probs) if p >= 0.5]
                out.write(json.dumps({
                    "id": f"pseudo-{run.name}/{start // 128}/{index}",  # train.is_dev holds out whole chunks
                    "text": text,
                    "tagList": list(tags[: len(encoded.tag_positions)]),
                    "tags": chosen,
                    # Code-point offsets; train.py's loader expects UTF-16, as the TS side writes.
                    "spans": [{"label": s["label"], "start": s["start"], "end": s["end"], "text": s["text"]} for s in spans],
                    "codepoints": True,
                    "confidence": round(min(confidence, margin), 4),
                }, ensure_ascii=False) + "\n")
                kept += 1
    print(f"kept {kept}, dropped {dropped} below {args.min_confidence}")


if __name__ == "__main__":
    main()
