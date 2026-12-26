import prisma from "@/lib/db/prisma";
import { publishToPlatform, validatePublishRequest } from "@/lib/publishing";
import {
  computeAggregatePostStatus,
  markAccountExpiredAndNotify,
  refreshInstagramTokenIfDue,
  resolveEnvInstagramAccountFallback,
  resolveTargetAccountForVariant,
} from "@/lib/publishing/account-resolver";
import { isVideoMediaUrl, validateRemoteMediaAccessibility } from "@/lib/publishing/media";
import { prepareInstagramMediaForPublishing } from "@/lib/publishing/instagram-media";
import { promoteLocalMediaToSupabaseIfNeeded } from "@/lib/storage";

const DAY_MAP: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

function validTimeZone(timeZone: string | null | undefined): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timeZone || "UTC" });
    return timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function getLocalDateParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    weekday: values.weekday?.slice(0, 3).toUpperCase() || "",
  };
}

function localSlotToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date | null {
  const desiredLocalAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  let guess = desiredLocalAsUtc;
  for (let attempt = 0; attempt < 4; attempt++) {
    const actual = getLocalDateParts(new Date(guess), timeZone);
    const actualLocalAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const correction = desiredLocalAsUtc - actualLocalAsUtc;
    if (correction === 0) return new Date(guess);
    guess += correction;
  }
  // A slot in a daylight-saving gap does not exist in the workspace timezone.
  return null;
}

