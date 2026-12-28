import { localApi } from "@/lib/request-security";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export const GET = localApi(function GET() {
  return NextResponse.json({ app: "shengyu", ready: true });
});

