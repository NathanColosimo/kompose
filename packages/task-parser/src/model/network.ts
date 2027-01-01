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
  if (matrix.scales === null) {
    return matrix.data.subarray(start, start + matrix.cols);
  }
  const scale = matrix.scales[index] as number;
  const values = new Float32Array(matrix.cols);
  for (let i = 0; i < values.length; i += 1) {
    values[i] = (matrix.data[start + i] as number) * scale;
  }
  return values;
}

function normalize(vector: Float32Array) {
  const scale = 1 / Math.max(Math.sqrt(dot(vector, vector)), EPSILON);
  for (let i = 0; i < vector.length; i += 1) {
    vector[i] = (vector[i] as number) * scale;
  }
  return vector;
}

/** Max and top-3 mean cosine similarity of each tag to the text words. */
function tagSimilarity(
  words: Matrix,
  rows: Float32Array[],
  input: Encoded,
  scores: Float32Array
) {
  const { tagPositions } = input;
  const unit = (values: Float32Array) =>
    // Float rows are views into the weights. Only dequantized rows are ours.
    normalize(words.scales === null ? values.slice() : values);
  const text = rows.flatMap((values, i) =>
    input.specials[i] || input.segments[i] ? [] : [unit(values)]
  );
  if (text.length === 0) {
    scores.fill(0);
    return;
  }
  for (const [index, position] of tagPositions.entries()) {
    const end = tagPositions[index + 1] ?? rows.length;
    const tag = new Float32Array(words.cols);
    for (let t = position + 1; t < end; t += 1) {
      addInPlace(tag, unit(rows[t] as Float32Array));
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
  }
}

function embedding(weights: Weights, kernel: Kernel) {
  const words = tensor(weights, "words.weight");
  // Reuse views into the small tables instead of creating five per token.
  // The word vocabulary is large and stays quantized.
  const table = (name: string) => {
    const matrix = tensor(weights, name);
    const rows = Array.from({ length: matrix.rows }, (_, i) => row(matrix, i));
    // The encoder bounds each ID and position to the model's table size.
    return (index: number) => rows[index] as Float32Array;
  };
  const specials = table("specials.weight");
  const shapes = table("shapes.weight");
  const segments = table("segments.weight");
  const flags = table("flags.weight");
  const positions = table("positions.weight");
  return (input: Encoded, wordRows: Float32Array[] | null) => {
    const { cols: width } = words;
    const x = kernel.view(kernel.scratch, input.ids.length * width);
    for (const [t, id] of input.ids.entries()) {
      // encode appends all five features with each token ID.
      const special = input.specials[t] as number;
      const word = special > 0 ? specials(special) : row(words, id);
      wordRows?.push(word);
      const shape = shapes(input.shapes[t] as number);
      const segment = segments(input.segments[t] as number);
      const flag = flags(
        (input.spaced[t] as number) + 2 * (input.overlap[t] as number)
      );
      const position = positions(t);
      for (let i = 0; i < width; i += 1) {
        x[t * width + i] =
          (word[i] as number) +
          (shape[i] as number) +
          (segment[i] as number) +
          (flag[i] as number) +
          (position[i] as number);
      }
    }
    return kernel.scratch;
  };
}

/** Prepare the ELECTRA encoder and the span and tag heads once per model. */
export function createNetwork(weights: Weights, kernel: Kernel) {
  const { dim, heads, layers } = weights.config;
  const embed = embedding(weights, kernel);
  const words = tensor(weights, "words.weight");

  const linear = (name: string, gelu = false) => {
    const weight = tensor(weights, `${name}.weight`);
    const bias = floats(weights, `${name}.bias`);
    if (weight.scales !== null) {
      return kernel.linear(weight, bias, gelu);
    }
    const { cols, rows, data } = weight;
    return (at: number, n: number) => {
      const out = kernel.view(at + n * cols * 4, n * rows);
      const x = kernel.view(at, n * cols);
      for (let t = 0; t < n; t += 1) {
        const token = x.subarray(t * cols, (t + 1) * cols);
        for (let r = 0; r < rows; r += 1) {
          out[t * rows + r] = dot(token, data, r * cols) + (bias[r] as number);
        }
      }
      return out.byteOffset;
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
    return (x: number, n: number) => {
      const mixed = kernel.attention(qkv(x, n), n, dim, heads);
      norm1(x, n, out(mixed, n));
      norm2(x, n, down(up(x, n), n));
    };
  });
  const head = (name: string) => {
    const forward = linear(name);
    const { rows } = tensor(weights, `${name}.weight`);
    return (at: number, n: number) => kernel.view(forward(at, n), n * rows);
  };
  const spanHead = head("spans");
  const tagFeatures = head("tag_similarity");
  const tagHidden = head("tag_hidden");
  const tagOut = head("tag_out");

  return (input: Encoded) => {
    const n = input.ids.length;
    const count = input.tagPositions.length;
    const wordRows: Float32Array[] | null = count ? [] : null;
    const embedded = embed(input, wordRows);
    embedNorm(embedded, n);
    const x = project(embedded, n);
    for (const block of blocks) {
      block(x, n);
    }
    const spanLogits = spanHead(x, n);
    const spans = spanLogits.slice();
    if (!wordRows) {
      return { spans, tags: new Float32Array(0) };
    }
    const scores = kernel.view(spanLogits.byteOffset, 2 * count);
    tagSimilarity(words, wordRows, input, scores);
    const states = tagFeatures(scores.byteOffset, count);
    const encoded = kernel.view(x, n * dim);
    for (const [i, position] of input.tagPositions.entries()) {
      addInPlace(
        states.subarray(i * dim, (i + 1) * dim),
        encoded.subarray(position * dim, (position + 1) * dim)
      );
    }
    const hidden = tagHidden(states.byteOffset, count);
    for (let i = 0; i < hidden.length; i += 1) {
      const v = hidden[i] as number;
      hidden[i] =
        0.5 * v * (1 + Math.tanh(GELU_C * (v + 0.044715 * v * v * v)));
    }
    return { spans, tags: tagOut(hidden.byteOffset, count).slice() };
  };
}
