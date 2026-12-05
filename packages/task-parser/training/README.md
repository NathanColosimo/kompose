# Training the task parser

The labels are defined in [SPEC.md](SPEC.md). Data, runs and logs live in
`data/`, `runs/` and `logs/` (not in git). TypeScript runs with `bun` from
this directory; Python runs with `uv run`.

On Linux with an AMD GPU, `uv run` would install PyTorch's CUDA build, so
make the venv by hand once and run with `UV_NO_SYNC=1` (the shell scripts
here set it):

```sh
uv venv --python 3.13 .venv
uv pip install --python .venv/bin/python \
  --index-url https://download.pytorch.org/whl/rocm7.14 \
  --extra-index-url https://pypi.org/simple --index-strategy unsafe-best-match \
  "torch==2.15.0+rocm7.14" "rocm[device-gfx1102]" numpy safetensors tokenizers transformers huggingface_hub
```

`gfx1102` is the RX 7600; use your card's target. Only one run fits in 8 GB
of VRAM at a time.

## Data (Codex)

1. `bun gen/seeds.ts`, then `bun gen/split.ts`: tag lists and personas,
   15% held out for the test sets (`personas.json` is the train split of
   `personas-all.json`). `bun gen/persona-tags.ts` then gives each training
   persona a tag list that fits it.
2. `[ENGLISH=1] bun gen/solwrite.ts <name> <calls> [concurrency] [seed] [v2|v3|v4|broad]`:
   gpt-6.2-sol writes inputs. `v2` is the mix of foci in
   `gen/common.ts` (FOCUS_V2) with a length per input and, usually, the
   persona's own tags; `v3` mixes in the briefs in
   `data/seeds/focus-v3.json`, written from an error analysis of the best
   model (`v4`: `focus-v4.json`, from the next one); `broad` is short
   everyday tasks with a few broad tags. `ENGLISH=1` keeps every input in
   English.
   (`bun gen/generate.ts` and plain `solwrite` are the first generation's
   Luna and gpt-6.1-sol writers.)
3. `bun gen/label.ts <name>`: gpt-6.2-sol labels every input twice, blind;
   where the two disagree on the fields, a third xhigh pass decides. It
   follows step 2 as batches appear. (`gen/finalize.ts` is the first
   generation's single-pass labeller.)
4. `bun gen/validate.ts <name>`: spec checks → `data/clean/<name>.final.jsonl`.
5. `bun gen/transfer.ts <raw name>`: unlabelled texts for distillation.
6. `bun gen/phrases.ts`: extra date phrases for the phrase-swap augmentation.

`bun gen/revise.ts` brought the first generation's labels up to the current
SPEC.md ("Keeping what matters"): it relabels the rows that left content
words unlabelled and writes `data/overrides-v2.jsonl`, which `model/train.py`
applies on load when `REVISED=1`. `data/overrides.jsonl` (earlier reviewed
relabels) is a frozen artifact: the scripts that produced it were removed.

`bun gen/audit.ts <teacher rows>` finds label noise: where a trained teacher
(`model/pseudo.py` over the training files with `--min-confidence 0`)
disagrees with a row's label, gpt-6.2-sol sees both, blind and in a random
order, and keeps one or writes its own. It writes `data/overrides-v3.jsonl`,
also applied when `REVISED=1`. The first audit (t2 over 246k rows) re-judged
35.5k rows: it kept the label for 15.7k, took the teacher's for 11.1k and
wrote its own for 5.4k.

## Test sets

All are built independently of the training data, from held-out personas
and tag lists.

- `testset/test2.jsonl`: 2376 inputs in the second generation's mix (FOCUS_V2,
  mostly short), labelled under the current SPEC.md. Inputs:
  `TESTSET=test2 bun gen/testset.ts compose`; then `./testset-build.sh`
  (two blind labelling passes, a judge, an independent date check, build).
  Rows whose dates disagree with the check go to `data/test2/disputes.jsonl`;
  ones reviewed in the resolvers' favour are listed in
  `data/test2/accepted.jsonl`.
- `testset/test1r.jsonl`: the first test set's inputs relabelled the same way
  (`TESTSET=test1r ./testset-build.sh` from `data/test1r/inputs.jsonl`).
- `testset/test.jsonl`: the first test set, labelled under the earlier
  SPEC.md. Models trained to the current spec score lower on it by design;
  it is kept for comparison with earlier models only.
