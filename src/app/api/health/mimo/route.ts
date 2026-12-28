import { localApi } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { checkMimoHealth } from "@/lib/mimo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = localApi(async function GET() {
  return NextResponse.json(await checkMimoHealth());
});

