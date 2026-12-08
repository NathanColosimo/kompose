"""Average two compatible fine-tuned students into a new run for int8 export."""
import json
import sys
from pathlib import Path

from safetensors.torch import load_file, save_file

first, second, out = map(Path, sys.argv[1:])
configs = [json.loads((run / "config.json").read_text()) for run in (first, second)]
for config in configs:
    config.pop("dev", None)
if configs[0] != configs[1]:
    raise SystemExit("the checkpoints must have the same model configuration")
a, b = (load_file(str(run / "model.safetensors")) for run in (first, second))
averaged = {name: tensor.lerp(b[name], 0.5) for name, tensor in a.items()}
out.mkdir()
save_file(averaged, str(out / "model.safetensors"))
(out / "config.json").write_text(json.dumps(configs[0], indent=1))
