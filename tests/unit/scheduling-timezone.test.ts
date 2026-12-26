import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
  default: {
    workspace: { findUnique: vi.fn() },
    post: { findMany: vi.fn(), update: vi.fn() },
    scheduledJob: { findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    postVariant: { update: vi.fn(), updateMany: vi.fn() },
    publishingAttempt: { create: vi.fn(), findFirst: vi.fn() },
    notification: { create: vi.fn() },
    activityLog: { create: vi.fn() },
  },
}));
vi.mock("@/lib/publishing", () => ({ publishToPlatform: vi.fn(), validatePublishRequest: vi.fn() }));

import prisma from "@/lib/db/prisma";
import { calculateNextAvailableSlot, parseScheduleDateTime, processDueJobs, recoverStaleJobs } from "@/lib/scheduling/queue";
import { publishToPlatform } from "@/lib/publishing";

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("workspace timezone scheduling", () => {
  it("parses local schedule input in the workspace timezone", () => {
    expect(parseScheduleDateTime("2026-01-12T09:00", "Asia/Kolkata"))
      .toEqual(new Date("2026-01-12T03:30:00.000Z"));
    expect(parseScheduleDateTime("2026-02-30T09:00", "Asia/Kolkata")).toBeNull();
    expect(parseScheduleDateTime("2026-01-12T09:00", "Not/AZone"))
      .toEqual(new Date("2026-01-12T09:00:00.000Z"));
  });

  it("chooses the next configured slot using workspace local time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-12T00:00:00.000Z"));
    vi.mocked(prisma.workspace.findUnique).mockResolvedValue({
      timezone: "Asia/Kolkata",
      preferredDays: "MON,TUE",
      preferredTimeSlots: "09:00",
      maxPostsPerDay: 5,
    } as any);
    vi.mocked(prisma.post.findMany).mockResolvedValue([] as any);

    await expect(calculateNextAvailableSlot("workspace-1"))
      .resolves.toEqual(new Date("2026-01-12T03:30:00.000Z"));
  });

  it("honors the configured daily post limit when finding a queue slot", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-12T00:00:00.000Z"));
    vi.mocked(prisma.workspace.findUnique).mockResolvedValue({
      timezone: "Asia/Kolkata",
      preferredDays: "MON,TUE",
      preferredTimeSlots: "09:00",
      maxPostsPerDay: 2,
    } as any);
    vi.mocked(prisma.post.findMany).mockResolvedValue([
      { scheduledAt: new Date("2026-01-12T04:00:00.000Z") },
      { scheduledAt: new Date("2026-01-12T05:00:00.000Z") },
    ] as any);

    await expect(calculateNextAvailableSlot("workspace-1"))
      .resolves.toEqual(new Date("2026-01-13T03:30:00.000Z"));
  });

  it("marks stale live publishing outcomes unknown instead of requeueing them", async () => {
    vi.mocked(prisma.scheduledJob.findMany).mockResolvedValue([{
      id: "job-1",
      postId: "post-1",
      mode: "LIVE",
      post: { variants: [{ id: "variant-1", platform: "INSTAGRAM", status: "PUBLISHING" }] },
    }] as any);
    vi.mocked(prisma.scheduledJob.updateMany).mockResolvedValue({ count: 1 } as any);

    await expect(recoverStaleJobs()).resolves.toBe(1);
    expect(prisma.scheduledJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "FAILED" }),
    }));
    expect(prisma.postVariant.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "UNKNOWN" }),
    }));
    expect(prisma.publishingAttempt.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "UNKNOWN", isSimulated: false }),
    }));
  });

  it("fails malformed scheduled job modes without demo fallback", async () => {
    vi.mocked(prisma.scheduledJob.findMany)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([{
        id: "job-invalid",
        postId: "post-invalid",
        mode: "UNRECOGNIZED",
        attemptCount: 0,
        maxRetries: 3,
        post: {
          id: "post-invalid",
          workspaceId: "workspace-1",
          mode: "DEMO",
          status: "SCHEDULED",
          requiresApproval: false,
          approvedAt: null,
          content: "Saved content",
          targetPlatforms: "INSTAGRAM",
          createdById: "user-1",
          variants: [],
          media: [],
          workspace: { queuePaused: false, slug: "brand", socialAccounts: [] },
        },
      }] as any);
    vi.mocked(prisma.scheduledJob.updateMany).mockResolvedValue({ count: 1 } as any);

    const result = await processDueJobs();
    expect(result.results[0].success).toBe(false);
    expect(prisma.scheduledJob.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "FAILED" }),
    }));
    expect(publishToPlatform).not.toHaveBeenCalled();
  });
});
