#!/bin/sh
# Label, judge, check and build a test set from data/<set>/inputs.jsonl
# (gen/testset.ts): TESTSET=test2 (default) or test1r.
set -e
export TESTSET=${TESTSET:-test2}
bun gen/testset.ts label A 6 &
a=$!
bun gen/testset.ts label B 6
wait "$a"
bun gen/testset.ts judge "" 6
bun gen/testset.ts fields "" 6
bun gen/testset.ts build
