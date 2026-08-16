import { NextResponse } from "next/server";
import { checkpointWal } from "@/lib/db";
import { purgeExpired, workspaceStats } from "@/lib/workspace";
export const runtime = "nodejs";
export async function GET() { await purgeExpired(); checkpointWal(); return NextResponse.json(await workspaceStats()); }
