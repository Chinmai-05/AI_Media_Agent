import { NextResponse } from "next/server";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { AIProviderError, generateContent, resolveWorkspaceAIParams } from "@/lib/ai";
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
    if (err instanceof AIProviderError) {
      console.error("AI text provider request failed", JSON.stringify({
        provider: err.provider, model: err.model, endpoint: err.endpoint,
        status: err.status, providerCode: err.providerCode, code: err.code,
        attempts: err.attempts, message: err.message,
      }));
      const advice = err.code === "QUOTA_EXHAUSTED"
        ? `Check your ${err.provider} account quota and billing settings. Social.ai did not retry an exhausted quota.`
        : err.status === 429
        ? "The provider rate-limited this request. Social.ai retried it up to three times; wait briefly before trying again."
        : err.status && err.status >= 500
        ? "The provider is temporarily unavailable. Social.ai retried this request up to three times; try again shortly."
        : err.code === "MODEL_UNAVAILABLE" || err.status === 404
        ? `The configured model was not found. Verify ${err.provider === "Groq" ? "GROQ_MODEL" : "AI_TEXT_MODEL"} against the provider's current model list; Social.ai did not change it.`
        : err.status === 401 || err.status === 403
        ? `Check that ${err.provider === "Groq" ? "GROQ_API_KEY" : "AI_TEXT_API_KEY"} is valid and has access to this model.`
        : err.code === "PROVIDER_TIMEOUT" || err.code === "PROVIDER_NETWORK_ERROR"
        ? "Check the server network connection and retry when the provider is reachable."
        : "Check the provider response and server configuration, then try again.";
      const status = err.status === 429 ? 429 : err.status && err.status >= 500 ? 503 : err.status === 401 || err.status === 403 ? err.status : 502;
      return NextResponse.json({
        error: `${err.message}${err.status ? ` (${err.provider} ${err.model}, HTTP ${err.status}, attempt ${err.attempts}/3).` : ""} ${advice}`,
        code: err.code,
        provider: err.provider,
        model: err.model,
        providerStatus: err.status,
        attempts: err.attempts,
        retryable: err.retryable,
      }, { status });
    }
    console.error("AI generation API error:", err.message || err);
    return NextResponse.json(
      { error: err.message || "AI generation failed", code: "AI_GENERATION_FAILED" },
      { status: 500 }
    );
  }
}
