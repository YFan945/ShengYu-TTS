import { NextResponse } from "next/server";
import { getGeneration } from "@/lib/generation-store";
import { audioContentType, readDataFile } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getGeneration(id);
  if (!row?.audioPath) return NextResponse.json({ error: "音频不存在" }, { status: 404 });
  const bytes = await readDataFile(row.audioPath);
  const fileFormat = row.audioPath.endsWith(".mp3") ? "mp3" : "wav";
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": audioContentType(fileFormat),
      "Content-Length": String(bytes.length),
      "Content-Disposition": `inline; filename="mimo-${id}.${fileFormat}"`,
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}

