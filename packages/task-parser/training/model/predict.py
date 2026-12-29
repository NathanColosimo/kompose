"""Span and tag predictions of a trained run on the evaluation sets, for
gen/score-spans.ts (which resolves and scores them like gen/evaluate.ts).

uv run python model/predict.py runs/<name> [out.jsonl]
→ runs/<name>/predictions.jsonl: {text, tags, spans (UTF-16 offsets), tagLogits}
"""

import json
import subprocess
import sys
from pathlib import Path

from features import ROOT, decode_spans, utf16_offsets, viterbi
from model import predict_batches


def main():
    run = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else run / "predictions.jsonl"
    cases = json.loads(subprocess.check_output(["bun", ROOT / "gen/evaluate.ts", "--cases"]))
    todo = list(dict.fromkeys((text, tuple(tags)) for text, tags in cases))
    rows = []
    for chunk, encodeds, log_probs, tag_logits in predict_batches(run, todo, 64):
        for (text, tags), encoded, scores, logits in zip(chunk, encodeds, log_probs.tolist(), tag_logits.cpu().tolist()):
            labels = viterbi(encoded, scores[: len(encoded.ids)])
            offsets = utf16_offsets(text)
            spans = [
                {"label": s["label"], "start": offsets[s["start"]], "end": offsets[s["end"]], "text": s["text"]}
                for s in decode_spans(encoded, labels, text, include_links=True)
            ]
            rows.append({"text": text, "tags": tags[: len(encoded.tag_positions)], "spans": spans, "tagLogits": logits[: len(encoded.tag_positions)]})
    with open(out, "w") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"{len(rows)} predictions → {out}")


if __name__ == "__main__":
    main()
