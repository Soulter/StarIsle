const sharp = require("sharp");

async function encodeCachedCoverImage(input, { maxEdge, quality }) {
  const { data, info } = await sharp(Buffer.from(input), {
    animated: false,
    failOn: "warning",
    limitInputPixels: 64 * 1024 * 1024
  })
    .rotate()
    .resize({
      width: maxEdge,
      height: maxEdge,
      fit: "inside",
      withoutEnlargement: true
    })
    .webp({
      quality,
      alphaQuality: 90,
      effort: 4,
      smartSubsample: true
    })
    .toBuffer({ resolveWithObject: true });

  if (!data.length || !info.width || !info.height) throw new Error("ARTICLE_IMAGE_ENCODE_FAILED");
  return {
    buffer: data,
    extension: "webp",
    mime: "image/webp",
    width: info.width,
    height: info.height
  };
}

module.exports = { encodeCachedCoverImage };
