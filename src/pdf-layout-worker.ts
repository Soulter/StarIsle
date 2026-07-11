import * as ort from "onnxruntime-web/wasm";

type DetectRequest = {
  id: number;
  type: "detect";
  bitmap: ImageBitmap;
  sourceWidth: number;
  sourceHeight: number;
  modelUrl: string;
  wasmUrl: string;
};

type LayoutDetection = {
  classId: number;
  label: string;
  score: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

const INPUT_SIZE = 480;
const LABELS = [
  "paragraph_title",
  "image",
  "text",
  "number",
  "abstract",
  "content",
  "figure_title",
  "formula",
  "table",
  "table_title",
  "reference",
  "doc_title",
  "footnote",
  "header",
  "algorithm",
  "footer",
  "seal",
  "chart_title",
  "chart",
  "formula_number",
  "header_image",
  "footer_image",
  "aside_text"
] as const;
const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;
let sessionPromise: Promise<ort.InferenceSession> | null = null;

ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;
ort.env.wasm.proxy = false;

function getSession(modelUrl: string) {
  if (!sessionPromise) {
    sessionPromise = ort.InferenceSession.create(modelUrl, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all"
    });
  }

  return sessionPromise;
}

function preprocess(bitmap: ImageBitmap) {
  const canvas = new OffscreenCanvas(INPUT_SIZE, INPUT_SIZE);
  const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });

  if (!context) throw new Error("LAYOUT_CANVAS_UNAVAILABLE");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
  context.drawImage(bitmap, 0, 0, INPUT_SIZE, INPUT_SIZE);
  bitmap.close();
  const pixels = context.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
  const channelSize = INPUT_SIZE * INPUT_SIZE;
  const tensorData = new Float32Array(channelSize * 3);

  for (let index = 0; index < channelSize; index += 1) {
    const pixelOffset = index * 4;
    tensorData[index] = (pixels[pixelOffset] / 255 - MEAN[0]) / STD[0];
    tensorData[channelSize + index] = (pixels[pixelOffset + 1] / 255 - MEAN[1]) / STD[1];
    tensorData[channelSize * 2 + index] = (pixels[pixelOffset + 2] / 255 - MEAN[2]) / STD[2];
  }

  return tensorData;
}

function outputCount(tensor: ort.Tensor) {
  const value = tensor.data[0];
  return Math.max(0, Number(typeof value === "bigint" ? value : value || 0));
}

async function detect(request: DetectRequest): Promise<LayoutDetection[]> {
  ort.env.wasm.wasmPaths = { wasm: request.wasmUrl };
  const session = await getSession(request.modelUrl);
  const imageData = preprocess(request.bitmap);
  const feeds = {
    image: new ort.Tensor("float32", imageData, [1, 3, INPUT_SIZE, INPUT_SIZE]),
    scale_factor: new ort.Tensor("float32", new Float32Array([
      INPUT_SIZE / request.sourceHeight,
      INPUT_SIZE / request.sourceWidth
    ]), [1, 2])
  };
  const output = await session.run(feeds);
  const boxes = output[session.outputNames[0]];
  const counts = output[session.outputNames[1]];
  const count = Math.min(outputCount(counts), Math.floor(boxes.data.length / 6));
  const values = boxes.data as Float32Array;
  const detections: LayoutDetection[] = [];

  for (let index = 0; index < count; index += 1) {
    const offset = index * 6;
    const classId = Math.round(values[offset]);
    const score = values[offset + 1];
    if (!Number.isFinite(score) || score < 0.3 || !LABELS[classId]) continue;
    detections.push({
      classId,
      label: LABELS[classId],
      score,
      x1: Math.max(0, Math.min(request.sourceWidth, values[offset + 2])),
      y1: Math.max(0, Math.min(request.sourceHeight, values[offset + 3])),
      x2: Math.max(0, Math.min(request.sourceWidth, values[offset + 4])),
      y2: Math.max(0, Math.min(request.sourceHeight, values[offset + 5]))
    });
  }

  return detections;
}

self.addEventListener("message", (event: MessageEvent<DetectRequest>) => {
  const request = event.data;

  if (request?.type !== "detect") return;
  void detect(request)
    .then((detections) => self.postMessage({ id: request.id, detections }))
    .catch((error) => {
      request.bitmap?.close();
      self.postMessage({
        id: request.id,
        error: error instanceof Error ? error.message : "LAYOUT_DETECTION_FAILED"
      });
    });
});
