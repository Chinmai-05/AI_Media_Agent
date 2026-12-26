import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(), getCurrentWorkspace: vi.fn(),
  prisma: { videoScriptDraft: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() } },
}));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: mocks.getCurrentUser, getCurrentWorkspace: mocks.getCurrentWorkspace }));
vi.mock("@/lib/db/prisma", () => ({ default: mocks.prisma }));

import { GET as listDrafts, POST as createDraft } from "@/app/api/video-scripts/route";
import { GET as getDraft, PATCH as updateDraft, DELETE as deleteDraft } from "@/app/api/video-scripts/[id]/route";
import { createDefaultMotionProject } from "@/lib/ai/motion-graphics";

const script = {
  videoTitle: "Launch story", hook: "A better way to move", scenes: [{ sceneNumber: 1, startSeconds: 0, endSeconds: 10, durationSeconds: 10, visualDirection: "Street scene", cameraDirection: "Tracking shot", dialogue: "Go farther.", onScreenText: "Move well", transition: "Cut" }],
  completeVoiceOver: "Go farther.", callToAction: "Shop now", caption: "Move well every day", hashtags: ["#Move"],
};
const brief = { topic: "Launch", purpose: "promotional", audience: "Runners", platform: "INSTAGRAM_REELS", durationSeconds: 30, tone: "casual", language: "English", callToAction: "Shop now", brandDetails: "", keywords: [], instructions: "" };
const saved = { id: "draft-1", workspaceId: "workspace-1", createdById: "user-1", title: script.videoTitle, platform: brief.platform, durationSeconds: 30, language: "English", tone: "casual", topic: "Launch", briefJson: JSON.stringify({ purpose: "promotional", audience: "Runners", brandDetails: "", keywords: [], instructions: "" }), scriptJson: JSON.stringify(script), caption: script.caption, hashtags: "#Move", idempotencyKey: "save-key", createdAt: new Date(), updatedAt: new Date() };

