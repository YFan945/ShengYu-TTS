import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { projects } from "@/lib/db/schema";

export const runtime = "nodejs";

const createSchema = z.object({ title: z.string().trim().min(1).max(120).default("未命名作品") });

export async function GET() {
  return NextResponse.json(await db.select().from(projects).orderBy(desc(projects.updatedAt)));
}

export async function POST(request: Request) {
  const parsed = createSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "项目名称无效" }, { status: 400 });
  const now = Date.now();
  const project = { id: crypto.randomUUID(), title: parsed.data.title, script: "", defaultMode: "preset", createdAt: now, updatedAt: now };
  await db.insert(projects).values(project);
  return NextResponse.json(project, { status: 201 });
}

