import "server-only";

import { createReadStream } from "node:fs";
import { lstat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { resolveDataPath } from "@/lib/storage";

export type AudioResponseOptions = {
  contentType: string;
  cacheControl: string;
  contentDisposition?: string;
  notFoundMessage?: string;
};

function buildBaseHeaders(options: AudioResponseOptions): Record<string, string> {
  const baseHeaders: Record<string, string> = {
    "Content-Type": options.contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": options.cacheControl,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  if (options.contentDisposition) {
    baseHeaders["Content-Disposition"] = options.contentDisposition;
  }
  return baseHeaders;
}

function parseByteRange(rangeHeader: string | null, total: number): { status: 200 } | { status: 416 } | { status: 206; start: number; end: number } {
  if (!rangeHeader || !rangeHeader.startsWith("bytes=")) return { status: 200 };
  const spec = rangeHeader.slice(6).split(",")[0]?.trim() || "";
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || (!match[1] && !match[2])) return { status: 416 };

  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return { status: 416 };
    start = Math.max(total - suffix, 0);
    end = total - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || start > end) {
    return { status: 416 };
  }
  return { status: 206, start, end };
}

export function createRangeAudioResponse(
  request: Request,
  bytes: Uint8Array,
  options: AudioResponseOptions,
): Response {
  const total = bytes.byteLength;
  const baseHeaders = buildBaseHeaders(options);
  const parsed = parseByteRange(request.headers.get("range"), total);
  if (parsed.status === 200) {
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: { ...baseHeaders, "Content-Length": String(total) },
    });
  }
  if (parsed.status === 416) {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
    });
  }
  const chunk = bytes.subarray(parsed.start, parsed.end + 1);
  return new Response(new Uint8Array(chunk), {
    status: 206,
    headers: {
      ...baseHeaders,
      "Content-Length": String(chunk.byteLength),
      "Content-Range": `bytes ${parsed.start}-${parsed.end}/${total}`,
    },
  });
}

export async function serveDataAudio(
  request: Request,
  relativePath: string | null,
  options: AudioResponseOptions,
): Promise<Response> {
  if (!relativePath) {
    return NextResponse.json({ error: options.notFoundMessage || "音频不存在" }, { status: 404 });
  }
  try {
    const absolute = resolveDataPath(relativePath);
    const info = await lstat(/*turbopackIgnore: true*/ absolute);
    if (info.isSymbolicLink() || !info.isFile()) {
      return NextResponse.json({ error: options.notFoundMessage || "音频文件无效" }, { status: 404 });
    }
    const total = info.size;
    const baseHeaders = buildBaseHeaders(options);
    const parsed = parseByteRange(request.headers.get("range"), total);
    if (parsed.status === 416) {
      return new Response(null, {
        status: 416,
        headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
      });
    }
    if (parsed.status === 206) {
      const length = parsed.end - parsed.start + 1;
      const stream = Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ absolute, { start: parsed.start, end: parsed.end })) as ReadableStream;
      return new Response(stream, {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Length": String(length),
          "Content-Range": `bytes ${parsed.start}-${parsed.end}/${total}`,
        },
      });
    }
    const stream = Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ absolute)) as ReadableStream;
    return new Response(stream, {
      status: 200,
      headers: { ...baseHeaders, "Content-Length": String(total) },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return NextResponse.json({ error: options.notFoundMessage || "音频文件已缺失" }, { status: 404 });
    }
    throw error;
  }
}
