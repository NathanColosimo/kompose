import type { Encoded } from "./features";
import type { Kernel } from "./kernel";
import type { Matrix, Weights } from "./weights";

const EPSILON = 1e-12;
const GELU_C = Math.sqrt(2 / Math.PI);

function tensor({ tensors }: Weights, name: string) {
  const matrix = tensors.get(name);
  if (!matrix) {
    throw new Error(`Missing weight ${name}`);
  }
  return matrix;
}

function floats(weights: Weights, name: string) {
  const matrix = tensor(weights, name);
  if (matrix.scales !== null) {
    throw new Error(`Expected float weights for ${name}`);
  }
  return matrix.data;
}

function dot(x: Float32Array, w: Float32Array, at = 0) {
  let sum = 0;
  for (let i = 0; i < x.length; i += 1) {
    sum += (x[i] as number) * (w[at + i] as number);
  }
  return sum;
}

function addInPlace(target: Float32Array, source: Float32Array) {
  for (let i = 0; i < target.length; i += 1) {
    target[i] = (target[i] as number) + (source[i] as number);
  }
}

function row(matrix: Matrix, index: number) {
  const start = index * matrix.cols;
  const values = matrix.data.subarray(start, start + matrix.cols);
  if (values instanceof Float32Array) {
    return values;
  }
  const scale = matrix.scales?.[index] as number;
  return Float32Array.from(values, (value) => value * scale);
}

function normalize(vector: Float32Array) {
  const scale = 1 / Math.max(Math.sqrt(dot(vector, vector)), EPSILON);
  for (let i = 0; i < vector.length; i += 1) {
    vector[i] = (vector[i] as number) * scale;
  }
  return vector;
}

/** Max and top-3 mean cosine similarity of each tag to the text words. */
function tagSimilarity(words: Matrix, input: Encoded) {
  const { ids, tagPositions } = input;
  const scores = new Float32Array(2 * tagPositions.length);
  const unit = (id: number) => {
    const values = row(words, id);
    return normalize(words.scales === null ? values.slice() : values);
  };
  const text = ids.flatMap((id, i) =>
    input.specials[i] || input.segments[i] ? [] : [unit(id)]
  );
  if (text.length === 0) {
    return scores;
  }
  tagPositions.forEach((position, index) => {
    const end = tagPositions[index + 1] ?? ids.length;
    const tag = new Float32Array(words.cols);
    for (let t = position + 1; t < end; t += 1) {
      addInPlace(tag, unit(ids[t] as number));
    }
    normalize(tag);
    // Training masks non-text positions to -1, which fill any empty slots.
    let first = -1;
    let second = -1;
    let third = -1;
    for (const word of text) {
      const score = dot(tag, word);
      third = Math.max(third, Math.min(second, score));
      second = Math.max(second, Math.min(first, score));
      first = Math.max(first, score);
    }
    scores[2 * index] = first;
    scores[2 * index + 1] = (first + second + third) / 3;
  });
  return scores;
}

function embedding(weights: Weights) {
  const words = tensor(weights, "words.weight");
  const specials = tensor(weights, "specials.weight");
  const shapes = tensor(weights, "shapes.weight");
  const segments = tensor(weights, "segments.weight");
  const flags = tensor(weights, "flags.weight");
  const positions = tensor(weights, "positions.weight");
  return (input: Encoded) => {
    const { cols: width } = words;
    const x = new Float32Array(input.ids.length * width);
    input.ids.forEach((id, t) => {
      const special = input.specials[t] ?? 0;
      const word = special > 0 ? row(specials, special) : row(words, id);
      const shape = row(shapes, input.shapes[t] ?? 0);
      const segment = row(segments, input.segments[t] ?? 0);
      const flag = row(
        flags,
        (input.spaced[t] ?? 0) + 2 * (input.overlap[t] ?? 0)
      );
      const position = row(positions, t);
      for (let i = 0; i < width; i += 1) {
        x[t * width + i] =
          (word[i] as number) +
          (shape[i] as number) +
          (segment[i] as number) +
          (flag[i] as number) +
          (position[i] as number);
      }
    });
    return x;
  };
}

/** The encoder's operations: kernel.ts, or the phone's native module. */
export type EncoderKernel = Pick<Kernel, "attention" | "linear" | "norm">;

/** Prepare the ELECTRA encoder and the span and tag heads once per model. */
export function createNetwork(weights: Weights, kernel: EncoderKernel) {
  const { dim, heads, layers } = weights.config;
  const embed = embedding(weights);
  const words = tensor(weights, "words.weight");

  const linear = (name: string, gelu = false) => {
    const weight = tensor(weights, `${name}.weight`);
    const bias = floats(weights, `${name}.bias`);
    if (weight.scales !== null) {
      return kernel.linear(weight, bias, gelu);
    }
    const { cols, rows, data } = weight;
    return (x: Float32Array, n: number) => {
      const out = new Float32Array(n * rows);
      for (let t = 0; t < n; t += 1) {
        const token = x.subarray(t * cols, (t + 1) * cols);
        for (let r = 0; r < rows; r += 1) {
          out[t * rows + r] = dot(token, data, r * cols) + (bias[r] as number);
        }
      }
      return out;
    };
  };
  const norm = (name: string) => {
    const gain = floats(weights, `${name}.weight`);
    const bias = floats(weights, `${name}.bias`);
    return kernel.norm(gain, bias, EPSILON);
  };
  const embedNorm = norm("embed_norm");
  const project = linear("project");
  const blocks = Array.from({ length: layers }, (_, i) => {
    const name = `layers.${i}`;
    const qkv = linear(`${name}.qkv`);
    const out = linear(`${name}.out`);
    const up = linear(`${name}.up`, true);
    const down = linear(`${name}.down`);
    const norm1 = norm(`${name}.norm1`);
    const norm2 = norm(`${name}.norm2`);
    return (x: Float32Array, n: number) => {
      const mixed = kernel.attention(qkv(x, n), n, dim, heads);
      addInPlace(x, out(mixed, n));
      const h = norm1(x, n);
      addInPlace(h, down(up(h, n), n));
      return norm2(h, n);
    };
  });
  const spanHead = linear("spans");
  const tagFeatures = linear("tag_similarity");
  const tagHidden = linear("tag_hidden");
  const tagOut = linear("tag_out");

  return (input: Encoded) => {
    const n = input.ids.length;
    let x = project(embedNorm(embed(input), n), n);
    for (const block of blocks) {
      x = block(x, n);
    }
    const spans = spanHead(x, n);
    const count = input.tagPositions.length;
    if (count === 0) {
      return { spans, tags: new Float32Array(0) };
    }
    const states = new Float32Array(count * dim);
    input.tagPositions.forEach((position, index) => {
      states.set(x.subarray(position * dim, (position + 1) * dim), index * dim);
    });
    addInPlace(states, tagFeatures(tagSimilarity(words, input), count));
    const hidden = tagHidden(states, count);
    for (let i = 0; i < hidden.length; i += 1) {
      const v = hidden[i] as number;
      hidden[i] =
        0.5 * v * (1 + Math.tanh(GELU_C * (v + 0.044_715 * v * v * v)));
    }
    return { spans, tags: tagOut(hidden, count) };
  };
}
