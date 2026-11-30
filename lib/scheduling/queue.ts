import prisma from "@/lib/db/prisma";
import { publishToPlatform, validatePublishRequest } from "@/lib/publishing";

const DAY_MAP: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

export async function calculateNextAvailableSlot(workspaceId: string): Promise<Date> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
  });

  const preferredDays = (workspace?.preferredDays || "MON,TUE,WED,THU,FRI,SAT,SUN")
    .split(",")
    .map((d) => d.trim().toUpperCase());
  const preferredTimeSlots = (workspace?.preferredTimeSlots || "09:00,13:00,18:00,21:00")
    .split(",")
    .map((t) => t.trim());

  // Fetch upcoming scheduled posts to avoid colliding slots
  const upcomingPosts = await prisma.post.findMany({
    where: {
      workspaceId,
      status: "SCHEDULED",
      scheduledAt: { gte: new Date() },
    },
    select: { scheduledAt: true },
  });

  const bookedTimestamps = new Set(
    upcomingPosts
      .map((p) => p.scheduledAt?.getTime())
      .filter((t): t is number => typeof t === "number")
  );

  const now = new Date();
  // Search forward for the next 14 days
  for (let dayOffset = 0; dayOffset < 14; dayOffset++) {
    const candidateDate = new Date(now);
    candidateDate.setDate(now.getDate() + dayOffset);

    const dayName = Object.keys(DAY_MAP).find(
      (key) => DAY_MAP[key] === candidateDate.getDay()
    );

    if (dayName && preferredDays.includes(dayName)) {
      for (const slot of preferredTimeSlots) {
        const [hours, minutes] = slot.split(":").map(Number);
        const slotDate = new Date(candidateDate);
        slotDate.setHours(hours, minutes, 0, 0);

        // Slot must be at least 15 minutes in the future and not already booked
        if (slotDate.getTime() > now.getTime() + 15 * 60 * 1000) {
          if (!bookedTimestamps.has(slotDate.getTime())) {
            return slotDate;
          }
        }
      }
    }
  }

  // Fallback: 2 hours from now
  return new Date(Date.now() + 2 * 60 * 60 * 1000);
}

/**
 * Schedule (or reschedule) a background job for a post.
 *
 * @param postId  The post to schedule.
 * @param runAt   When the job should execute.
 * @param mode    "DEMO" | "LIVE" — stored on the scheduled job for runtime awareness.
 */
export async function schedulePostJob(
  postId: string,
  runAt: Date,
  mode: string = "DEMO"
) {
  // Upsert scheduled job
  const existingJob = await prisma.scheduledJob.findFirst({
    where: { postId },
  });

  if (existingJob) {
    return await prisma.scheduledJob.update({
      where: { id: existingJob.id },
      data: {
        runAt,
        status: "QUEUED",
        mode,
        attemptCount: 0,
        lastError: null,
      },
    });
  }

  return await prisma.scheduledJob.create({
    data: {
      postId,
      runAt,
      status: "QUEUED",
      mode,
    },
  });
}

export async function cancelPostJob(postId: string) {
  return await prisma.scheduledJob.updateMany({
    where: { postId, status: { in: ["QUEUED", "RETRYING"] } },
    data: { status: "CANCELLED" },
  });
}

/**
 * Recovers stale jobs stuck in PROCESSING longer than 5 minutes.
 */
export async function recoverStaleJobs(): Promise<number> {
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
  const result = await prisma.scheduledJob.updateMany({
    where: {
      status: "PROCESSING",
      OR: [{ lockedAt: null }, { lockedAt: { lte: fiveMinutesAgo } }],
    },
    data: {
      status: "QUEUED",
      lockedAt: null,
    },
  });
  return result.count;
}

