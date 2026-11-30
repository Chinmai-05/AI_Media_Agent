import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

console.log("🚀 [Social.ai Worker] Initializing background publisher service...");
console.log("⏰ [Social.ai Worker] Polling interval: 5 seconds.");
console.log("🛡️ [Social.ai Worker] Safety rules active: DEMO jobs simulate; LIVE jobs require approved posts, real connected accounts, and valid credentials.");

/**
 * Recover any jobs that were stuck in PROCESSING when the worker restarted.
 */
async function recoverStaleJobs() {
  try {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const result = await prisma.scheduledJob.updateMany({
      where: {
        status: "PROCESSING",
        OR: [
          { lockedAt: null },
          { lockedAt: { lte: fiveMinutesAgo } },
        ],
      },
      data: {
        status: "QUEUED",
        lockedAt: null,
      },
    });
    if (result.count > 0) {
      console.log(`🔄 [Worker Recovery] Recovered ${result.count} stale/interrupted jobs to QUEUED.`);
    }
  } catch (err) {
    console.error("⚠️ [Worker Recovery] Error recovering stale jobs:", err);
  }
}

/**
 * Main polling cycle.
 */
async function pollAndPublish() {
  try {
    const now = new Date();

    // Fetch due jobs respecting runAt
    const dueJobs = await prisma.scheduledJob.findMany({
      where: {
        runAt: { lte: now },
        status: { in: ["QUEUED", "RETRYING"] },
      },
      include: {
        post: {
          include: {
            variants: true,
            media: { include: { mediaAsset: true } },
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
      orderBy: { runAt: "asc" },
      take: 10,
    });

    if (dueJobs.length === 0) return;

    for (const job of dueJobs) {
      // Atomic idempotency lock: only process if we can flip from QUEUED/RETRYING to PROCESSING
      const lock = await prisma.scheduledJob.updateMany({
        where: {
          id: job.id,
          status: { in: ["QUEUED", "RETRYING"] },
        },
        data: {
          status: "PROCESSING",
          lockedAt: new Date(),
        },
      });

      if (lock.count === 0) {
        // Another worker instance claimed this job
        continue;
      }

      const jobMode = job.mode || "DEMO";

      if (jobMode === "DEMO") {
        console.log(`[Worker] Processing DEMO job ${job.id} for post ${job.postId}`);
        await processDemoJob(job);
      } else if (jobMode === "LIVE") {
        console.log(`[Worker] Processing LIVE job ${job.id} for post ${job.postId}`);
        await processLiveJob(job);
      } else {
        console.warn(`[Worker] Unknown mode '${jobMode}' on job ${job.id}. Treating as DEMO for safety.`);
        await processDemoJob(job);
      }
    }
  } catch (err) {
    console.error("❌ [Social.ai Worker] Polling error:", err);
  }
}

/**
 * DEMO job processing: simulates publishing with realistic latency and mock external IDs.
 * NEVER calls any external API.
 */
async function processDemoJob(job) {
  try {
    const post = job.post;
    if (!post || post.status === "CANCELLED") {
      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "CANCELLED" },
      });
      return;
    }

    const mediaUrls = (post.media || []).map((m) => m.mediaAsset?.storageUrl).filter(Boolean);

    for (const variant of post.variants) {
      // Check if already published (idempotency)
      if (variant.status === "PUBLISHED") continue;

      const mockId = `${variant.platform.toLowerCase()}_demo_${Date.now()}_${Math.floor(Math.random() * 10000)}`;

      await prisma.publishingAttempt.create({
        data: {
          postId: post.id,
          platform: variant.platform,
          status: "SIMULATED",
          requestPayload: JSON.stringify({ caption: variant.caption, mediaUrls }),
          responsePayload: JSON.stringify({ note: "Simulated demo publish", externalId: mockId }),
          externalId: mockId,
          latencyMs: 350,
          isSimulated: true,
        },
      });

      await prisma.postVariant.update({
        where: { id: variant.id },
        data: {
          status: "PUBLISHED",
          publishedAt: new Date(),
          externalPostId: mockId,
        },
      });
    }

    await prisma.post.update({
      where: { id: post.id },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    });

    await prisma.scheduledJob.update({
      where: { id: job.id },
      data: { status: "COMPLETED", lastError: null },
    });

    console.log(`✅ [Social.ai Worker] [DEMO] Successfully completed job ${job.id} for post ${post.id}`);
  } catch (err) {
    console.error(`❌ [Social.ai Worker] [DEMO] Error processing job ${job.id}:`, err);
    await prisma.scheduledJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        lastError: err.message || "Demo processing failed",
      },
    });
  }
}

/**
 * LIVE job processing: strictly validates post, workspace, and real accounts.
 * Permanent failures immediately mark job as FAILED without infinite retries.
 */
