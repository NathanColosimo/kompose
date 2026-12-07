#!/bin/sh
# Each occurrence of a data file counts once when training.
set -e
export HIP_VISIBLE_DEVICES=0 PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL=1
name=$1; backbone=$2; epochs=$3; shift 3
data=""
for batch in train-merged train2-merged train3-merged train4 train5 train6 pilot2 train7 solw1 solw1 solw1 solw1; do
  data="$data data/clean/$batch.final.jsonl"
done
mkdir -p logs
./run-snapshot.sh --data $data $EXTRA --epochs "$epochs" --backbone "$backbone" --batch-size "${BATCH:-64}" --out "runs/$name" "$@" > "logs/$name.log" 2>&1
.venv/bin/python model/predict.py "runs/$name" >> "logs/$name.log" 2>&1
score=$(bun gen/score-spans.ts "runs/$name/predictions.jsonl")
printf '%s %s\n' "$name" "$score" >> logs/runs.txt
