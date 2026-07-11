# Bundled document layout model

`pp-doclayout-s.onnx` is converted from PaddlePaddle's PP-DocLayout-S inference model.

- Source: https://huggingface.co/PaddlePaddle/PP-DocLayout-S
- Upstream license: Apache-2.0
- Input: normalized RGB image `[1, 3, 480, 480]` and `[heightScale, widthScale]`
- Output: NMS-filtered `[class, score, x1, y1, x2, y2]` detections
- ONNX opset: 17
- SHA-256: `33688dbee1c23e34b81777e97cb428eb40f24b242c02b5f623484959e830aec8`

The ONNX artifact was produced with Paddle2ONNX 2.1.0 from the official Paddle 3 inference files.

`ort-wasm-simd-threaded.wasm` is the SIMD WASM runtime from ONNX Runtime Web 1.27.0.

- Source: https://www.npmjs.com/package/onnxruntime-web/v/1.27.0
- Upstream license: MIT
- SHA-256: `d1ab1b94b16a65b29d710d0b587b29e7bed336827577623913479b8afe8113e6`
