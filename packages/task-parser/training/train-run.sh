#!/bin/sh
# [BATCH=64] [EXTRA="file.jsonl ..."] ./train-run.sh <name> <backbone> <epochs> [train.py args...]
# Each occurrence in EXTRA counts once. Scores are appended to logs/runs.txt.
set -e
export HIP_VISIBLE_DEVICES=0 UV_NO_SYNC=1 PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL=1
name=$1; backbone=$2; epochs=$3; shift 3
D=data/clean
DATA="$D/train-merged.final.jsonl $D/train2-merged.final.jsonl $D/train3-merged.final.jsonl $D/train4.final.jsonl $D/train5.final.jsonl $D/train6.final.jsonl $D/pilot2.final.jsonl $D/train7.final.jsonl $D/solw1.final.jsonl $D/solw1.final.jsonl $D/solw1.final.jsonl $D/solw1.final.jsonl"
mkdir -p logs
./run-snapshot.sh --data $DATA $EXTRA --epochs "$epochs" --backbone "$backbone" --batch-size "${BATCH:-64}" --out "runs/$name" "$@" > "logs/$name.log" 2>&1
.venv/bin/python model/predict.py "runs/$name" >> "logs/$name.log" 2>&1
echo "$name $(bun gen/score-spans.ts "runs/$name/predictions.jsonl" both | head -1)" >> logs/runs.txt
