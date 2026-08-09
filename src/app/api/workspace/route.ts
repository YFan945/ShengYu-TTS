import { NextResponse } from "next/server";
import { purgeExpired, workspaceStats } from "@/lib/workspace";
export const runtime = "nodejs";
export async function GET() { await purgeExpired(); return NextResponse.json(await workspaceStats()); }
