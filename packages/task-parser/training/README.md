# Training the task parser

Run the commands here from `packages/task-parser/training`. [SPEC.md](SPEC.md)
defines the labels. Keep the training archive under `data/`; checkpoints and
logs go to `runs/` and `logs/`.

## Setup

Create `.venv` with Python 3.12 or newer, using a PyTorch build for your
machine. For CPU or NVIDIA, start with the lockfile and add the dependencies
for Hugging Face encoders and downloads.

```sh
uv sync --locked
uv pip install transformers huggingface_hub
```

On an RX 7600 (gfx1102), install the ROCm build instead.

```sh
uv venv --python 3.13 .venv
uv pip install --python .venv/bin/python \
  --index-url https://download.pytorch.org/whl/rocm7.14 \
  --extra-index-url https://pypi.org/simple --index-strategy unsafe-best-match \
  "torch==2.15.0+rocm7.14" "rocm[device-gfx1102]" numpy safetensors tokenizers transformers huggingface_hub
```

Only one run fits in 8 GB of VRAM at a time. The generation scripts also
need an authenticated Codex CLI available as `codex`.

## Retrain the shipped model

Restore the labelled files listed in `train-run.sh` and `recipe.sh` under
`data/clean/`, the transfer inputs in `data/transfer/{train8,g2u}.jsonl`, and
the archived phrase pool in `data/phrases.json`. To generate a fresh pool
with the current resolver, run `bun gen/phrases.ts`.

`data/overrides.jsonl`, `data/overrides-v2.jsonl` and `data/overrides-v3.jsonl`
are frozen artifacts. The loader applies them in that order.

Restore the pretrained bases from the archive, or download them.

```sh
.venv/bin/python model/fetch.py electra-small google/electra-small-discriminator
.venv/bin/python model/fetch.py ettin-150m jhu-clsp/ettin-encoder-150m
./recipe.sh
```

The recipe trains two Ettin-150M teachers for three epochs each: t3 on the
`g2`–`g4c` batches, and t4 with `g4d` and `g4e` added. Each teacher labels the
transfer pool with a minimum confidence of 0.6. Each student (s3 from t3, s5
from the average of t3's and t4's logits) is an ELECTRA-small that trains for
four epochs on the labelled data plus that pool, then fine-tunes for two
epochs with int8 rounding. Then s5q gets one short epoch on a balanced
sample of every labelled batch (`model/replay.py`), with extra holiday
augmentation, and its weights are averaged with s3q's (`model/average.py`).
The recipe exports `runs/s6q-electra/task-parser.bin` and writes the
TypeScript evaluation to `logs/s6q-ts-eval.txt`.

Retraining isn't bit-exact: fresh replays have scored one or two cases
below the shipped model. With the archived students, `./recipe.sh
--from-students` runs only the replay and averaging. The shipped file is
the average of the archived `runs/s3q-electra` and `runs/r3-s5-replay`.

For one run, use `./train-run.sh <name> <backbone> <epochs> [train.py args...]`.
`BATCH` defaults to 64. List additional labelled JSONL files in `EXTRA`,
repeating paths to upweight them. `run-snapshot.sh` freezes the Python code for
the run. `model/train.py --backbone <name>` also accepts a compatible Hugging
Face encoder fetched into `data/embeddings/<name>`. ELECTRA is the base that
exports to the TypeScript runtime.

## Generate new training data

1. Restore the archived `data/seeds/{split,personas}.json`. The writer uses
   the training split so the evaluation seeds stay held out.
2. Write English inputs with
   `bun gen/solwrite.ts <name> <calls> [concurrency] [seed]`. Provide
   `data/seeds/focus-v4.json` as an array of `{focus, weight}` briefs.
   Briefs supply 70% of batches and general categories supply the rest.
   The writer uses archived `data/seeds/persona-tags.json` if available.
3. After writing finishes, run `bun gen/label.ts <name> [concurrency]`.
   Two blind Codex passes label each input. A third judges disagreements.
   Rerun the writer or labeller with the same arguments to resume missing
   batches.
4. Run `bun gen/validate.ts <name>`. It writes
   `data/clean/<name>.final.jsonl` and a separate rejection file.

## Rebuild evaluation sets

The committed `testset/test1r.jsonl` and `testset/test2.jsonl` are the
reference fixtures. To rebuild an approximate set offline, restore its
`data/<set>/gold.jsonl`, `fields.jsonl` and, if present, `accepted.jsonl`.
Run the commands in a temporary checkout to preserve the reference fixtures.

```sh
bun gen/testset.ts test1r
bun gen/testset.ts test2
```

The builder resolves each gold label with the current date rules and writes
`testset/<set>.jsonl`. It excludes unresolved disagreements with the archived
independent check and records them in `data/<set>/disputes.jsonl`. Changes
to the resolver can change both the included rows and their expected fields.

## Before changing how text is read

The parser runs on every keystroke on ordinary laptops. About 20 ms a parse
goes unnoticed, so memory matters more than speed. Don't keep the weights in
memory twice to save time.

It reads only English on purpose. Other languages were taken out to keep the
code small.

A change made for one kind of sentence tends to break another, and test
sentences written for that change don't show it. Read these with `main` and
with the branch, and look at every one whose date moved or that lost a word:

- dates and years after the numbers: "from 5 to 7 jan", "dec 28 to 3 jan 27"
- "every other …", "by next week", "starting next week"
- hours: "ten to eight until nine", stays over night ("3pm-11am fri-sun"), a
  time zone that moves the day ("10pm PST jan 11-15")
- words after a complete date: "friday after the meeting", "a week before the
  wedding"
- a title ending in a name, a code, "asap" or a typo, and a link without https

Compare the event's fields as well as the task's. A title may keep too much,
but must never lose its middle.

## Evaluate and ship

```sh
bun gen/evaluate.ts runs/s3q-electra both
.venv/bin/python model/predict.py runs/<name>
bun gen/score-spans.ts runs/<name>/predictions.jsonl both
```

Use `evaluate.ts` on exported weights and `predict.py` plus `score-spans.ts`
on Python checkpoints. Both score the same evaluation sets through the
TypeScript field resolver. Use a set name such as `handwritten` to score a
single set.

To ship new ELECTRA weights, copy the exported binary to `../task-parser.bin`
and refresh the logits fixture.

```sh
.venv/bin/python model/dump_logits.py runs/<name> data/clean/train-merged.final.jsonl
```

Refresh tokenizer and feature fixtures when those inputs change.

```sh
.venv/bin/python model/dump_parity.py data/clean/pilot.jsonl data/clean/pilot2.final.jsonl
```

Set the accuracy floors in `../src/accuracy.test.ts` from the new scores and
run `bun test src` from the package directory.
