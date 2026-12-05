#!/bin/sh
# The shipped model's recipe (README.md, "The shipped model"): an Ettin-150M
# teacher on everything, the teacher labels the unlabelled pool, then the
# ELECTRA student on everything + pool, learning from the teacher's soft
# predictions as it goes, a quantization-aware fine-tune, export, and the
# TypeScript evaluation.
set -e
for name in g4a g4b g4c; do bun gen/validate.ts $name; done
NEW=""
for name in g2a g2b g3 g3b g4a g4b g4c; do
  file=data/clean/$name.final.jsonl
  NEW="$NEW $file $file $file"
done
REVISED=1 BATCH=32 EXTRA="$NEW" ./train-run.sh t3-ettin150m ettin-150m 3
(cd model && HIP_VISIBLE_DEVICES=0 UV_NO_SYNC=1 ../.venv/bin/python pseudo.py ../runs/t3-ettin150m ../data/transfer/train8.jsonl ../data/transfer/g2u.jsonl --out ../data/clean/t3.pseudo.jsonl --min-confidence 0.6)
P=data/clean/t3.pseudo.jsonl
TEACH="--teacher runs/t3-ettin150m --distill-weight 0.8"
REVISED=1 EXTRA="$NEW $P" ./train-run.sh s3-electra electra 4 $TEACH
REVISED=1 EXTRA="$NEW $P" ./train-run.sh s3q-electra electra 2 --init-from runs/s3-electra --qat --pretrained-lr 3e-5 --lr 3e-4 --embedding-lr 5e-5 $TEACH
(cd model && UV_NO_SYNC=1 ../.venv/bin/python export.py ../runs/s3q-electra)
SHOW=0 bun gen/evaluate.ts runs/s3q-electra both > logs/s3q-ts-eval.txt 2>&1