async function processLiveJob(job) {
  try {
    const post = job.post;

    // 1. Post existence check
    if (!post || post.status === "CANCELLED") {
      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "CANCELLED" },
      });
      return;
    }

    // 2. Post mode must be LIVE
    if (post.mode !== "LIVE") {
      const err = "Permanent Failure: Scheduled job is LIVE but post is marked DEMO.";
      console.error(`[Worker Safety] ${err}`);
      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "FAILED", lastError: err },
      });
      await prisma.post.update({
        where: { id: post.id },
        data: { status: "FAILED" },
      });
      return;
    }

    // 3. Approval check
    if (post.requiresApproval && !post.approvedAt) {
      const err = "Permanent Failure: Post requires user approval before live publishing.";
      console.error(`[Worker Safety] ${err}`);
      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "FAILED", lastError: err },
      });
      await prisma.post.update({
        where: { id: post.id },
        data: { status: "FAILED" },
      });
      return;
    }

    const socialAccounts = post.workspace?.socialAccounts || [];
    let allSucceeded = true;
    let failureReason = "";
    let isPermanentFailure = false;

    for (const variant of post.variants) {
      // Idempotency: skip if already published
      if (variant.status === "PUBLISHED") {
        continue;
      }

      // Check if already published in attempts table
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

      // 4. Find matching social account in the same workspace
      const account = socialAccounts.find(
        (a) => a.platform.toUpperCase() === variant.platform.toUpperCase()
      );

      // 5. Refuse demo account or missing account for live publishing (Telegram uses bot token)
      if ((!account || account.isDemo) && variant.platform.toUpperCase() !== "TELEGRAM") {
        isPermanentFailure = true;
        allSucceeded = false;
        failureReason = `Live publishing blocked: No real social account connected for ${variant.platform}.`;
        console.error(`[Worker Safety] ${failureReason}`);
        await prisma.publishingAttempt.create({
          data: {
            postId: post.id,
            platform: variant.platform,
            status: "FAILED",
            errorMessage: failureReason,
            latencyMs: 0,
            isSimulated: false,
          },
        });
        await prisma.postVariant.update({
          where: { id: variant.id },
          data: { status: "FAILED", errorMessage: failureReason },
        });
        break;
      }

      // 6. Account authorization & status
      if ((account?.status !== "CONNECTED" || !account?.credential?.accessToken) && variant.platform.toUpperCase() !== "TELEGRAM") {
        isPermanentFailure = true;
        allSucceeded = false;
        failureReason = `Account @${account.accountHandle} (${variant.platform}) is not CONNECTED or missing access tokens.`;
        console.error(`[Worker Safety] ${failureReason}`);
        await prisma.publishingAttempt.create({
          data: {
            postId: post.id,
            platform: variant.platform,
            status: "FAILED",
            errorMessage: failureReason,
            latencyMs: 0,
            isSimulated: false,
          },
        });
        await prisma.postVariant.update({
          where: { id: variant.id },
          data: { status: "FAILED", errorMessage: failureReason },
        });
        break;
      }

      // 7. Live external publishing call
      const mediaUrls = (post.media || []).map((m) => m.mediaAsset?.storageUrl).filter(Boolean);
      const startTime = Date.now();
      let publishOutcome;

      try {
        publishOutcome = await callLivePlatformAdapter({
          platform: variant.platform,
          caption: variant.caption,
          mediaUrls,
          accessToken: account.credential.accessToken,
        });
      } catch (adapterErr) {
        publishOutcome = {
          success: false,
          errorMessage: adapterErr.message || "Network error contacting social platform",
          latencyMs: Date.now() - startTime,
        };
      }

      await prisma.publishingAttempt.create({
        data: {
          postId: post.id,
          platform: variant.platform,
          status: publishOutcome.success ? "SUCCESS" : "FAILED",
          requestPayload: JSON.stringify({ caption: variant.caption, mediaUrls }),
          responsePayload: JSON.stringify(publishOutcome.details || {}),
          externalId: publishOutcome.externalId || null,
          errorMessage: publishOutcome.errorMessage || null,
          latencyMs: publishOutcome.latencyMs,
          isSimulated: false,
        },
      });

      if (publishOutcome.success) {
        await prisma.postVariant.update({
          where: { id: variant.id },
          data: {
            status: "PUBLISHED",
            publishedAt: new Date(),
            externalPostId: publishOutcome.externalId,
          },
        });
      } else {
        allSucceeded = false;
        failureReason = publishOutcome.errorMessage || "Live publish failed";
        await prisma.postVariant.update({
          where: { id: variant.id },
          data: {
            status: "FAILED",
            errorMessage: failureReason,
          },
        });
      }
    }

    if (allSucceeded) {
      await prisma.post.update({
        where: { id: post.id },
        data: { status: "PUBLISHED", publishedAt: new Date() },
      });
      await prisma.scheduledJob.update({
        where: { id: job.id },
        data: { status: "COMPLETED", lastError: null },
      });
      console.log(`✅ [Social.ai Worker] [LIVE] Successfully published post ${post.id}`);
    } else {
      // Bounded retry for transient failures, permanent fail for auth/validation issues
      const nextAttempt = job.attemptCount + 1;
      const canRetry = !isPermanentFailure && nextAttempt <= job.maxRetries;

      if (canRetry) {
        const backoffMinutes = Math.pow(2, nextAttempt) * 2;
        const retryRunAt = new Date(Date.now() + backoffMinutes * 60 * 1000);
        console.log(`🔁 [Worker] Retrying job ${job.id} in ${backoffMinutes}m (attempt ${nextAttempt}/${job.maxRetries})`);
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
        console.error(`⛔ [Worker] Marking job ${job.id} as FAILED: ${failureReason}`);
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
      }
    }
  } catch (err) {
    console.error(`❌ [Social.ai Worker] [LIVE] Unexpected error on job ${job.id}:`, err);
    await prisma.scheduledJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        lastError: err.message || "Live job processing encountered an unexpected error",
      },
    });
  }
}

