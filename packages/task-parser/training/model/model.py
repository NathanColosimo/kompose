"""A small transformer that labels task input words and scores the user's tags."""

from __future__ import annotations

import json
import math
from pathlib import Path

import torch
from safetensors.torch import load_file
from torch import nn

from features import ELECTRA, SHAPES, SPECIALS, TAG_NAMES, Encoded, Featurizer, backbone_dir


def pad(values, size, fill):
    return values + [fill] * (size - len(values))


def inputs(encodeds: list[Encoded]) -> dict[str, torch.Tensor]:
    """The model inputs of a batch of encoded texts."""
    n = max(len(e.ids) for e in encodeds)
    t = max(1, max(len(e.tag_positions) for e in encodeds))
    batch = {
        "ids": torch.tensor([pad(e.ids, n, 0) for e in encodeds]),
        "specials": torch.tensor([pad(e.specials, n, 0) for e in encodeds]),
        "shapes": torch.tensor([pad(e.shapes, n, 0) for e in encodeds]),
        "segments": torch.tensor([pad(e.segments, n, 0) for e in encodeds]),
        "spaced": torch.tensor([pad(e.spaced, n, 0) for e in encodeds]),
        "overlap": torch.tensor([pad(e.overlap, n, 0) for e in encodeds]),
        "mask": torch.tensor([pad([True] * len(e.ids), n, False) for e in encodeds]),
        "tag_positions": torch.tensor([pad(e.tag_positions, t, -1) for e in encodeds]),
        "tag_valid": torch.tensor([pad([True] * len(e.tag_positions), t, False) for e in encodeds]),
    }
    # Which tokens are each tag's words, and which are text words (for similarity).
    members = torch.zeros(len(encodeds), t, n, dtype=torch.bool)
    text_words = torch.zeros(len(encodeds), n, dtype=torch.bool)
    for b, e in enumerate(encodeds):
        for k, start in enumerate(e.tag_positions):
            end = e.tag_positions[k + 1] if k + 1 < len(e.tag_positions) else len(e.ids)
            members[b, k, start + 1:end] = True
        for i, special in enumerate(e.specials):
            if special == 0 and e.segments[i] == 0:
                text_words[b, i] = True
    batch["tag_members"] = members
    batch["text_words"] = text_words
    return batch


class Config:
    def __init__(self, **kwargs):
        # ELECTRA-small, a pretrained post-norm BERT-style encoder fine-tuned here.
        self.dim = 256
        self.layers = 12
        self.heads = 4
        self.ffn = 1024
        self.dropout = 0.1
        self.max_positions = 256
        self.embedding_dim = 128
        self.vocab = 30522
        # "electra" (the shipped runtime's network), or a Hugging Face encoder
        # under data/embeddings/<backbone> (HFTaskParser, Python only for now).
        self.backbone = "electra"
        self.__dict__.update(kwargs)


