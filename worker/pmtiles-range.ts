import { validateShardManifest } from './shard-manifest';
import type { ShardEntry, ShardManifest } from './shard-manifest';

export type AssetsFetcher = {
  fetch(input: Request | URL | string): Promise<Response>;
};

export type ByteRange = {
  start: number;
  end: number;
};

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const NO_STORE_CACHE_CONTROL = 'no-store';
const LOGICAL_PMTILES_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}\.pmtiles$/;

export function isLogicalPmtilesFilename(filename: string): boolean {
  return LOGICAL_PMTILES_PATTERN.test(filename);
}

/** 組合允許用戶端傳送與讀取 Range 標頭的 CORS 標頭。 */
export function applyPmtilesCorsHeaders(headers: Headers): Headers {
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Range');
  headers.set('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Length, Content-Range, ETag');
  return headers;
}

/** 建立錯誤回應（永不使用 immutable 快取）。 */
export function pmtilesErrorResponse(status: number, totalLength?: number): Response {
  const headers = applyPmtilesCorsHeaders(new Headers({
    'Cache-Control': NO_STORE_CACHE_CONTROL,
  }));
  if (status === 416 && totalLength !== undefined) {
    headers.set('Content-Range', `bytes */${totalLength}`);
  }
  return new Response(null, { status, headers });
}

/** 解析單段 HTTP Range 標頭，多段、語法無效或無法滿足者一律回傳 null。 */
export function parseSingleByteRange(rangeHeader: string, totalLength: number): ByteRange | null {
  if (!Number.isInteger(totalLength) || totalLength <= 0) return null;
  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    const start = Math.max(0, totalLength - suffix);
    return { start, end: totalLength - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalLength) return null;

  if (!rawEnd) {
    return { start, end: totalLength - 1 };
  }

  const parsedEnd = Number(rawEnd);
  if (!Number.isSafeInteger(parsedEnd) || parsedEnd < start) return null;
  const end = Math.min(parsedEnd, totalLength - 1);
  return { start, end };
}

/** 挑出涵蓋邏輯範圍 [start, end] 所需讀取的有序分片與各自的分片內位元組區間。 */
export function selectShardSlices(manifest: ShardManifest, range: ByteRange): {
  shard: ShardEntry;
  localStart: number;
  localEnd: number;
}[] {
  const slices: { shard: ShardEntry; localStart: number; localEnd: number }[] = [];
  for (const shard of manifest.shards) {
    const shardEnd = shard.offset + shard.length - 1;
    if (shardEnd < range.start || shard.offset > range.end) continue;
    const localStart = Math.max(range.start, shard.offset) - shard.offset;
    const localEnd = Math.min(range.end, shardEnd) - shard.offset;
    slices.push({ shard, localStart, localEnd });
  }
  return slices;
}