- `testset/handwritten.json`, `testset/holidays.json`: written by hand.
  `holidays.json` checks misspelled holidays that date the task and ones
  inside a title that don't.

`bun gen/evaluate.ts <run dir> [set|both]` scores an exported model through
the TypeScript parser. For a run that isn't exported (any backbone),
`uv run python model/predict.py runs/<name>` writes its predictions and
`bun gen/score-spans.ts runs/<name>/predictions.jsonl` scores them the same
way.

## Bases

`model/fetch.py <name> <hugging face repo>` downloads a pretrained encoder
to `data/embeddings/<name>`; `train.py --backbone <name>` fine-tunes it
(`HFTaskParser` in `model/model.py`). Only ELECTRA (`--backbone electra`,
the default) has a runtime in `../src/model/`. Trained on the first
generation's data alone, 4 epochs, no distillation:

| Base | test1r all / usable | test2 all / usable |
| --- | --- | --- |
| ELECTRA-small (14 MB, ~14 ms) | 47.2 / 67.1 | 43.9 / 56.1 |
| Ettin-32M (34 MB, ~39 ms) | 47.2 / 67.9 | 45.8 / 57.7 |
| Ettin-150M (teacher only) | 50.1 / 69.8 | 48.8 / 60.9 |

Ettin-32M wasn't worth twice the size and latency; Ettin-150M is the teacher.

## The shipped model (s3q)

`./recipe.sh` (with `train-run.sh`) is the whole recipe:

1. Teacher: Ettin-150M on the first generation's data with every relabel
   (`REVISED=1`: overrides, overrides-v2 and the audit's overrides-v3) plus
   `g2a`, `g2b`, `g3`, `g3b`, `g4a`, `g4b` and `g4c` three times each,
   3 epochs.
2. The teacher labels the unlabelled pool (`data/transfer/train8.jsonl` and
   the `g2u` inputs) with `model/pseudo.py`, keeping rows whose every label
   has at least 0.6 probability.
3. Student: ELECTRA-small on the same data plus the teacher-labelled pool,
   4 epochs, then a 2-epoch quantization-aware fine-tune for the int8 kernel.
   Both learn from the teacher as they go (`--teacher`, `--distill-weight
   0.8`): each student token takes the teacher's softened label
   distribution from the teacher token holding its first letter or digit,
   since the two don't share a tokenizer, and the tag head learns the
   teacher's tag probabilities.
4. `model/export.py` → `runs/s3q-electra/task-parser.bin`, scored with
   `gen/evaluate.ts`.

| Model | test1r all / usable | test2 all / usable | handwritten | holidays |
| --- | --- | --- | --- | --- |
| v21q | 48.2 / 67.1 | 44.2 / 56.8 | 85.0 | 82.6 |
| s2q (previous) | 60.2 / 74.3 | 69.4 / 75.1 | 85.0 | 87.0 |
| **s3q (shipped)** | **64.8 / 77.3** | **72.9 / 77.8** | 82.5 | 87.0 |
| Ettin-150M teacher t3 (not shipped) | 67.9 / 79.9 | 74.1 / 78.8 | 80.0 | 87.0 |
| s4q: + g4d, g4e (not shipped) | 65.4 / 78.1 | 72.0 / 76.7 | 87.5 | 87.0 |
| Ettin-150M teacher t4 (not shipped) | 68.5 / 80.0 | 74.9 / 79.0 | 95.0 | 82.6 |

s3q's handwritten misses are all tags, mostly an implied "Work" it leaves
off ("team retro", "1:1 with priya"). Adding `g4d` and `g4e` (42k rows)
improved the teacher but not the student: s4q trades test2 for test1r and
handwritten, within run-to-run noise, so s3q stays.

The previous model's recipe (generations distilled from each other on the
first generation's data) is in this file's git history.

To ship:

1. Copy `runs/<name>/task-parser.bin` to `../task-parser.bin`.
2. Run `uv run python model/dump_logits.py runs/<name> data/clean/train-merged.final.jsonl`.
   It writes `testset/parity/logits.json`, the PyTorch logits that the
   TypeScript forward pass is checked against.
3. Raise the floors in `../src/accuracy.test.ts` to the new model's scores.
4. Run `bun test` from `..`. CI runs it on every PR.

`testset/parity/` holds what the parity tests compare against, so they run
on any checkout. When `features.py` or the tokenizer changes, rewrite the
tokenizer and feature files with
`uv run python model/dump_parity.py data/clean/pilot.jsonl data/clean/pilot2.final.jsonl`.
