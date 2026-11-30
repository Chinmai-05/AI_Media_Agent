import { NextResponse } from "next/server";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { generateContent, resolveWorkspaceAIParams } from "@/lib/ai";
import prisma from "@/lib/db/prisma";

export async function POST(request: Request) {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const { topic } = body;

    if (!topic || typeof topic !== "string" || !topic.trim()) {
      return NextResponse.json(
        { error: "Campaign topic or post subject is required.", code: "INVALID_INPUT" },
        { status: 400 }
      );
    }

    // Server-side authoritative workspace mode
    const wsData = await prisma.workspace.findUnique({
      where: { id: workspace.id },
      include: { businessProfile: true, brandKit: true },
    });

    const aiRequest = resolveWorkspaceAIParams(body, wsData);
    const result = await generateContent(aiRequest);

    // Track usage
    const currentMonth = new Date().toISOString().slice(0, 7);
    await prisma.usageRecord.upsert({
      where: {
        workspaceId_month: {
          workspaceId: workspace.id,
          month: currentMonth,
        },
      },
      create: {
        workspaceId: workspace.id,
        month: currentMonth,
        aiTextGenerations: 1,
      },
      update: {
        aiTextGenerations: { increment: 1 },
      },
    });

    return NextResponse.json({ ...result, mode: aiRequest.mode });
  } catch (err: any) {
    console.error("AI generation API error:", err.message || err);
    return NextResponse.json(
      { error: err.message || "AI generation failed", code: "AI_GENERATION_FAILED" },
      { status: 400 }
    );
  }
}
