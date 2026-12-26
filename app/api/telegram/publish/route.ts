import { NextResponse } from "next/server";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import { publishToTelegram, getTelegramConfigStatus } from "@/lib/publishing/telegram";
import { validatePostForPlatform } from "@/lib/publishing";
import prisma from "@/lib/db/prisma";

/**
 * GET /api/telegram/publish
 * Returns connection status of Telegram integration without exposing credentials.
 */
export async function GET() {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const status = getTelegramConfigStatus();
    let tokenValid: boolean | null = null;
    let botUsername: string | null = null;
    let tokenError: string | null = null;

    if (status.isConfigured) {
      const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4000);
        const meRes = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
          signal: controller.signal,
        });
        clearTimeout(timeout);
        const meData = await meRes.json();
        if (meRes.ok && meData.ok) {
          tokenValid = true;
          botUsername = meData.result?.username || null;
        } else {
          tokenValid = false;
          tokenError = meData.description || "Invalid Telegram bot token (401 Unauthorized)";
        }
      } catch (e: any) {
        tokenValid = false;
        tokenError = e.message || "Failed to connect to Telegram API";
      }
    }

    return NextResponse.json({
      configured: status.isConfigured,
      channelId: status.channelId,
      tokenValid,
      botUsername,
      tokenError,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to retrieve Telegram configuration status" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/telegram/publish
 * Publish the saved Telegram variant of a live post. Accepts { postId }.
 */
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();

    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { postId } = await request.json();
    if (typeof postId !== "string" || !postId) {
      return NextResponse.json({ error: "postId is required. Save the post before publishing." }, { status: 400 });
    }
    if (workspace.demoMode ?? true) {
      return NextResponse.json({ error: "Switch the workspace to Live mode before publishing to Telegram." }, { status: 409 });
    }

    const post = await prisma.post.findFirst({
      where: { id: postId, workspaceId: workspace.id },
      include: { variants: true, media: { include: { mediaAsset: true }, orderBy: { position: "asc" } } },
    });
    if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });
    if (post.mode !== "LIVE") return NextResponse.json({ error: "This post is not marked for live publishing." }, { status: 409 });
    if (post.requiresApproval && !post.approvedAt) {
      return NextResponse.json({ error: "This post requires approval before it can be published." }, { status: 409 });
    }

    const variant = post.variants.find((item) => item.platform.toUpperCase() === "TELEGRAM");
    if (!variant) return NextResponse.json({ error: "This post has no Telegram variant." }, { status: 400 });
    if (variant.status === "PUBLISHED") return NextResponse.json({ error: "This Telegram variant has already been published." }, { status: 409 });
    if (variant.status === "PUBLISHING" || variant.status === "UNKNOWN") {
      return NextResponse.json({ error: "The Telegram publishing outcome is in progress or unknown. Check the channel before retrying." }, { status: 409 });
    }
    const priorSuccess = await prisma.publishingAttempt.findFirst({
      where: { postId, platform: "TELEGRAM", status: "SUCCESS", isSimulated: false },
    });
    if (priorSuccess) return NextResponse.json({ error: "This post has already been published to Telegram." }, { status: 409 });

    const mediaUrls = variant.mediaUrls
      ? variant.mediaUrls.split(",").filter(Boolean)
      : post.media.map((item) => item.mediaAsset.storageUrl).filter(Boolean);
    const caption = variant.caption;
    const validation = validatePostForPlatform("TELEGRAM", caption, mediaUrls);
    if (!caption.trim() && mediaUrls.length === 0) {
      return NextResponse.json({ error: "Post must have either a caption or an attached image to publish to Telegram." }, { status: 400 });
    }
    if (!validation.isValid) return NextResponse.json({ error: validation.errors.join("; ") }, { status: 400 });

    const claim = await prisma.postVariant.updateMany({
      where: { id: variant.id, status: variant.status },
      data: { status: "PUBLISHING", errorMessage: null },
    });
    if (claim.count !== 1) return NextResponse.json({ error: "This Telegram variant is already being published." }, { status: 409 });

    const result = await publishToTelegram({
      caption,
      mediaUrls,
      userId: user.id,
      postId,
    });

    await prisma.publishingAttempt.create({
      data: {
        postId,
        platform: "TELEGRAM",
        status: result.success ? "SUCCESS" : "FAILED",
        requestPayload: JSON.stringify({ caption, mediaUrls }),
        responsePayload: JSON.stringify(result.details || {}),
        externalId: result.externalId || null,
        errorMessage: result.errorMessage || null,
        latencyMs: result.latencyMs,
        isSimulated: result.isSimulated,
      },
    });
    await prisma.postVariant.update({
      where: { id: variant.id },
      data: result.success
        ? { status: "PUBLISHED", publishedAt: new Date(), externalPostId: result.externalId, errorMessage: null }
        : { status: result.details?.outcomeUnknown ? "UNKNOWN" : "FAILED", errorMessage: result.errorMessage },
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: result.errorMessage || "Telegram publishing failed",
          latencyMs: result.latencyMs,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      isSimulated: false,
      messageId: result.externalId,
      channelId: result.details?.channelId,
      latencyMs: result.latencyMs,
      details: result.details,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to publish post to Telegram" },
      { status: 500 }
    );
  }
}
