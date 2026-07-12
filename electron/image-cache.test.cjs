const assert = require("node:assert/strict");
const test = require("node:test");
const sharp = require("sharp");
const { encodeCachedCoverImage } = require("./image-cache.cjs");

test("resizes cover images and encodes them as WebP", async () => {
  const input = await sharp({
    create: {
      width: 1600,
      height: 900,
      channels: 4,
      background: { r: 45, g: 110, b: 190, alpha: 0.72 }
    }
  }).png().toBuffer();
  const cached = await encodeCachedCoverImage(input, { maxEdge: 640, quality: 78 });
  const metadata = await sharp(cached.buffer).metadata();

  assert.equal(cached.extension, "webp");
  assert.equal(cached.mime, "image/webp");
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 640);
  assert.equal(metadata.height, 360);
  assert.ok(cached.buffer.length < input.length);
});