/** 從單一分片回應串流中精準取出 [localStart, localEnd] 區間位元組。 */
async function pipeShardSlice(
  response: Response,
  localStart: number,
  localEnd: number,
  controller: ReadableStreamDefaultController<Uint8Array>,
): Promise<void> {
  const body = response.body;
  if (!body) throw new Error('分片回應缺少內容串流。');

  const reader = body.getReader();
  let position = 0;
  let emitted = 0;
  const targetLength = localEnd - localStart + 1;

  try {
    while (emitted < targetLength) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const chunkStart = position;
      const chunkEnd = position + value.byteLength - 1;
      position += value.byteLength;

      if (chunkEnd < localStart) continue;
      if (chunkStart > localEnd) break;

      const sliceFrom = Math.max(0, localStart - chunkStart);
      const sliceTo = Math.min(value.byteLength, localEnd - chunkStart + 1);
      const piece = sliceFrom === 0 && sliceTo === value.byteLength
        ? value
        : value.subarray(sliceFrom, sliceTo);
      controller.enqueue(piece);
      emitted += piece.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  if (emitted !== targetLength) {
    throw new Error(`分片實際讀取長度 ${emitted} 與預期 ${targetLength} 不符。`);
  }
}

/** 處理同版邏輯 PMTiles 路徑的單片／跨片 Range（含 GET 與 HEAD）。 */
export async function serveLogicalPmtiles(
  assets: AssetsFetcher,
  releaseId: string,
  filename: string,
  rangeHeader: string | undefined,
  method: string,
): Promise<Response> {
  if (!isLogicalPmtilesFilename(filename)) {
    return pmtilesErrorResponse(404);
  }

  let manifestResponse: Response;
  try {
    manifestResponse = await assets.fetch(
      new Request(`https://assets.local/data/${releaseId}/${filename}.shards.json`),
    );
  } catch {
    return pmtilesErrorResponse(503);
  }

  if (manifestResponse.status === 404) return pmtilesErrorResponse(404);
  if (!manifestResponse.ok) return pmtilesErrorResponse(503);

  let manifestJson: unknown;
  try {
    manifestJson = await manifestResponse.json();
  } catch {
    return pmtilesErrorResponse(503);
  }

  const manifest = validateShardManifest(manifestJson, releaseId, filename);
  if (!manifest) return pmtilesErrorResponse(503);

  const isRangeRequest = rangeHeader !== undefined;
  let range: ByteRange;
  if (isRangeRequest) {
    const parsed = parseSingleByteRange(rangeHeader, manifest.totalLength);
    if (!parsed) return pmtilesErrorResponse(416, manifest.totalLength);
    range = parsed;
  } else {
    range = { start: 0, end: manifest.totalLength - 1 };
  }

  const contentLength = range.end - range.start + 1;
  const headers = applyPmtilesCorsHeaders(new Headers({
    'Accept-Ranges': 'bytes',
    'Cache-Control': IMMUTABLE_CACHE_CONTROL,
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(contentLength),
    'X-Content-Type-Options': 'nosniff',
    ETag: `"sha256-${manifest.sha256}"`,
  }));

  if (isRangeRequest) {
    headers.set('Content-Range', `bytes ${range.start}-${range.end}/${manifest.totalLength}`);
  }

  const status = isRangeRequest ? 206 : 200;
  if (method.toUpperCase() === 'HEAD') {
    return new Response(null, { status, headers });
  }

  const slices = selectShardSlices(manifest, range);
  if (slices.length === 0) return pmtilesErrorResponse(416, manifest.totalLength);

  // 先對所需分片發起 ASSETS 讀取，確保任一分片缺失或失敗時能在送出 206/200 前正確回 503
  const fetchedSlices: { response: Response; localStart: number; localEnd: number }[] = [];
  for (const slice of slices) {
    let shardResp: Response;
    try {
      shardResp = await assets.fetch(
        new Request(`https://assets.local/data/${releaseId}/${slice.shard.filename}`),
      );
    } catch {
      for (const prev of fetchedSlices) {
        await prev.response.body?.cancel().catch(() => {});
      }
      return pmtilesErrorResponse(503);
    }
    if (!shardResp.ok) {
      await shardResp.body?.cancel().catch(() => {});
      for (const prev of fetchedSlices) {
        await prev.response.body?.cancel().catch(() => {});
      }
      return pmtilesErrorResponse(503);
    }
    fetchedSlices.push({ response: shardResp, localStart: slice.localStart, localEnd: slice.localEnd });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const item of fetchedSlices) {
          await pipeShardSlice(item.response, item.localStart, item.localEnd, controller);
        }
        controller.close();
      } catch (error) {
        for (const item of fetchedSlices) {
          await item.response.body?.cancel().catch(() => {});
        }
        controller.error(error);
      }
    },
    async cancel() {
      for (const item of fetchedSlices) {
        await item.response.body?.cancel().catch(() => {});
      }
    },
  });

  const FixedLengthStreamCtor = (globalThis as {
    FixedLengthStream?: new (expectedLength: number) => TransformStream<Uint8Array, Uint8Array>;
  }).FixedLengthStream;
  const outputBody = FixedLengthStreamCtor
    ? stream.pipeThrough(new FixedLengthStreamCtor(contentLength))
    : stream;

  return new Response(outputBody, { status, headers });
}
