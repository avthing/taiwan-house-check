import type { R2Bucket, R2ObjectBody, R2Range } from '@cloudflare/workers-types';

function parseRange(value: string): R2Range | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match) return null;
  const [, start, end] = match;
  // R2 物件大小遠小於此上界，先截斷可避免長度計算溢位。
  const maximum = Number.MAX_SAFE_INTEGER - 1;
  if (!start) {
    const suffix = Math.min(Number(end), maximum);
    return suffix > 0 ? { suffix } : null;
  }
  const offset = Math.min(Number(start), maximum);
  if (!end) return { offset };
  const last = Math.min(Number(end), maximum);
  return last >= offset ? { offset, length: last - offset + 1 } : null;
}

function unsatisfiable(size?: number): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (size !== undefined) headers.set('Content-Range', `bytes */${size}`);
  return new Response(null, { status: 416, headers });
}

export async function serveObject(
  bucket: Pick<R2Bucket, 'get'>, releaseId: string, filename: string, rangeHeader: string | undefined,
): Promise<Response> {
  const range = rangeHeader === undefined ? undefined : parseRange(rangeHeader);
  if (range === null) return unsatisfiable();

  let object: R2ObjectBody | null;
  try {
    const key = `releases/${releaseId}/${filename}`;
    object = await bucket.get(key, range ? { range } : undefined);
  } catch (error) {
    // R2 無法滿足範圍時不附物件大小，遵守每次請求最多讀一次的上限。
    if (range && error instanceof Error && error.message.endsWith('(10039)')) return unsatisfiable();
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!object) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'Content-Type': filename.endsWith('.pmtiles') ? 'application/octet-stream'
      : filename.endsWith('.geojson') ? 'application/geo+json' : 'application/json',
    'X-Content-Type-Options': 'nosniff',
    ETag: object.httpEtag,
  });
  const body = object.body as ReadableStream<Uint8Array>;
  if (!range) {
    headers.set('Content-Length', String(object.size));
    return new Response(body, { headers });
  }

  const offset = 'suffix' in range ? Math.max(0, object.size - range.suffix) : (range.offset ?? 0);
  const maximumLength = 'length' in range ? range.length ?? object.size : object.size;
  const length = Math.min(maximumLength, object.size - offset);
  if (length <= 0) {
    await body.cancel();
    return unsatisfiable(object.size);
  }
  headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
  headers.set('Content-Length', String(length));
  return new Response(body, { status: 206, headers });
}
