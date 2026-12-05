/** Reads the runtime weight file written by training/model/export.py. */

interface ModelConfig {
  dim: number;
  heads: number;
  layers: number;
}

interface Dimensions {
  cols: number;
  rows: number;
}

export type Int8Matrix = Dimensions & {
  data: Int8Array;
  scales: Float32Array;
};

/** A row-major matrix; int8 matrices carry one scale per row. */
export type Matrix =
  | Int8Matrix
  | (Dimensions & {
      data: Float32Array;
      scales: null;
    });

export interface Weights {
  config: ModelConfig;
  tensors: Map<string, Matrix>;
  vocab: string[];
}

interface TensorEntry {
  dtype: "f32" | "i8";
  name: string;
  offset: number;
  scales?: number;
  shape: number[];
}

const MAGIC = "KTP1";

export function readWeights(buffer: ArrayBuffer): Weights {
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  if (decoder.decode(bytes.subarray(0, 4)) !== MAGIC) {
    throw new Error("Not a task parser weight file");
  }
  const headerLength = new DataView(buffer).getUint32(4, true);
  const header = JSON.parse(
    decoder.decode(bytes.subarray(8, 8 + headerLength))
  ) as { config: ModelConfig; tensors: TensorEntry[]; vocab: string[] };
  const base = 8 + headerLength;
  const tensors = new Map<string, Matrix>();
  for (const entry of header.tensors) {
    const rows = entry.shape.length === 2 ? (entry.shape[0] ?? 1) : 1;
    const cols = entry.shape.at(-1) ?? 1;
    const at = base + entry.offset;
    const size = rows * cols;
    if (entry.dtype === "f32") {
      tensors.set(entry.name, {
        cols,
        data: new Float32Array(buffer.slice(at, at + size * 4)),
        rows,
        scales: null,
      });
      continue;
    }
    if (entry.scales === undefined) {
      throw new Error(`Missing scales for ${entry.name}`);
    }
    // The kernel copies dense layers out of the file when placed.
    const data = new Int8Array(buffer, at, size);
    const start = base + entry.scales;
    tensors.set(entry.name, {
      cols,
      data: entry.name === "words.weight" ? data.slice() : data,
      rows,
      scales: new Float32Array(buffer.slice(start, start + rows * 4)),
    });
  }
  return { config: header.config, tensors, vocab: header.vocab };
}
