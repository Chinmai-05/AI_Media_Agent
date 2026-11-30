import { NextResponse } from "next/server";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import { publishToTelegram, getTelegramConfigStatus } from "@/lib/publishing/telegram";
import prisma from "@/lib/db/prisma";

/**
 * GET /api/telegram/publish
 * Returns connection status of Telegram integration without exposing credentials.
 */
export async function GET() {
  try {
    const status = getTelegramConfigStatus();
    return NextResponse.json({
      configured: status.isConfigured,
      channelId: status.channelId,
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
 * Direct, isolated endpoint to publish a text message or photo post to a Telegram Channel.
 * Accepts:
 * - caption: string
 * - mediaUrl?: string (or mediaUrls: string[])
 * - postId?: string (optional, logs the attempt to the post if present)
 */
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();

    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { caption = "", mediaUrl, mediaUrls = [], postId } = body;

    const urls: string[] = [];
    if (Array.isArray(mediaUrls) && mediaUrls.length > 0) {
      urls.push(...mediaUrls.filter(Boolean));
    } else if (mediaUrl) {
      urls.push(mediaUrl);
    }

    if (!caption.trim() && urls.length === 0) {
      return NextResponse.json(
        { error: "Post must have either a caption or an attached image to publish to Telegram." },
        { status: 400 }
      );
    }

    // Call isolated Telegram publisher
    const result = await publishToTelegram({
      caption,
      mediaUrls: urls,
    });

    // If an associated post ID was passed, record attempt in the database
    if (postId) {
      try {
        await prisma.publishingAttempt.create({
          data: {
            postId,
            platform: "TELEGRAM",
            status: result.success ? "SUCCESS" : "FAILED",
            requestPayload: JSON.stringify({ caption, mediaUrls: urls }),
            responsePayload: JSON.stringify(result.details || {}),
            externalId: result.externalId || null,
            errorMessage: result.errorMessage || null,
            latencyMs: result.latencyMs,
            isSimulated: false,
          },
        });

        if (result.success) {
          // If a TELEGRAM variant exists on this post, mark it published
          await prisma.postVariant.updateMany({
            where: { postId, platform: "TELEGRAM" },
            data: {
              status: "PUBLISHED",
              publishedAt: new Date(),
              externalPostId: result.externalId,
              errorMessage: null,
            },
          });
        }
      } catch (logErr) {
        console.warn("[Telegram Publish Route] Could not record attempt to database:", logErr);
      }
    }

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
