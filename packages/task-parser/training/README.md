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

Restore the training archive first. It includes the JSONL files listed in
`train-run.sh` and `recipe.sh`, the final `g4a`/`g4b`/`g4c` batches,
`data/transfer/{train8,g2u}.jsonl`, and the phrase pool
`data/phrases.json`. `bun gen/phrases.ts` rebuilds the pool for the phrase-swap
augmentation when needed.

`data/overrides.jsonl`, `data/overrides-v2.jsonl` and `data/overrides-v3.jsonl`
are frozen artifacts. The loader applies them in that order. The original
generators, relabelling and audit scripts, and the persona tag job are in
Git history.

Restore the pretrained bases from the archive, or download them.

```sh
.venv/bin/python model/fetch.py electra-small google/electra-small-discriminator
.venv/bin/python model/fetch.py ettin-150m jhu-clsp/ettin-encoder-150m
./recipe.sh
```

The recipe revalidates the `g4` batches and trains the Ettin-150M teacher for
three epochs. The teacher labels the transfer pool with a minimum confidence
of 0.6. ELECTRA-small trains for four epochs on the labelled data plus that
pool, then fine-tunes for two epochs with int8 rounding. Both student stages
distil the same teacher's token distributions and tag probabilities with
weight 0.8. The recipe exports `runs/s3q-electra/task-parser.bin` and writes
the TypeScript evaluation to `logs/s3q-ts-eval.txt`.

For one run, use `./train-run.sh <name> <backbone> <epochs> [train.py args...]`.
`BATCH` defaults to 64. List additional labelled JSONL files in `EXTRA`,
repeating paths to upweight them. `run-snapshot.sh` freezes the Python code for
the run. `model/train.py --backbone <name>` also accepts a compatible Hugging
Face encoder fetched into `data/embeddings/<name>`. ELECTRA is the base that
exports to the TypeScript runtime.

## Generate new training data

1. For fresh seed pools, run `bun gen/seeds.ts` and then `bun gen/split.ts`.
   Keep the split for future runs so the training and evaluation pools stay
   disjoint. Existing pools can be reused directly.
2. Use `bun gen/solwrite.ts <name> <calls> [concurrency] [seed]`. This uses
   the v4 mix only, in English. Provide the weighted error-analysis briefs
   at `data/seeds/focus-v4.json` as an array of `{focus, weight}` objects.
   Briefs supply 70% of batches and general categories supply the rest.
   The writer uses archived `data/seeds/persona-tags.json` if available.
3. After writing finishes, run `bun gen/label.ts <name> [concurrency]`.
   Two blind Codex passes label each input. A third judges disagreements.
   Rerun the writer or labeller with the same arguments to resume missing
   batches.
4. Run `bun gen/validate.ts <name>`. It writes
   `data/clean/<name>.final.jsonl` and a separate rejection file.

## Rebuild evaluation sets

Use `bun gen/testset.ts compose` to compose new English `test2` inputs from
the held-out seeds, or restore `data/test2/inputs.jsonl` to rebuild from the
existing inputs. Run `./testset-build.sh` for two blind label passes,
adjudication, an independent date check and the final build. The build
writes `testset/test2.jsonl`. Review date disagreements in
`data/test2/disputes.jsonl` and record accepted resolver results in
`data/test2/accepted.jsonl`.

To rebuild from the archived first test inputs, restore
`data/test1r/inputs.jsonl` and run `TESTSET=test1r ./testset-build.sh`.
`test.jsonl` preserves the original test set. `dates.jsonl` is the frozen
resolver benchmark. `handwritten.json` and `holidays.json` are hand-authored.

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