class Layer(nn.Module):
    """BERT/ELECTRA post-norm layer (exact GELU), loadable from pretrained weights.
    Kept plain so the TypeScript port is a few loops."""

    def __init__(self, c: Config):
        super().__init__()
        self.heads = c.heads
        self.qkv = nn.Linear(c.dim, 3 * c.dim)
        self.out = nn.Linear(c.dim, c.dim)
        self.norm1 = nn.LayerNorm(c.dim, eps=1e-12)
        self.up = nn.Linear(c.dim, c.ffn)
        self.down = nn.Linear(c.ffn, c.dim)
        self.norm2 = nn.LayerNorm(c.dim, eps=1e-12)
        self.drop = nn.Dropout(c.dropout)

    def forward(self, x, mask):
        b, n, d = x.shape
        q, k, v = self.qkv(x).view(b, n, 3, self.heads, d // self.heads).permute(2, 0, 3, 1, 4)
        scores = (q @ k.transpose(-1, -2)) / math.sqrt(d // self.heads)
        scores = scores.masked_fill(~mask[:, None, None, :], float("-inf"))
        attention = self.drop(scores.softmax(-1))
        x = self.norm1(x + self.drop(self.out((attention @ v).transpose(1, 2).reshape(b, n, d))))
        return self.norm2(x + self.drop(self.down(nn.functional.gelu(self.up(x)))))


class ParserHeads(nn.Module):
    """Input features and task heads shared by the student and teacher encoders."""

    def init_heads(self, dim):
        self.spans = nn.Linear(dim, len(TAG_NAMES))
        self.tag_hidden = nn.Linear(dim, dim)
        self.tag_out = nn.Linear(dim, 1)
        self.tag_similarity = nn.Linear(2, dim)

    def embed_features(self, batch):
        ids, specials = batch["ids"], batch["specials"]
        x = torch.where((specials > 0)[..., None], self.specials(specials), self.words(ids.clamp(min=0)))
        return x + self.shapes(batch["shapes"]) + self.segments(batch["segments"]) + self.flags(batch["spaced"] + 2 * batch["overlap"])

    def classify(self, x, batch):
        tag_states = x.gather(1, batch["tag_positions"].clamp(min=0)[..., None].expand(-1, -1, x.shape[-1]))
        tag_states = tag_states + self.tag_similarity(self.similarity(batch))
        tags = self.tag_out(nn.functional.gelu(self.tag_hidden(tag_states), approximate="tanh")).squeeze(-1)
        return self.spans(x), tags

    def similarity(self, batch):
        """[batch, tags, 2]: max and top-3 mean cosine similarity of each tag's
        mean word embedding to the text's word embeddings."""
        static = nn.functional.normalize(self.words(batch["ids"].clamp(min=0)), dim=-1)
        members = batch["tag_members"].float()  # [B, tags, N]
        tag_vectors = nn.functional.normalize(members @ static, dim=-1)  # [B, tags, E]
        sims = tag_vectors @ static.transpose(1, 2)  # [B, tags, N]
        text = batch["text_words"][:, None, :]  # [B, 1, N]
        sims = sims.masked_fill(~text, -1.0)
        top = sims.topk(min(3, sims.shape[-1]), dim=-1).values
        has_text = text.any(-1)  # [B, 1]
        features = torch.stack([top[..., 0], top.mean(-1)], dim=-1)
        return torch.where(has_text[..., None], features, torch.zeros_like(features))


class TaskParser(ParserHeads):
    def __init__(self, c: Config):
        super().__init__()
        self.config = c
        self.words = nn.Embedding(c.vocab, c.embedding_dim)
        # Inputs are summed and normalized at embedding width, then projected.
        width = c.embedding_dim
        self.project = nn.Linear(width, c.dim)
        self.specials = nn.Embedding(len(SPECIALS), width)
        self.shapes = nn.Embedding(len(SHAPES), width)
        self.segments = nn.Embedding(2, width)
        self.flags = nn.Embedding(4, width)  # spaced + 2 * overlap
        self.positions = nn.Embedding(c.max_positions, width)
        self.drop = nn.Dropout(c.dropout)
        # New features start at zero so the pretrained inputs are intact.
        nn.init.zeros_(self.shapes.weight)
        nn.init.zeros_(self.flags.weight)
        self.embed_norm = nn.LayerNorm(width, eps=1e-12)
        self.layers = nn.ModuleList(Layer(c) for _ in range(c.layers))
        self.init_heads(c.dim)

    def embed(self, batch):
        """Summed input embeddings of a batch of sequences."""
        positions = torch.arange(batch["ids"].shape[1], device=batch["ids"].device)[None, :]
        x = self.embed_features(batch) + self.positions(positions)
        return self.project(self.drop(self.embed_norm(x)))

    def forward(self, batch):
        x = self.embed(batch)
        for layer in self.layers:
            x = layer(x, batch["mask"])
        return self.classify(x, batch)


class HFTaskParser(ParserHeads):
    """The same heads and input features as TaskParser on any pretrained
    Hugging Face encoder that accepts inputs_embeds (ModernBERT/Ettin, BERT,
    DeBERTa, ...). Used for teachers and for comparing bases."""

    def __init__(self, c: Config, pretrained: bool = False):
        super().__init__()
        from transformers import AutoConfig, AutoModel

        self.config = c
        source = backbone_dir(c.backbone)
        if pretrained:
            self.encoder = AutoModel.from_pretrained(str(source), attn_implementation="sdpa")
        else:
            self.encoder = AutoModel.from_config(AutoConfig.from_pretrained(str(source)), attn_implementation="sdpa")
        width = self.encoder.get_input_embeddings().weight.shape[1]
        dim = self.encoder.config.hidden_size
        self.specials = nn.Embedding(len(SPECIALS), width)
        self.shapes = nn.Embedding(len(SHAPES), width)
        self.segments = nn.Embedding(2, width)
        self.flags = nn.Embedding(4, width)
        for table in (self.shapes, self.segments, self.flags):
            nn.init.zeros_(table.weight)
        self.init_heads(dim)

    @property
    def words(self):
        return self.encoder.get_input_embeddings()

    def init_specials(self, vocab: dict[str, int]):
        """[PAD] [CLS] [SEP] from the tokenizer's own tokens where it has them;
        [URL] and [TAG] from the mean word embedding."""
        weights = self.words.weight.detach()
        mean = weights.mean(0)
        names = [("[PAD]", "<pad>"), ("[CLS]", "<s>"), ("[SEP]", "</s>"), (), ()]
        with torch.no_grad():
            for index, aliases in enumerate(names):
                token = next((vocab[a] for a in aliases if a in vocab), None)
                self.specials.weight[index].copy_(weights[token] if token is not None else mean)

    def forward(self, batch):
        x = self.encoder(inputs_embeds=self.embed_features(batch), attention_mask=batch["mask"].long()).last_hidden_state
        spans, tags = self.classify(x, batch)
        return spans.float(), tags.float()


def build_model(c: Config, pretrained: bool = False) -> nn.Module:
    return TaskParser(c) if c.backbone == "electra" else HFTaskParser(c, pretrained)


def load_run(run: Path, weights: str = "model.safetensors") -> nn.Module:
    """A trained run (runs/<name>) in eval mode."""
    model = build_model(Config(**json.loads((run / "config.json").read_text())))
    model.load_state_dict(load_file(str(run / weights)))
    return model.eval()


def predict_batches(run: Path, cases, batch_size: int, *, autocast: bool = False):
    """Loads the run now (so a bad checkpoint fails before callers open outputs), then yields batches."""
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = load_run(run).to(device)
    featurizer = Featurizer(model.config.backbone)

    def batches():
        for start in range(0, len(cases), batch_size):
            chunk = cases[start : start + batch_size]
            encodeds = [featurizer.encode(text, list(tags)) for text, tags in chunk]
            batch = {k: v.to(device) for k, v in inputs(encodeds).items()}
            with torch.no_grad(), torch.autocast("cuda", dtype=torch.bfloat16, enabled=autocast and device.type == "cuda"):
                span_logits, tag_logits = model(batch)
            yield chunk, encodeds, span_logits.float().log_softmax(-1).cpu(), tag_logits.float()

    return batches()


def load_electra(model: TaskParser, vocab: dict[str, int]):
    """Copy the pretrained ELECTRA weights into `model`."""
    w = load_file(str(ELECTRA / "model.safetensors"))
    e = "electra.embeddings."
    with torch.no_grad():
        model.words.weight.copy_(w[e + "word_embeddings.weight"])
        model.positions.weight.copy_(w[e + "position_embeddings.weight"][: model.positions.weight.shape[0]])
        model.segments.weight.copy_(w[e + "token_type_embeddings.weight"])
        model.embed_norm.weight.copy_(w[e + "LayerNorm.weight"])
        model.embed_norm.bias.copy_(w[e + "LayerNorm.bias"])
        model.project.weight.copy_(w["electra.embeddings_project.weight"])
        model.project.bias.copy_(w["electra.embeddings_project.bias"])
        # [PAD] [CLS] [SEP] start as their pretrained tokens; [URL] and [TAG]
        # as unused slots.
        for index, token in enumerate(["[PAD]", "[CLS]", "[SEP]", "[unused0]", "[unused1]"]):
            model.specials.weight[index].copy_(w[e + "word_embeddings.weight"][vocab[token]])
        for i, layer in enumerate(model.layers):
            p = f"electra.encoder.layer.{i}."
            a = p + "attention.self."
            layer.qkv.weight.copy_(torch.cat([w[a + "query.weight"], w[a + "key.weight"], w[a + "value.weight"]]))
            layer.qkv.bias.copy_(torch.cat([w[a + "query.bias"], w[a + "key.bias"], w[a + "value.bias"]]))
            layer.out.weight.copy_(w[p + "attention.output.dense.weight"])
            layer.out.bias.copy_(w[p + "attention.output.dense.bias"])
            layer.norm1.weight.copy_(w[p + "attention.output.LayerNorm.weight"])
            layer.norm1.bias.copy_(w[p + "attention.output.LayerNorm.bias"])
            layer.up.weight.copy_(w[p + "intermediate.dense.weight"])
            layer.up.bias.copy_(w[p + "intermediate.dense.bias"])
            layer.down.weight.copy_(w[p + "output.dense.weight"])
            layer.down.bias.copy_(w[p + "output.dense.bias"])
            layer.norm2.weight.copy_(w[p + "output.LayerNorm.weight"])
            layer.norm2.bias.copy_(w[p + "output.LayerNorm.bias"])

