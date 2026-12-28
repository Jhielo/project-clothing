// Finds the subject of a picture with a small AI model. Runs as its own process, started by api.ts,
// because the model needs over 1 GB of memory while working. The process ends when idle to give that back.
import * as ort from 'onnxruntime-node';
import path from 'node:path';

const SIDE = 1024;
const IDLE = 90_000;
const session = ort.InferenceSession.create(path.join(import.meta.dirname, 'models', 'ormbg.onnx'), { logSeverityLevel: 3 });
let timer = setTimeout(() => process.exit(), IDLE);
let line = Promise.resolve();

type Job = { id: number; pixels: Uint8Array };
async function run({ id, pixels }: Job) {
  clearTimeout(timer);
  try {
    const n = SIDE * SIDE, input = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = pixels[i * 3 + c] / 255;
    const model = await session;
    const result = await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIDE, SIDE]) });
    const found = result[model.outputNames[0]].data as Float32Array;
    process.send!({ id, mask: Uint8Array.from(found, (v) => Math.min(Math.max(v, 0), 1) * 255) });
  } catch (e) {
    process.send!({ id, error: String(e) });
  }
  timer = setTimeout(() => process.exit(), IDLE);
}
// One picture at a time, so two uploads never need twice the memory.
process.on('message', (job: Job) => { line = line.then(() => run(job)); });
process.on('disconnect', () => process.exit());