export async function processDueJobs(): Promise<{
  processedCount: number;
  results: Array<{ postId: string; success: boolean; isSimulated: boolean; error?: string }>;
}> {
  // Recover interrupted jobs first
  await recoverStaleJobs();

  const now = new Date();

  // Find due jobs
  const dueJobs = await prisma.scheduledJob.findMany({
    where: {
      runAt: { lte: now },
      status: { in: ["QUEUED", "RETRYING"] },
    },
    include: {
      post: {
        include: {
          variants: true,
          media: {
            include: { mediaAsset: true },
          },
          workspace: {
            include: {
              socialAccounts: {
                include: { credential: true },
              },
            },
          },
        },
      },
    },
    take: 10,
    orderBy: { runAt: "asc" },
  });

  const results: Array<{ postId: string; success: boolean; isSimulated: boolean; error?: string }> = [];

  for (const job of dueJobs) {
    // Atomic idempotency lock: claim job
    const claim = await prisma.scheduledJob.updateMany({
      where: {
        id: job.id,
        status: { in: ["QUEUED", "RETRYING"] },
      },
      data: {
        status: "PROCESSING",
        lockedAt: new Date(),
      },
    });

    if (claim.count === 0) {
      // Already claimed by another worker instance
      continue;
    }

    const post = job.post;
    if (!post || post.status === "CANCELLED") {
      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "CANCELLED" },
      });
      continue;
    }

    const jobMode = (job.mode || "DEMO") as "DEMO" | "LIVE";
    const mediaUrls = post.media.map((m) => m.mediaAsset.storageUrl);

    // LIVE checks: Approval workflow check
    if (jobMode === "LIVE" && post.requiresApproval && !post.approvedAt) {
      const err = "Post requires user approval before live publishing.";
      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "FAILED", lastError: err },
      });
      await prisma.post.update({
        where: { id: post.id },
        data: { status: "FAILED" },
      });
      results.push({ postId: post.id, success: false, isSimulated: false, error: err });
      continue;
    }

    let allSucceeded = true;
    let anySimulated = false;
    let failureReason = "";
    let isPermanentFailure = false;

    // Process each variant
    for (const variant of post.variants) {
      // Idempotency: Skip if variant already marked PUBLISHED
      if (variant.status === "PUBLISHED") {
        continue;
      }

      // Check existing successful attempts in DB to avoid duplicate publishes
      if (jobMode === "LIVE") {
        const existingSuccess = await prisma.publishingAttempt.findFirst({
          where: {
            postId: post.id,
            platform: variant.platform,
            status: "SUCCESS",
            isSimulated: false,
          },
        });
        if (existingSuccess) {
          await prisma.postVariant.update({
            where: { id: variant.id },
            data: { status: "PUBLISHED", publishedAt: new Date(), externalPostId: existingSuccess.externalId },
          });
          continue;
        }
      }

      const socialAccount = post.workspace.socialAccounts.find(
        (acc) => acc.platform.toUpperCase() === variant.platform.toUpperCase()
      );

      const targetAccount = socialAccount || {
        id: "demo-account",
        workspaceId: post.workspaceId,
        platform: variant.platform,
        accountHandle: `${post.workspace.slug}_${variant.platform.toLowerCase()}`,
        isDemo: true,
        status: "CONNECTED",
        credential: null,
      };

      // Server-side validation using centralized validator
      const validation = await validatePublishRequest({
        workspaceId: post.workspaceId,
        post,
        variant,
        account: targetAccount,
        isPublishNow: false,
        isLiveExecution: jobMode === "LIVE",
      });

      if (!validation.isValid) {
        allSucceeded = false;
        isPermanentFailure = validation.code !== "CONTENT_INVALID";
        failureReason = validation.error || "Validation failed";

        await prisma.publishingAttempt.create({
          data: {
            postId: post.id,
            platform: variant.platform,
            status: "FAILED",
            errorMessage: `[SAFETY CHECK FAILED] ${failureReason}`,
            latencyMs: 0,
            isSimulated: jobMode === "DEMO",
          },
        });

        await prisma.postVariant.update({
          where: { id: variant.id },
          data: {
            status: "FAILED",
            errorMessage: failureReason,
          },
        });
        break;
      }

      const pubResult = await publishToPlatform({
        platform: variant.platform,
        caption: variant.caption,
        hashtags: variant.hashtags || undefined,
        mediaUrls,
        account: targetAccount,
        mode: jobMode,
      });

      if (pubResult.isSimulated) {
        anySimulated = true;
      }

      // Record publishing attempt
      await prisma.publishingAttempt.create({
        data: {
          postId: post.id,
          platform: variant.platform,
          status: pubResult.success
            ? pubResult.isSimulated
              ? "SIMULATED"
              : "SUCCESS"
            : "FAILED",
          requestPayload: JSON.stringify({ caption: variant.caption, mediaUrls }),
          responsePayload: JSON.stringify(pubResult.details || {}),
          externalId: pubResult.externalId || null,
          errorMessage: pubResult.errorMessage || null,
          latencyMs: pubResult.latencyMs,
          isSimulated: pubResult.isSimulated,
        },
      });

      if (pubResult.success) {
        await prisma.postVariant.update({
          where: { id: variant.id },
          data: {
            status: "PUBLISHED",
            publishedAt: new Date(),
            externalPostId: pubResult.externalId,
          },
        });
      } else {
        allSucceeded = false;
        failureReason = pubResult.errorMessage || "Publishing failed";
        await prisma.postVariant.update({
          where: { id: variant.id },
          data: {
            status: "FAILED",
            errorMessage: pubResult.errorMessage,
          },
        });
      }
    }

    if (allSucceeded) {
      await prisma.post.update({
        where: { id: post.id },
        data: {
          status: "PUBLISHED",
          publishedAt: new Date(),
        },
      });

      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "COMPLETED", lastError: null },
      });

      await prisma.notification.create({
        data: {
          workspaceId: post.workspaceId,
          userId: post.createdById,
          type: "PUBLISH_SUCCESS",
          title: anySimulated ? "Post Published (Demo Mode)" : "Post Published Live",
          message: `Your post "${post.title || post.content.slice(0, 30)}..." has been successfully delivered to ${post.targetPlatforms}.`,
          link: `/dashboard/posts/${post.id}`,
        },
      });

      await prisma.activityLog.create({
        data: {
          workspaceId: post.workspaceId,
          userId: post.createdById,
          action: "POST_PUBLISHED",
          objectType: "Post",
          objectId: post.id,
          description: `Post published across ${post.targetPlatforms} (${anySimulated ? "Simulated Demo" : "Live"})`,
        },
      });

      results.push({ postId: post.id, success: true, isSimulated: anySimulated });
    } else {
      const nextAttempt = job.attemptCount + 1;
      const canRetry = !isPermanentFailure && nextAttempt <= job.maxRetries;

      if (canRetry) {
        const backoffMinutes = Math.pow(2, nextAttempt) * 2;
        const retryRunAt = new Date(Date.now() + backoffMinutes * 60 * 1000);

        await prisma.scheduledJob.update({
          where: { id: job.id },
          data: {
            status: "RETRYING",
            attemptCount: nextAttempt,
            lastError: failureReason,
            runAt: retryRunAt,
          },
        });
      } else {
        await prisma.scheduledJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            attemptCount: nextAttempt,
            lastError: failureReason,
          },
        });

        await prisma.post.update({
          where: { id: post.id },
          data: { status: "FAILED" },
        });

        await prisma.notification.create({
          data: {
            workspaceId: post.workspaceId,
            userId: post.createdById,
            type: "PUBLISH_FAILED",
            title: "Post Publishing Failed",
            message: `Publishing failed for "${post.title || post.content.slice(0, 30)}": ${failureReason}`,
            link: `/dashboard/posts/${post.id}`,
          },
        });
      }

      results.push({ postId: post.id, success: false, isSimulated: anySimulated, error: failureReason });
    }
  }

  return {
    processedCount: dueJobs.length,
    results,
  };
}
