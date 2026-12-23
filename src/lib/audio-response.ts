import "server-only";

import { NextResponse } from "next/server";
import { readDataFile } from "@/lib/storage";

export type AudioResponseOptions = {
  contentType: string;
  cacheControl: string;
  contentDisposition?: string;
  notFoundMessage?: string;
};

export function createRangeAudioResponse(
  request: Request,
  bytes: Uint8Array,
  options: AudioResponseOptions,
): Response {
  const total = bytes.byteLength;
  const baseHeaders: Record<string, string> = {
    "Content-Type": options.contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": options.cacheControl,
  };
  if (options.contentDisposition) {
    baseHeaders["Content-Disposition"] = options.contentDisposition;
  }

  const rangeHeader = request.headers.get("range");
  if (!rangeHeader || !rangeHeader.startsWith("bytes=")) {
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Length": String(total),
      },
    });
  }

  const spec = rangeHeader.slice(6).split(",")[0]?.trim() || "";
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || (!match[1] && !match[2])) {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
    });
  }

  let start: number;
  let end: number;
  if (!match[1]) {
    // Suffix byte range: bytes=-500
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) {
      return new Response(null, {
        status: 416,
        headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
      });
    }
    start = Math.max(total - suffix, 0);
    end = total - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || start > end) {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
    });
  }

  const chunk = bytes.subarray(start, end + 1);
  return new Response(new Uint8Array(chunk), {
    status: 206,
    headers: {
      ...baseHeaders,
      "Content-Length": String(chunk.byteLength),
      "Content-Range": `bytes ${start}-${end}/${total}`,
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
    const bytes = await readDataFile(relativePath);
    return createRangeAudioResponse(request, bytes, options);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return NextResponse.json({ error: options.notFoundMessage || "音频文件已缺失" }, { status: 404 });
    }
    throw error;
  }
}
