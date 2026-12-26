import { NextResponse } from "next/server";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { generateVideoScript, VideoScriptRequest } from "@/lib/ai";

const purposes = ["promotional", "educational", "storytelling", "entertainment", "product showcase", "tutorial", "advertisement"];
const tones = ["professional", "casual", "cinematic", "humorous", "emotional", "persuasive", "educational"];
const platforms = ["INSTAGRAM_REELS", "YOUTUBE_SHORTS", "YOUTUBE_VIDEO", "FACEBOOK", "OTHER"];

export async function POST(request: Request) {
  const workspace = await getCurrentWorkspace();
  if (!workspace) return NextResponse.json({ error: "Sign in to generate a video script.", code: "UNAUTHORIZED" }, { status: 401 });
  if (workspace.demoMode) return NextResponse.json({ error: "Video scripts require the configured live AI provider. Switch this workspace to Live mode to generate a script; no demo script was created.", code: "LIVE_MODE_REQUIRED" }, { status: 409 });

  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Provide a valid video brief.", code: "INVALID_INPUT" }, { status: 400 });
    const topic = typeof body.topic === "string" ? body.topic.trim() : "";
    const audience = typeof body.audience === "string" ? body.audience.trim() : "";
    const durationSeconds = Number(body.durationSeconds);
    if (!topic || topic.length > 500) return NextResponse.json({ error: "Enter a topic of up to 500 characters.", code: "INVALID_TOPIC" }, { status: 400 });
    if (!audience || audience.length > 300) return NextResponse.json({ error: "Enter a target audience of up to 300 characters.", code: "INVALID_AUDIENCE" }, { status: 400 });
    if (!purposes.includes(body.purpose)) return NextResponse.json({ error: "Choose a supported video purpose.", code: "INVALID_PURPOSE" }, { status: 400 });
    if (!platforms.includes(body.platform)) return NextResponse.json({ error: "Choose a supported video platform.", code: "INVALID_PLATFORM" }, { status: 400 });
    if (!Number.isInteger(durationSeconds) || durationSeconds < 15 || durationSeconds > 600) return NextResponse.json({ error: "Video duration must be between 15 and 600 seconds.", code: "INVALID_DURATION" }, { status: 400 });
    if (!tones.includes(body.tone)) return NextResponse.json({ error: "Choose a supported script tone.", code: "INVALID_TONE" }, { status: 400 });
    if (typeof body.language !== "string" || !body.language.trim() || body.language.length > 80) return NextResponse.json({ error: "Enter a language up to 80 characters.", code: "INVALID_LANGUAGE" }, { status: 400 });
    if (typeof body.callToAction !== "string" || !body.callToAction.trim() || body.callToAction.length > 500) return NextResponse.json({ error: "Enter a call to action up to 500 characters.", code: "INVALID_CTA" }, { status: 400 });
    if (body.keywords !== undefined && (!Array.isArray(body.keywords) || body.keywords.length > 20 || body.keywords.some((item: unknown) => typeof item !== "string" || item.length > 80))) return NextResponse.json({ error: "Keywords must be up to 20 text items, each no longer than 80 characters.", code: "INVALID_KEYWORDS" }, { status: 400 });
    if (body.regenerate !== undefined && (typeof body.regenerate.section !== "string" || body.regenerate.section.length > 80 || body.regenerate.currentScript === undefined || JSON.stringify(body.regenerate.currentScript).length > 30000 || (body.regenerate.sceneIndex !== undefined && (!Number.isInteger(body.regenerate.sceneIndex) || body.regenerate.sceneIndex < 0 || body.regenerate.sceneIndex > 29)))) return NextResponse.json({ error: "Invalid script section regeneration request.", code: "INVALID_REGENERATION" }, { status: 400 });

    const genRequest: VideoScriptRequest = {
      topic, purpose: body.purpose, audience, platform: body.platform, durationSeconds,
      tone: body.tone, language: body.language.trim(), callToAction: body.callToAction.trim(),
      brandDetails: typeof body.brandDetails === "string" ? body.brandDetails.slice(0, 1500) : undefined,
      keywords: body.keywords?.map((keyword: string) => keyword.trim()),
      instructions: typeof body.instructions === "string" ? body.instructions.slice(0, 1500) : undefined,
      regenerate: body.regenerate,
    };
    const result = await generateVideoScript(genRequest);
    return NextResponse.json({ ...result, request: { ...genRequest, regenerate: undefined } });
  } catch (error: any) {
    const status = typeof error.status === "number"
      ? (error.status === 429 ? 429 : error.status === 401 || error.status === 403 ? error.status : error.status >= 500 ? 503 : 502)
      : 500;
    if (error.name === "AIProviderError") {
      console.error("Video script provider failure", JSON.stringify({ provider: error.provider, model: error.model, endpoint: error.endpoint, status: error.status, code: error.code, attempts: error.attempts, message: error.message }));
      return NextResponse.json({ error: error.message, code: error.code, provider: error.provider, model: error.model, providerStatus: error.status, attempts: error.attempts }, { status });
    }
    console.error("Video script generation failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: error.message || "Video script generation failed.", code: error.code || "VIDEO_SCRIPT_FAILED" }, { status });
  }
}
