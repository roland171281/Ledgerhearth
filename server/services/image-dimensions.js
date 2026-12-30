/** Read intrinsic image dimensions and add safe dimensions to legacy HTML. */
'use strict';

const { imageSize } = require('image-size-next');

const MAX_IMAGE_SIDE = 100_000;
const MAX_IMAGE_PIXELS = 100_000_000;

/** Read intrinsic pixel dimensions; callers apply storage bounds separately. */
function readImageDimensions(data) {
  try {
    const { width, height, orientation } = imageSize(Buffer.from(data));
    const rotated = orientation >= 5 && orientation <= 8;
    return rotated ? { width: height, height: width } : { width, height };
  } catch {
    return null;
  }
}

/** Whether dimensions are positive integers within the supported image bounds. */
function isValidImageDimensions(width, height) {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) &&
    width > 0 && height > 0 && width <= MAX_IMAGE_SIDE && height <= MAX_IMAGE_SIDE &&
    width * height <= MAX_IMAGE_PIXELS;
}

/** Add dimensions to an attachment image tag while preserving any chosen width. */
function addAttachmentImageDimensions(content, attachmentId, width, height) {
  const source = `/api/attachments/${encodeURIComponent(attachmentId)}`;
  return String(content || '').replace(/<img\b[^>]*>/gi, (tag) => {
    const match = tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!match || (match[1] || match[2] || match[3]) !== source) return tag;
    const currentWidth = numericImageAttribute(tag, 'width');
    const currentHeight = numericImageAttribute(tag, 'height');
    if (currentWidth && currentHeight) return tag;
    const nextWidth = currentWidth || Math.round(currentHeight * width / height) || width;
    const nextHeight = currentHeight || Math.round(nextWidth * height / width) || height;
    const attrs = `${currentWidth ? '' : ` width="${nextWidth}"`}` +
      `${currentHeight ? '' : ` height="${nextHeight}"`}`;
    const insertAt = tag.endsWith('/>') ? tag.length - 2 : tag.length - 1;
    return tag.slice(0, insertAt) + attrs + tag.slice(insertAt);
  });
}

function numericImageAttribute(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']?(\\d+)["']?`, 'i'));
  const value = Number(match?.[1]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

module.exports = { readImageDimensions, isValidImageDimensions, addAttachmentImageDimensions };