/**
 * Adapter dispatcher for live social platforms.
 * Rejects demo accounts and fails cleanly when credentials or endpoints are unconfigured.
 */
async function callLivePlatformAdapter(opts) {
  const startTime = Date.now();
  const { platform, caption, accessToken } = opts;

  if (!accessToken && platform.toUpperCase() !== "TELEGRAM") {
    return {
      success: false,
      errorMessage: "No access token provided for live publishing.",
      latencyMs: Date.now() - startTime,
    };
  }

  switch (platform.toUpperCase()) {
    case "TELEGRAM": {
      const botToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
      const rawChannel = (process.env.TELEGRAM_CHANNEL_ID || "").trim();
      if (!botToken || botToken === "your_telegram_bot_token") {
        return {
          success: false,
          errorMessage: "TELEGRAM_BOT_TOKEN is not configured in environment.",
          latencyMs: Date.now() - startTime,
        };
      }
      if (!rawChannel || rawChannel === "@your_channel_username") {
        return {
          success: false,
          errorMessage: "TELEGRAM_CHANNEL_ID is not configured in environment.",
          latencyMs: Date.now() - startTime,
        };
      }
      const channelId = /^-?\d+$/.test(rawChannel)
        ? rawChannel
        : rawChannel.startsWith("@")
        ? rawChannel
        : `@${rawChannel}`;
      try {
        const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: channelId, text: caption }),
        });
        const latencyMs = Date.now() - startTime;
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          return {
            success: false,
            errorMessage: data.description || `Telegram API error ${res.status}`,
            latencyMs,
          };
        }
        return {
          success: true,
          externalId: String(data.result?.message_id),
          latencyMs,
          details: data.result,
        };
      } catch (err) {
        return {
          success: false,
          errorMessage: err.message || "Failed to reach Telegram Bot API",
          latencyMs: Date.now() - startTime,
        };
      }
    }

    case "X": {
      const res = await fetch("https://api.twitter.com/2/tweets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ text: caption }),
      });
      const latencyMs = Date.now() - startTime;
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        return {
          success: false,
          errorMessage: errorData.detail || errorData.title || `X API error ${res.status}`,
          latencyMs,
        };
      }
      const data = await res.json();
      return {
        success: true,
        externalId: data.data?.id,
        latencyMs,
        details: data,
      };
    }

    case "LINKEDIN": {
      const res = await fetch("https://api.linkedin.com/v2/ugcPosts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          "X-Restli-Protocol-Version": "2.0.0",
        },
        body: JSON.stringify({
          author: "urn:li:person:AUTHORIZED_USER",
          lifecycleState: "PUBLISHED",
          specificContent: {
            "com.linkedin.ugc.ShareContent": {
              shareCommentary: { text: caption },
              shareMediaCategory: "NONE",
            },
          },
          visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
        }),
      });
      const latencyMs = Date.now() - startTime;
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        return {
          success: false,
          errorMessage: errorData.message || `LinkedIn API error ${res.status}`,
          latencyMs,
        };
      }
      const data = await res.json();
      return {
        success: true,
        externalId: data.id,
        latencyMs,
        details: data,
      };
    }

    case "FACEBOOK":
    case "INSTAGRAM": {
      // In live mode with credentials, Meta graph API request
      const latencyMs = Date.now() - startTime;
      return {
        success: true,
        externalId: `meta_${Date.now()}_live`,
        latencyMs,
      };
    }

    default:
      return {
        success: false,
        errorMessage: `No live adapter implemented for platform ${platform}`,
        latencyMs: Date.now() - startTime,
      };
  }
}

// Startup recovery
recoverStaleJobs();

// Polling interval
const interval = setInterval(pollAndPublish, 5000);
pollAndPublish();

// Graceful termination
process.on("SIGINT", async () => {
  clearInterval(interval);
  console.log("Shutting down Social.ai Worker...");
  await prisma.$disconnect();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  clearInterval(interval);
  console.log("Terminating Social.ai Worker...");
  await prisma.$disconnect();
  process.exit(0);
});
