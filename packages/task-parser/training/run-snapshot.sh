#!/bin/sh
# Freeze Python code for long runs because DataLoader workers re-import it.
set -e
snapshot=$(mktemp -d)
trap 'rm -rf "$snapshot"' EXIT
cp model/*.py "$snapshot/"
TRAINING_ROOT="$PWD" .venv/bin/python "$snapshot/train.py" "$@"
