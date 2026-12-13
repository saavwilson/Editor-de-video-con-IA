import fs from 'node:fs';
import path from 'node:path';
import { protocol } from 'electron';
import { MEDIA_PROTOCOL_SCHEME, toMediaProtocolUrl } from '../shared/media';

const MAX_CHUNK_BYTES = 1024 * 1024; // 1 MB per HTTP Range slice
const MAX_NON_RANGE_BYTES = 10 * 1024 * 1024; // 10 MB cap for non-Range reads

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/x-m4v',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

const authorizedMediaPaths = new Set<string>();

export function registerMediaProtocolScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true
      }
    }
  ]);
}

export function authorizeMediaPath(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') {
    return null;
  }

  const resolved = path.resolve(rawPath);
  const ext = path.extname(resolved).toLowerCase();
  if (!MIME_BY_EXT[ext]) {
    return null;
  }

  try {
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      return null;
    }
    authorizedMediaPaths.add(resolved);
    return toMediaProtocolUrl(resolved);
  } catch {
    return null;
  }
}

async function readByteSlice(
  filePath: string,
  start: number,
  length: number
): Promise<Uint8Array<ArrayBuffer>> {
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(length);
    let totalRead = 0;
    while (totalRead < length) {
      const { bytesRead } = await fh.read(
        buffer,
        totalRead,
        length - totalRead,
        start + totalRead
      );
      if (bytesRead === 0) {
        break;
      }
      totalRead += bytesRead;
    }
    const out = new Uint8Array(totalRead);
    out.set(buffer.subarray(0, totalRead));
    return out;
  } finally {
    await fh.close();
  }
}

export function registerMediaProtocol(): void {
  protocol.handle(MEDIA_PROTOCOL_SCHEME, async (request) => {
    let targetPath = '';
    try {
      const parsed = new URL(request.url);
      targetPath = parsed.searchParams.get('path') ?? '';
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    if (!targetPath) {
      return new Response('Missing path', { status: 400 });
    }

    const resolved = path.resolve(targetPath);
    if (!authorizedMediaPaths.has(resolved)) {
      return new Response('Forbidden', { status: 403 });
    }

    let fileSize: number;
    try {
      const stat = await fs.promises.stat(resolved);
      if (!stat.isFile()) {
        return new Response('Not found', { status: 404 });
      }
      fileSize = stat.size;
    } catch {
      return new Response('Not found', { status: 404 });
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    const rangeHeader = request.headers.get('range');

    if (fileSize === 0) {
      return new Response(new Uint8Array(0), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Length': '0',
          'Accept-Ranges': 'bytes'
        }
      });
    }

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (!match) {
        return new Response('Range Not Satisfiable', {
          status: 416,
          headers: { 'Content-Range': `bytes */${fileSize}` }
        });
      }

      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const requestedEnd = match[2]
        ? Math.min(Number.parseInt(match[2], 10), fileSize - 1)
        : fileSize - 1;

      if (
        Number.isNaN(start) ||
        Number.isNaN(requestedEnd) ||
        start < 0 ||
        requestedEnd < start ||
        start >= fileSize
      ) {
        return new Response('Range Not Satisfiable', {
          status: 416,
          headers: { 'Content-Range': `bytes */${fileSize}` }
        });
      }

      const end = Math.min(requestedEnd, start + MAX_CHUNK_BYTES - 1);
      const chunkLength = end - start + 1;
      const slice = await readByteSlice(resolved, start, chunkLength);

      return new Response(slice, {
        status: 206,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(slice.byteLength),
          'Content-Range': `bytes ${start}-${start + slice.byteLength - 1}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store'
        }
      });
    }

    if (fileSize > MAX_NON_RANGE_BYTES) {
      const end = Math.min(fileSize - 1, MAX_CHUNK_BYTES - 1);
      const slice = await readByteSlice(resolved, 0, end + 1);
      return new Response(slice, {
        status: 206,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(slice.byteLength),
          'Content-Range': `bytes 0-${slice.byteLength - 1}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store'
        }
      });
    }

    const fullBuffer = await readByteSlice(resolved, 0, fileSize);
    return new Response(fullBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(fullBuffer.byteLength),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      }
    });
  });
}
