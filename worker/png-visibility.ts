/**
 * PNG 可見內容判斷（Worker 內以 DecompressionStream 解壓，不依賴任何套件）。
 * 供 WMS 健康檢查與圖磚快取 TTL 共用。
 */

export type PngVisibility =
  /** 至少有一個非零像素位元組。 */
  | 'visible'
  /** 已確認整張全透明。 */
  | 'blank'
  /** 不是 PNG，或資料損毀。 */
  | 'invalid'
  /** 是 PNG 但非 RGBA8，無法逐位元判斷。 */
  | 'unsupported';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function pngVisibility(bytes: Uint8Array): Promise<PngVisibility> {
  if (bytes.length < 33 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) return 'invalid';
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat: Uint8Array[] = [];
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8);
      bitDepth = bytes[offset + 8 + 8];
      colorType = bytes[offset + 8 + 9];
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (width === 0 || idat.length === 0) return 'invalid';
  if (colorType !== 6 || bitDepth !== 8) return 'unsupported';

  const merged = new Uint8Array(idat.reduce((sum, part) => sum + part.length, 0));
  let cursor = 0;
  for (const part of idat) {
    merged.set(part, cursor);
    cursor += part.length;
  }
  let raw: Uint8Array;
  try {
    raw = await inflate(merged);
  } catch {
    return 'invalid';
  }
  const stride = 1 + width * 4;
  for (let i = 0; i < raw.length; i += 1) {
    if (i % stride !== 0 && raw[i] !== 0) return 'visible';
  }
  return 'blank';
}