describe("video script draft API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.getCurrentWorkspace.mockResolvedValue({ id: "workspace-1", currentUserRole: "OWNER" });
  });

  it("creates, reloads, and updates a persistent workspace draft", async () => {
    mocks.prisma.videoScriptDraft.findUnique.mockResolvedValue(null);
    mocks.prisma.videoScriptDraft.create.mockResolvedValue(saved);
    const createResponse = await createDraft(new Request("http://localhost/api/video-scripts", { method: "POST", body: JSON.stringify({ ...brief, script, idempotencyKey: "save-key" }) }));
    expect(createResponse.status).toBe(201);
    expect(mocks.prisma.videoScriptDraft.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ workspaceId: "workspace-1", createdById: "user-1", contentType: "video_script", scriptJson: JSON.stringify(script) }) }));

    mocks.prisma.videoScriptDraft.findMany.mockResolvedValue([saved]);
    const listResponse = await listDrafts();
    expect((await listResponse.json()).drafts[0]).toMatchObject({ script, brief: expect.objectContaining({ purpose: "promotional" }) });

    mocks.prisma.videoScriptDraft.findFirst.mockResolvedValue(saved);
    mocks.prisma.videoScriptDraft.update.mockResolvedValue({ ...saved, title: "Updated title", scriptJson: JSON.stringify({ ...script, videoTitle: "Updated title" }) });
    const updateResponse = await updateDraft(new Request("http://localhost/api/video-scripts/draft-1", { method: "PATCH", body: JSON.stringify({ script: { ...script, videoTitle: "Updated title" }, brief }) }), { params: { id: "draft-1" } });
    expect(updateResponse.status).toBe(200);
    expect(mocks.prisma.videoScriptDraft.update).toHaveBeenCalledTimes(1);
  });

  it("returns the existing draft for duplicate save keys instead of creating a second record", async () => {
    mocks.prisma.videoScriptDraft.findUnique.mockResolvedValue(saved);
    const response = await createDraft(new Request("http://localhost/api/video-scripts", { method: "POST", body: JSON.stringify({ ...brief, script, idempotencyKey: "save-key" }) }));
    expect(response.status).toBe(200);
    expect((await response.json()).reused).toBe(true);
    expect(mocks.prisma.videoScriptDraft.create).not.toHaveBeenCalled();
  });

  it("requires authentication and keeps IDs scoped to the current workspace", async () => {
    mocks.getCurrentWorkspace.mockResolvedValueOnce(null);
    const createResponse = await createDraft(new Request("http://localhost/api/video-scripts", { method: "POST", body: JSON.stringify({ ...brief, script }) }));
    expect(createResponse.status).toBe(401);
    mocks.prisma.videoScriptDraft.findFirst.mockResolvedValue(null);
    const missingRead = await getDraft(new Request("http://localhost/api/video-scripts/other"), { params: { id: "other" } });
    expect(missingRead.status).toBe(404);
    const missingDelete = await deleteDraft(new Request("http://localhost/api/video-scripts/other", { method: "DELETE" }), { params: { id: "other" } });
    expect(missingDelete.status).toBe(404);
  });

  it("prevents viewer role from creating drafts", async () => {
    mocks.getCurrentWorkspace.mockResolvedValue({ id: "workspace-1", currentUserRole: "VIEWER" });
    const response = await createDraft(new Request("http://localhost/api/video-scripts", { method: "POST", body: JSON.stringify({ ...brief, script }) }));
    expect(response.status).toBe(403);
  });

  it("persists and reloads motion graphics settings and subtitles in the existing draft brief", async () => {
    const motionGraphicsProject = createDefaultMotionProject(script as any, brief.durationSeconds);
    motionGraphicsProject.settings.format = "vertical";
    motionGraphicsProject.settings.preset = "cinematic";
    motionGraphicsProject.subtitles = [{ id: "sub-1", startSeconds: 1, endSeconds: 3, text: "Go farther.", sceneNumber: 1, animationPreset: "fade" }];
    mocks.prisma.videoScriptDraft.findUnique.mockResolvedValue(null);
    mocks.prisma.videoScriptDraft.create.mockImplementation(async ({ data }: any) => ({ ...saved, briefJson: data.briefJson }));
    const response = await createDraft(new Request("http://localhost/api/video-scripts", {
      method: "POST", body: JSON.stringify({ ...brief, script, motionGraphicsProject, idempotencyKey: "motion-save" }),
    }));
    expect(response.status).toBe(201);
    expect((await response.json()).draft.brief.motionGraphicsProject).toEqual(motionGraphicsProject);

    const row = { ...saved, briefJson: JSON.stringify({ purpose: brief.purpose, audience: brief.audience, brandDetails: "", keywords: [], instructions: "", motionGraphicsProject }) };
    const updatedMotionProject = { ...motionGraphicsProject, settings: { ...motionGraphicsProject.settings, preset: "glitch" as const } };
    mocks.prisma.videoScriptDraft.findFirst.mockResolvedValue(row);
    mocks.prisma.videoScriptDraft.update.mockImplementation(async ({ data }: any) => ({ ...row, ...data }));
    const updateResponse = await updateDraft(new Request("http://localhost/api/video-scripts/draft-1", {
      method: "PATCH", body: JSON.stringify({ script, brief: { ...brief, motionGraphicsProject: updatedMotionProject } }),
    }), { params: { id: "draft-1" } });
    expect(updateResponse.status).toBe(200);
    expect(JSON.parse(mocks.prisma.videoScriptDraft.update.mock.calls[0][0].data.briefJson).motionGraphicsProject).toEqual(updatedMotionProject);

    const updatedRow = { ...row, briefJson: mocks.prisma.videoScriptDraft.update.mock.calls[0][0].data.briefJson };
    mocks.prisma.videoScriptDraft.findFirst.mockResolvedValue(updatedRow);
    const reopened = await getDraft(new Request("http://localhost/api/video-scripts/draft-1"), { params: { id: "draft-1" } });
    expect((await reopened.json()).draft.brief.motionGraphicsProject).toEqual(updatedMotionProject);
  });

  it("rejects invalid motion project data on the server", async () => {
    mocks.prisma.videoScriptDraft.findUnique.mockResolvedValue(null);
    const invalidProject = createDefaultMotionProject(script as any, brief.durationSeconds);
    invalidProject.settings.frameRate = 29 as 24;
    const response = await createDraft(new Request("http://localhost/api/video-scripts", {
      method: "POST", body: JSON.stringify({ ...brief, script, motionGraphicsProject: invalidProject }),
    }));
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("INVALID_MOTION_PROJECT");
    expect(mocks.prisma.videoScriptDraft.create).not.toHaveBeenCalled();
  });
});
