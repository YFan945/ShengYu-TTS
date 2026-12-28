import { localApi } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { checkpointWal } from "@/lib/db";
import { purgeExpired, workspaceStats } from "@/lib/workspace";
export const runtime = "nodejs";
export const GET = localApi(async function GET() {
  await purgeExpired();
  checkpointWal();
  return NextResponse.json(await workspaceStats());
});
