#!/bin/sh
# Train the Ettin teacher and quantized ELECTRA student, then export and score.
set -e
export HIP_VISIBLE_DEVICES=0 UV_NO_SYNC=1
mkdir -p logs
for name in g4a g4b g4c; do bun gen/validate.ts "$name"; done
NEW=""
for name in g2a g2b g3 g3b g4a g4b g4c; do
  file=data/clean/$name.final.jsonl
  NEW="$NEW $file $file $file"
done
BATCH=32 EXTRA="$NEW" ./train-run.sh t3-ettin150m ettin-150m 3
P=data/clean/t3.pseudo.jsonl
.venv/bin/python model/pseudo.py runs/t3-ettin150m data/transfer/train8.jsonl data/transfer/g2u.jsonl --out "$P" --min-confidence 0.6
EXTRA="$NEW $P" ./train-run.sh s3-electra electra 4 --teacher runs/t3-ettin150m --distill-weight 0.8
EXTRA="$NEW $P" ./train-run.sh s3q-electra electra 2 --init-from runs/s3-electra --qat --pretrained-lr 3e-5 --lr 3e-4 --embedding-lr 5e-5 --teacher runs/t3-ettin150m --distill-weight 0.8
.venv/bin/python model/export.py runs/s3q-electra
SHOW=0 bun gen/evaluate.ts runs/s3q-electra both > logs/s3q-ts-eval.txt 2>&1