export function parseScheduleDateTime(value: string, timeZone: string | null | undefined): Date | null {
  const explicitOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  if (explicitOffset) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return localSlotToUtc(year, month, day, hour, minute, validTimeZone(timeZone));
}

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
  const timeZone = validTimeZone(workspace?.timezone);
  const maxPostsPerDay = Number.isInteger(workspace?.maxPostsPerDay) && (workspace?.maxPostsPerDay || 0) > 0
    ? workspace!.maxPostsPerDay
    : 5;

  // Fetch upcoming scheduled posts to avoid colliding slots
  const upcomingPosts = await prisma.post.findMany({
    where: {
      workspaceId,
      status: { in: ["SCHEDULED", "PENDING_APPROVAL"] },
      scheduledAt: { gte: new Date() },
    },
    select: { scheduledAt: true },
  });

  const bookedTimestamps = new Set<number>();
  const bookedByLocalDay = new Map<string, number>();
  for (const post of upcomingPosts) {
    if (!post.scheduledAt) continue;
    bookedTimestamps.add(post.scheduledAt.getTime());
    const local = getLocalDateParts(post.scheduledAt, timeZone);
    const dayKey = `${local.year}-${local.month}-${local.day}`;
    bookedByLocalDay.set(dayKey, (bookedByLocalDay.get(dayKey) || 0) + 1);
  }

  const now = new Date();
  const localNow = getLocalDateParts(now, timeZone);
  const localTodayUtc = Date.UTC(localNow.year, localNow.month - 1, localNow.day);
  // Search forward for the next 90 local calendar days.
  for (let dayOffset = 0; dayOffset < 90; dayOffset++) {
    const candidateDate = new Date(localTodayUtc + dayOffset * 24 * 60 * 60 * 1000);
    const year = candidateDate.getUTCFullYear();
    const month = candidateDate.getUTCMonth() + 1;
    const day = candidateDate.getUTCDate();
    const dayName = Object.keys(DAY_MAP).find((key) => DAY_MAP[key] === candidateDate.getUTCDay());
    const dayKey = `${year}-${month}-${day}`;

    if (dayName && preferredDays.includes(dayName) && (bookedByLocalDay.get(dayKey) || 0) < maxPostsPerDay) {
      for (const slot of preferredTimeSlots) {
        const match = slot.match(/^(?:([01]\d|2[0-3])):([0-5]\d)$/);
        if (!match) continue;
        const slotDate = localSlotToUtc(year, month, day, Number(match[1]), Number(match[2]), timeZone);
        if (!slotDate) continue;

        // Slot must be at least 15 minutes in the future and not already booked
        if (slotDate.getTime() > now.getTime() + 15 * 60 * 1000 && !bookedTimestamps.has(slotDate.getTime())) {
          return slotDate;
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
  mode: string = "DEMO",
  timezone: string = "UTC",
  platform?: string | null,
  targetAccountId?: string | null,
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
        timezone,
        ...(platform !== undefined ? { platform } : {}),
        ...(targetAccountId !== undefined ? { targetAccountId } : {}),
        attemptCount: 0,
        lastError: null,
        lockedAt: null,
      },
    });
  }

  return await prisma.scheduledJob.create({
    data: {
      postId,
      runAt,
      status: "QUEUED",
      mode,
      timezone,
      ...(platform ? { platform } : {}),
      ...(targetAccountId ? { targetAccountId } : {}),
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
export async function recoverStaleJobs(workspaceId?: string): Promise<number> {
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
  const workspaceFilter = workspaceId ? { post: { workspaceId } } : {};
  const staleJobs = await prisma.scheduledJob.findMany({
    where: {
      status: "PROCESSING",
      OR: [{ lockedAt: null }, { lockedAt: { lte: fiveMinutesAgo } }],
      ...workspaceFilter,
    },
    include: { post: { include: { variants: true } } },
  });

  let recoveredCount = 0;
  for (const job of staleJobs) {
    const staleWhere = {
      id: job.id,
      status: "PROCESSING",
      OR: [{ lockedAt: null }, { lockedAt: { lte: fiveMinutesAgo } }],
      ...workspaceFilter,
    };
    const uncertainVariants = job.mode === "LIVE"
      ? (job.post?.variants || []).filter((variant) => variant.status === "PUBLISHING" || variant.status === "UNKNOWN")
      : [];

    if (uncertainVariants.length > 0) {
      const error = "A live publish stopped before its result was saved. Check the platform before retrying to avoid a duplicate post.";
      const claimed = await prisma.scheduledJob.updateMany({
        where: staleWhere,
        data: { status: "FAILED", lockedAt: null, lastError: error },
      });
      if (claimed.count === 0) continue;
      for (const variant of uncertainVariants) {
        if (variant.status === "PUBLISHING") {
          await prisma.postVariant.update({
            where: { id: variant.id },
            data: { status: "UNKNOWN", errorMessage: error },
          });
          await prisma.publishingAttempt.create({
            data: {
              postId: job.postId,
              platform: variant.platform,
              status: "UNKNOWN",
              errorMessage: error,
              latencyMs: 0,
              isSimulated: false,
            },
          });
        }
      }
      await prisma.post.update({ where: { id: job.postId }, data: { status: "FAILED" } });
      recoveredCount++;
      continue;
    }

    const recovered = await prisma.scheduledJob.updateMany({
      where: staleWhere,
      data: { status: "QUEUED", lockedAt: null },
    });
    recoveredCount += recovered.count;
  }
  return recoveredCount;
}

export async function processDueJobs(
  workspaceId?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  processedCount: number;
  results: Array<{ postId: string; success: boolean; isSimulated: boolean; error?: string }>;
}> {
  // Recover interrupted jobs first
  await recoverStaleJobs(workspaceId);

  const now = new Date();

  // Find due jobs
  const dueJobs = await prisma.scheduledJob.findMany({
    where: {
      runAt: { lte: now },
      status: { in: ["QUEUED", "RETRYING"] },
      ...(workspaceId ? { post: { workspaceId } } : {}),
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
  let processedCount = 0;

  for (const job of dueJobs) {
    if (job.post?.workspace?.queuePaused) continue;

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
    processedCount++;

    const post = job.post;
    if (!post || post.status === "CANCELLED") {
      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "CANCELLED", lockedAt: null },
      });
      continue;
    }

    if ((job.mode !== "DEMO" && job.mode !== "LIVE") || job.mode !== post.mode) {
      const err = `Scheduled job mode (${job.mode}) does not match post mode (${post.mode}); publishing was stopped for safety.`;
      await prisma.scheduledJob.update({ where: { id: job.id }, data: { status: "FAILED", lockedAt: null, lastError: err } });
      await prisma.post.update({ where: { id: post.id }, data: { status: "FAILED" } });
      results.push({ postId: post.id, success: false, isSimulated: false, error: err });
      continue;
    }

    const jobMode = job.mode as "DEMO" | "LIVE";
    const fallbackMediaUrls = (post.media || [])
      .map((m) => m.mediaAsset?.storageUrl)
      .filter((u): u is string => Boolean(u));

    // LIVE checks: Approval workflow check
    if (jobMode === "LIVE" && post.requiresApproval && !post.approvedAt) {
      const err = "Post requires user approval before live publishing.";
      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "FAILED", lockedAt: null, lastError: err },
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
    let hasRetryableFailure = false;
    const failureReasons: string[] = [];
    const variantStatuses: string[] = [];

    // Process each variant independently so partial success is recorded accurately
    for (const variant of post.variants) {
      // Idempotency: Skip if variant already marked PUBLISHED
      if (variant.status === "PUBLISHED") {
        variantStatuses.push("PUBLISHED");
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
          variantStatuses.push("PUBLISHED");
          continue;
        }
      }

      const variantMediaUrls = variant.mediaUrls
        ? variant.mediaUrls
          .split(",")
          .map((u) => u.trim())
          .filter(Boolean)
        : fallbackMediaUrls;

      let targetAccount = resolveTargetAccountForVariant({
        mode: jobMode,
        workspaceId: post.workspaceId,
        workspaceSlug: post.workspace.slug,
        platform: variant.platform,
        socialAccountId: variant.socialAccountId,
        targetAccountId: job.targetAccountId,
        socialAccounts: post.workspace.socialAccounts,
      });

      if (
        jobMode === "LIVE" &&
        targetAccount.id === "no-live-account" &&
        !variant.socialAccountId &&
        !job.targetAccountId &&
        variant.platform.toUpperCase() === "INSTAGRAM"
      ) {
        const envFallback = resolveEnvInstagramAccountFallback(post.workspaceId);
        if (envFallback) {
          targetAccount = envFallback;
        }
      }

      if (jobMode === "LIVE") {
        targetAccount = await refreshInstagramTokenIfDue(targetAccount, fetchImpl);
      }

      const normPlat = variant.platform.toUpperCase();
      if (jobMode === "LIVE" && (normPlat === "INSTAGRAM" || normPlat === "FACEBOOK" || normPlat === "LINKEDIN") && variantMediaUrls.length > 0) {
        for (let idx = 0; idx < variantMediaUrls.length; idx++) {
          const rawUrl = variantMediaUrls[idx];
          if (rawUrl.startsWith("/uploads/")) {
            const promoted = await promoteLocalMediaToSupabaseIfNeeded({
              storageUrl: rawUrl,
              userId: post.createdById,
              postId: post.id,
            }).catch(() => null);
            if (promoted?.url) {
              variantMediaUrls[idx] = promoted.url;
              await prisma.postVariant
                .update({ where: { id: variant.id }, data: { mediaUrls: variantMediaUrls.join(",") } })
                .catch(() => {});
            }
          }
        }
      }

      // Server-side validation using centralized validator
      const validation = await validatePublishRequest({
        workspaceId: post.workspaceId,
        post,
        variant: { ...variant, mediaUrls: variantMediaUrls.join(",") },
        account: targetAccount,
        isPublishNow: false,
        isLiveExecution: jobMode === "LIVE",
      });

      if (!validation.isValid) {
        allSucceeded = false;
        const reason = validation.error || "Validation failed";
        failureReasons.push(`${variant.platform}: ${reason}`);
        if (validation.code === "CONTENT_INVALID" || validation.code === "NOT_DUE") {
          hasRetryableFailure = true;
        }
        if (validation.code === "ACCOUNT_EXPIRED") {
          await markAccountExpiredAndNotify({
            accountId: targetAccount.id,
            workspaceId: post.workspaceId,
            userId: post.createdById,
            platform: variant.platform,
            accountName: targetAccount.accountName || `@${targetAccount.accountHandle}`,
            reason,
          });
        }

        await prisma.publishingAttempt.create({
          data: {
            postId: post.id,
            platform: variant.platform,
            status: "FAILED",
            errorMessage: `[SAFETY CHECK FAILED] ${reason}`,
            latencyMs: 0,
            isSimulated: jobMode === "DEMO",
          },
        });

        if (validation.code !== "PUBLISH_OUTCOME_UNKNOWN" && validation.code !== "PUBLISH_IN_PROGRESS") {
          await prisma.postVariant.update({
            where: { id: variant.id },
            data: { status: "FAILED", errorMessage: reason },
          });
          variantStatuses.push("FAILED");
        } else {
          variantStatuses.push(variant.status);
        }
        continue;
      }

      // Media accessibility preflight & automatic Instagram image format conversion in LIVE mode
      let effectiveMediaUrls = [...variantMediaUrls];
      if (jobMode === "LIVE" && (normPlat === "INSTAGRAM" || normPlat === "FACEBOOK" || normPlat === "LINKEDIN") && variantMediaUrls.length > 0) {
        const targetUrl = variantMediaUrls[0];
        const expectedKind = isVideoMediaUrl(targetUrl) ? "video" : "image";

        if (normPlat === "INSTAGRAM" && expectedKind === "image") {
          try {
            const prepared = await prepareInstagramMediaForPublishing(
              {
                rawUrl: targetUrl,
                userId: post.createdById,
                postId: post.id,
              },
              { fetchImpl },
            );
            effectiveMediaUrls = [prepared.deliveryUrl, ...variantMediaUrls.slice(1)];
          } catch (prepErr: any) {
            allSucceeded = false;
            const reason = prepErr?.message || "Instagram media preparation failed.";
            if (prepErr?.retryable) {
              hasRetryableFailure = true;
            }
            failureReasons.push(`${variant.platform}: ${reason}`);
            await prisma.publishingAttempt.create({
              data: {
                postId: post.id,
                platform: variant.platform,
                status: "FAILED",
                requestPayload: JSON.stringify({ mediaUrls: variantMediaUrls }),
                errorMessage: `[MEDIA CHECK FAILED] ${reason}`,
                latencyMs: 0,
                isSimulated: false,
              },
            });
            await prisma.postVariant.update({
              where: { id: variant.id },
              data: { status: "FAILED", errorMessage: reason },
            });
            variantStatuses.push("FAILED");
            continue;
          }
        } else {
          const accessibility = await validateRemoteMediaAccessibility(
            targetUrl,
            { platform: normPlat as "INSTAGRAM" | "FACEBOOK" | "LINKEDIN", expectedKind },
            fetchImpl,
          );
          if (!accessibility.accessible) {
            allSucceeded = false;
            const reason = accessibility.error || "Media URL is not publicly accessible.";
            failureReasons.push(`${variant.platform}: ${reason}`);
            await prisma.publishingAttempt.create({
              data: {
                postId: post.id,
                platform: variant.platform,
                status: "FAILED",
                requestPayload: JSON.stringify({ mediaUrls: variantMediaUrls }),
                errorMessage: `[MEDIA CHECK FAILED] ${reason}`,
                latencyMs: 0,
                isSimulated: false,
              },
            });
            await prisma.postVariant.update({
              where: { id: variant.id },
              data: { status: "FAILED", errorMessage: reason },
            });
            variantStatuses.push("FAILED");
            continue;
          }
        }
      }

      if (jobMode === "LIVE") {
        const claimVariant = await prisma.postVariant.updateMany({
          where: { id: variant.id, status: variant.status },
          data: { status: "PUBLISHING", errorMessage: null },
        });
        if (claimVariant.count !== 1) {
          allSucceeded = false;
          hasRetryableFailure = true;
          failureReasons.push(`${variant.platform}: variant is already being published.`);
          variantStatuses.push("PUBLISHING");
          continue;
        }
      }

      const pubResult = await publishToPlatform({
        platform: variant.platform,
        caption: variant.caption,
        hashtags: variant.hashtags || undefined,
        mediaUrls: effectiveMediaUrls,
        account: targetAccount,
        mode: jobMode,
        userId: post.createdById,
        postId: post.id,
        fetchImpl,
      });

      if (pubResult.isSimulated) {
        anySimulated = true;
      }

      const attemptStatus = pubResult.success
        ? pubResult.isSimulated
          ? "SIMULATED"
          : "SUCCESS"
        : pubResult.details?.outcomeUnknown
          ? "UNKNOWN"
          : "FAILED";

      // Record publishing attempt
      await prisma.publishingAttempt.create({
        data: {
          postId: post.id,
          platform: variant.platform,
          status: attemptStatus,
          requestPayload: JSON.stringify({
            caption: variant.caption,
            mediaUrls: variantMediaUrls,
            accountHandle: targetAccount.accountHandle,
          }),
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
            errorMessage: null,
          },
        });
        variantStatuses.push("PUBLISHED");
      } else {
        allSucceeded = false;
        const reason = pubResult.errorMessage || "Publishing failed";
        failureReasons.push(`${variant.platform}: ${reason}`);

        if (pubResult.details?.isTokenExpired) {
          await markAccountExpiredAndNotify({
            accountId: targetAccount.id,
            workspaceId: post.workspaceId,
            userId: post.createdById,
            platform: variant.platform,
            accountName: targetAccount.accountName || `@${targetAccount.accountHandle}`,
            reason,
          });
        }

        const isUncertainOrPermanent =
          Boolean(pubResult.details?.outcomeUnknown) ||
          Boolean(pubResult.details?.isTokenExpired) ||
          pubResult.details?.retryable === false;
        if (!isUncertainOrPermanent) {
          hasRetryableFailure = true;
        }

        const nextVarStatus = pubResult.details?.outcomeUnknown ? "UNKNOWN" : "FAILED";
        await prisma.postVariant.update({
          where: { id: variant.id },
          data: {
            status: nextVarStatus,
            errorMessage: pubResult.errorMessage,
          },
        });
        variantStatuses.push(nextVarStatus);
      }
    }

    const failureSummary = failureReasons.join(" | ") || "Publishing failed";
    const aggregateStatus = computeAggregatePostStatus(variantStatuses);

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
        data: { status: "COMPLETED", lockedAt: null, lastError: null },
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
      const canRetry = hasRetryableFailure && nextAttempt <= job.maxRetries;

      if (canRetry) {
        const backoffMinutes = Math.pow(2, nextAttempt) * 2;
        const retryRunAt = new Date(Date.now() + backoffMinutes * 60 * 1000);

        await prisma.scheduledJob.update({
          where: { id: job.id },
          data: {
            status: "RETRYING",
            attemptCount: nextAttempt,
            lastError: failureSummary,
            runAt: retryRunAt,
            lockedAt: null,
          },
        });

        if (aggregateStatus === "PARTIALLY_PUBLISHED") {
          await prisma.post.update({
            where: { id: post.id },
            data: { status: "PARTIALLY_PUBLISHED" },
          });
        }
      } else {
        await prisma.scheduledJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            attemptCount: nextAttempt,
            lastError: failureSummary,
            lockedAt: null,
          },
        });

        await prisma.post.update({
          where: { id: post.id },
          data: { status: aggregateStatus },
        });

        await prisma.notification.create({
          data: {
            workspaceId: post.workspaceId,
            userId: post.createdById,
            type: "PUBLISH_FAILED",
            title:
              aggregateStatus === "PARTIALLY_PUBLISHED"
                ? "Post Partially Published"
                : "Post Publishing Failed",
            message:
              aggregateStatus === "PARTIALLY_PUBLISHED"
                ? `Some destinations published and others failed for "${post.title || post.content.slice(0, 30)}": ${failureSummary}`
                : `Publishing failed for "${post.title || post.content.slice(0, 30)}": ${failureSummary}`,
            link: `/dashboard/posts/${post.id}`,
          },
        });
      }

      results.push({ postId: post.id, success: false, isSimulated: anySimulated, error: failureSummary });
    }
  }

  return {
    processedCount,
    results,
  };
}
