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

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const workspace = await getCurrentWorkspace();
  if (!workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const draft = await prisma.videoScriptDraft.findFirst({ where: { id: params.id, workspaceId: workspace.id } });
  if (!draft) return NextResponse.json({ error: "Video script draft not found." }, { status: 404 });
  return NextResponse.json({ draft: { ...draft, script: JSON.parse(draft.scriptJson), brief: JSON.parse(draft.briefJson) } });
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const [user, workspace] = await Promise.all([getCurrentUser(), getCurrentWorkspace()]);
  if (!user || !workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Provide a valid video script draft." }, { status: 400 });
    const script = parseScript(body.script);
    if (!script) return NextResponse.json({ error: "The video script is incomplete or invalid." }, { status: 400 });
    const existing = await prisma.videoScriptDraft.findFirst({ where: { id: params.id, workspaceId: workspace.id } });
    if (!existing) return NextResponse.json({ error: "Video script draft not found." }, { status: 404 });
    if (workspace.currentUserRole === "VIEWER") return NextResponse.json({ error: "Your workspace role cannot edit drafts." }, { status: 403 });
    if (existing.createdById !== user.id && !["OWNER", "ADMIN"].includes(workspace.currentUserRole)) return NextResponse.json({ error: "Only the draft creator or a workspace owner/admin can edit this script." }, { status: 403 });
    const brief = body.brief && typeof body.brief === "object" ? body.brief : null;
    if (brief && (typeof brief.topic !== "string" || typeof brief.platform !== "string" || typeof brief.language !== "string" || typeof brief.tone !== "string" || !Number.isInteger(Number(brief.durationSeconds)))) {
      return NextResponse.json({ error: "Invalid draft brief." }, { status: 400 });
    }
    const motionGraphicsProject = brief?.motionGraphicsProject;
    if (motionGraphicsProject !== undefined) {
      if (!motionGraphicsProject || typeof motionGraphicsProject !== "object" || Array.isArray(motionGraphicsProject)) return NextResponse.json({ error: "The motion graphics project is invalid." }, { status: 400 });
      const motionErrors = validateMotionProject(script, motionGraphicsProject as MotionGraphicsProject);
      if (motionErrors.length) return NextResponse.json({ error: motionErrors.join(" "), code: "INVALID_MOTION_PROJECT" }, { status: 400 });
    }
    const updated = await prisma.videoScriptDraft.update({
      where: { id: existing.id },
      data: {
        title: script.videoTitle.trim().slice(0, 200), scriptJson: JSON.stringify(script), caption: script.caption, hashtags: script.hashtags.join(" "),
        ...(brief ? { topic: brief.topic.slice(0, 500), platform: brief.platform, durationSeconds: Number(brief.durationSeconds), language: brief.language.slice(0, 80), tone: brief.tone.slice(0, 80), briefJson: JSON.stringify({ purpose: brief.purpose, audience: brief.audience, brandDetails: brief.brandDetails || "", keywords: brief.keywords || [], instructions: brief.instructions || "", ...(motionGraphicsProject ? { motionGraphicsProject } : {}) }) } : {}),
      },
    });
    return NextResponse.json({ draft: { ...updated, script, brief: brief || JSON.parse(existing.briefJson) } });
  } catch (error) {
    console.error("Video script update failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Could not update the video script draft." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const [user, workspace] = await Promise.all([getCurrentUser(), getCurrentWorkspace()]);
  if (!user || !workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const existing = await prisma.videoScriptDraft.findFirst({ where: { id: params.id, workspaceId: workspace.id } });
  if (!existing) return NextResponse.json({ error: "Video script draft not found." }, { status: 404 });
  if (workspace.currentUserRole === "VIEWER") return NextResponse.json({ error: "Your workspace role cannot delete drafts." }, { status: 403 });
  if (existing.createdById !== user.id && !["OWNER", "ADMIN"].includes(workspace.currentUserRole)) return NextResponse.json({ error: "Only the draft creator or a workspace owner/admin can delete this script." }, { status: 403 });
  await prisma.videoScriptDraft.delete({ where: { id: existing.id } });
  return NextResponse.json({ success: true });
}
