"""Span and tag predictions of a trained run on the evaluation sets, for
gen/score-spans.ts (which resolves and scores them like gen/evaluate.ts).

uv run python model/predict.py runs/<name> [out.jsonl]
→ runs/<name>/predictions.jsonl: {text, tags, spans (UTF-16 offsets), tagLogits}
"""

import json
import sys
from pathlib import Path

import torch

from features import ROOT, Featurizer, decode_spans, read_jsonl, utf16_offsets, viterbi
from model import inputs, load_run


def cases():
    """(text, tag list) of every case in testset/: hand sets and test.jsonl."""
    for name in ("handwritten", "holidays"):
        hand = json.loads((ROOT / f"testset/{name}.json").read_text())
        for case in hand["cases"]:
            yield case["text"], case.get("tags", hand["defaultTags"])
    for name in ("test", "test1r", "test2"):
        for row in read_jsonl(ROOT / f"testset/{name}.jsonl"):
            yield row["text"], row["tagList"]

def main():
    run = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else run / "predictions.jsonl"
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = load_run(run).to(device)
    featurizer = Featurizer(model.config.backbone)
    todo = list(dict.fromkeys((text, tuple(tags)) for text, tags in cases()))
    rows = []
    for start in range(0, len(todo), 64):
        chunk = todo[start : start + 64]
        encodeds = [featurizer.encode(text, list(tags)) for text, tags in chunk]
        batch = {k: v.to(device) for k, v in inputs(encodeds).items()}
        with torch.no_grad():
            span_logits, tag_logits = model(batch)
        for (text, tags), encoded, scores, logits in zip(chunk, encodeds, span_logits.float().log_softmax(-1).cpu().tolist(), tag_logits.float().cpu().tolist()):
            labels = viterbi(encoded, scores[: len(encoded.ids)])
            offsets = utf16_offsets(text)
            spans = [
                {"label": s["label"], "start": offsets[s["start"]], "end": offsets[s["end"]], "text": s["text"]}
                for s in decode_spans(encoded, labels, text)
            ]
            rows.append({"text": text, "tags": tags[: len(encoded.tag_positions)], "spans": spans, "tagLogits": logits[: len(encoded.tag_positions)]})
    with open(out, "w") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"{len(rows)} predictions → {out}")


if __name__ == "__main__":
    main()
