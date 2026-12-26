import { NextResponse } from "next/server";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import prisma from "@/lib/db/prisma";
import { validateMotionProject, type MotionGraphicsProject } from "@/lib/ai/motion-graphics";

function parseScript(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const script = value as any;
  if (typeof script.videoTitle !== "string" || !Array.isArray(script.scenes) || !script.scenes.length
      || typeof script.completeVoiceOver !== "string" || typeof script.callToAction !== "string"
      || typeof script.caption !== "string" || !Array.isArray(script.hashtags)) return null;
  if (!script.scenes.every((scene: any) => scene && Number.isFinite(scene.startSeconds) && Number.isFinite(scene.endSeconds)
      && Number.isFinite(scene.durationSeconds) && ["visualDirection", "cameraDirection", "dialogue", "onScreenText", "transition"].every((key) => typeof scene[key] === "string"))) return null;
  return script;
}

export async function GET() {
  const workspace = await getCurrentWorkspace();
  if (!workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const drafts = await prisma.videoScriptDraft.findMany({ where: { workspaceId: workspace.id }, orderBy: { updatedAt: "desc" } });
  return NextResponse.json({ drafts: drafts.map((draft) => ({ ...draft, script: JSON.parse(draft.scriptJson), brief: JSON.parse(draft.briefJson) })) });
}

export async function POST(request: Request) {
  const [user, workspace] = await Promise.all([getCurrentUser(), getCurrentWorkspace()]);
  if (!user || !workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (workspace.currentUserRole === "VIEWER") return NextResponse.json({ error: "Your workspace role cannot create drafts." }, { status: 403 });
  let idempotencyKey: string | undefined;
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Provide a valid video script draft." }, { status: 400 });
    const script = parseScript(body.script);
    if (!script) return NextResponse.json({ error: "The video script is incomplete or invalid." }, { status: 400 });
    const motionGraphicsProject = body.motionGraphicsProject;
    if (motionGraphicsProject !== undefined) {
      if (!motionGraphicsProject || typeof motionGraphicsProject !== "object" || Array.isArray(motionGraphicsProject)) return NextResponse.json({ error: "The motion graphics project is invalid." }, { status: 400 });
      const motionErrors = validateMotionProject(script, motionGraphicsProject as MotionGraphicsProject);
      if (motionErrors.length) return NextResponse.json({ error: motionErrors.join(" "), code: "INVALID_MOTION_PROJECT" }, { status: 400 });
    }
    const durationSeconds = Number(body.durationSeconds);
    if (!Number.isInteger(durationSeconds) || durationSeconds < 15 || durationSeconds > 600) return NextResponse.json({ error: "Duration must be between 15 and 600 seconds." }, { status: 400 });
    if (typeof body.topic !== "string" || !body.topic.trim() || typeof body.platform !== "string" || typeof body.language !== "string" || typeof body.tone !== "string" || typeof body.purpose !== "string" || typeof body.audience !== "string" || typeof body.callToAction !== "string") {
      return NextResponse.json({ error: "The complete video brief is required to save this draft." }, { status: 400 });
    }
    idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.slice(0, 80) : undefined;
    if (idempotencyKey) {
      const existing = await prisma.videoScriptDraft.findUnique({ where: { idempotencyKey } });
      if (existing && existing.workspaceId === workspace.id) return NextResponse.json({ draft: { ...existing, script: JSON.parse(existing.scriptJson), brief: JSON.parse(existing.briefJson) }, reused: true });
    }
    const draft = await prisma.videoScriptDraft.create({
      data: {
        workspaceId: workspace.id, createdById: user.id, contentType: "video_script", title: script.videoTitle.trim().slice(0, 200),
        platform: body.platform, durationSeconds, language: body.language.slice(0, 80), tone: body.tone.slice(0, 80),
        topic: body.topic.trim().slice(0, 500), briefJson: JSON.stringify({ purpose: body.purpose, audience: body.audience, brandDetails: body.brandDetails || "", keywords: body.keywords || [], instructions: body.instructions || "", ...(motionGraphicsProject ? { motionGraphicsProject } : {}) }), scriptJson: JSON.stringify(script), caption: script.caption,
        hashtags: script.hashtags.join(" "), idempotencyKey,
      },
    });
    return NextResponse.json({ draft: { ...draft, script, brief: JSON.parse(draft.briefJson) } }, { status: 201 });
  } catch (error: any) {
    if (error?.code === "P2002" && idempotencyKey) {
      const existing = await prisma.videoScriptDraft.findUnique({ where: { idempotencyKey } });
      if (existing?.workspaceId === workspace.id) return NextResponse.json({ draft: { ...existing, script: JSON.parse(existing.scriptJson), brief: JSON.parse(existing.briefJson) }, reused: true });
    }
    console.error("Video script draft save failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Could not save the video script draft." }, { status: 500 });
  }
}
