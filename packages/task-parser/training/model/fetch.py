"""Download a pretrained encoder into data/embeddings/<name>.

uv run python model/fetch.py <name> <hugging face repo>
  electra-small  google/electra-small-discriminator   (the shipped base)
  ettin-32m      jhu-clsp/ettin-encoder-32m           (and -17m, -68m, -150m, -400m)
Writes config.json, tokenizer.json and model.safetensors (converted from
pytorch_model.bin when the repo has no safetensors).
"""

import shutil
import sys
from pathlib import Path

import torch
from huggingface_hub import snapshot_download
from safetensors.torch import save_file

from features import ROOT

name, repo = sys.argv[1], sys.argv[2]
out = ROOT / "data/embeddings" / name
local = Path(snapshot_download(repo, allow_patterns=["*.json", "*.safetensors", "*.bin", "*.txt", "*.model"]))
out.mkdir(parents=True, exist_ok=True)
for file in local.iterdir():
    if file.suffix in (".json", ".txt", ".model") or file.name == "model.safetensors":
        shutil.copy(file, out / file.name)
if not (out / "model.safetensors").exists():
    if name == "electra-small":
        # model.load_electra reads the checkpoint's own key names.
        state = torch.load(local / "pytorch_model.bin", map_location="cpu", weights_only=True)
        save_file({k: v.contiguous() for k, v in state.items()}, str(out / "model.safetensors"))
    else:
        from transformers import AutoModel

        AutoModel.from_pretrained(str(local)).save_pretrained(str(out))
if not (out / "tokenizer.json").exists():
    from transformers import AutoTokenizer

    AutoTokenizer.from_pretrained(str(local)).backend_tokenizer.save(str(out / "tokenizer.json"))
print(f"{name}: {sorted(p.name for p in out.iterdir())}")
