#!/bin/sh
# Train both QAT students, replay a balanced sample with the second, and average their weights.
# For the exact release, pass the archived s3q-electra and r3-s5-replay runs to
# model/average.py, then pass its output directory to model/export.py.
set -eu
export HIP_VISIBLE_DEVICES=0
mkdir -p logs

train_teacher() {
  name="t$1-ettin150m"
  BATCH=32 EXTRA="$2" ./train-run.sh "$name" ettin-150m 3
  .venv/bin/python model/pseudo.py "runs/$name" data/transfer/train8.jsonl data/transfer/g2u.jsonl --out "data/clean/t$1.pseudo.jsonl" --min-confidence 0.6
}

train_student() {
  student=$1
  extra=$2
  weight=$3
  shift 3
  EXTRA="$extra" ./train-run.sh "$student-electra" electra 4 --teacher "$@" --distill-weight "$weight"
  EXTRA="$extra" ./train-run.sh "${student}q-electra" electra 2 --init-from "runs/$student-electra" --qat --pretrained-lr 3e-5 --lr 3e-4 --embedding-lr 5e-5 --teacher "$@" --distill-weight "$weight"
}

# With the archived t3, s3q and s5q checkpoints, only the short final stage is needed.
case "$*" in
  "") required="t3-ettin150m s3-electra s3q-electra t4-ettin150m s5-electra s5q-electra" ;;
  --from-students) required="" ;;
  *) echo "usage: ./recipe.sh [--from-students]" >&2; exit 2 ;;
esac
for name in $required s6q-replay s6q-electra; do
  if [ -e "runs/$name" ]; then
    echo "runs/$name already exists; use a fresh output tree or --from-students for archived students" >&2
    exit 1
  fi
done
if [ -n "$required" ]; then
  labelled=""
  for name in g2a g2b g3 g3b g4a g4b g4c; do
    file="data/clean/$name.final.jsonl"
    labelled="$labelled $file $file $file"
  done
  train_teacher 3 "$labelled"
  train_student s3 "$labelled data/clean/t3.pseudo.jsonl" 0.8 runs/t3-ettin150m

  for name in g4d g4e; do
    file="data/clean/$name.final.jsonl"
    labelled="$labelled $file $file $file"
  done
  train_teacher 4 "$labelled"
  train_student s5 "$labelled data/clean/t4.pseudo.jsonl" 0.9 runs/t3-ettin150m runs/t4-ettin150m
fi

mkdir -p runs/s6q-replay
.venv/bin/python model/replay.py > runs/s6q-replay/replay.jsonl
OMP_NUM_THREADS=1 TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL=1 \
  ./run-snapshot.sh --data runs/s6q-replay/replay.jsonl --replay \
  --out runs/s6q-replay --init-from runs/s5q-electra --teacher runs/t3-ettin150m \
  --distill-weight 0.65 --epochs 1 --batch-size 64 --qat \
  --pretrained-lr 2e-5 --embedding-lr 2e-5 --lr 1e-4
.venv/bin/python model/average.py runs/s3q-electra runs/s6q-replay runs/s6q-electra
.venv/bin/python model/export.py runs/s6q-electra
SHOW=0 bun gen/evaluate.ts runs/s6q-electra > logs/s6q-ts-eval.txt
