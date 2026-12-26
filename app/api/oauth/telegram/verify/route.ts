import { NextResponse } from "next/server";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { encrypt } from "@/lib/security/encryption";
import { normalizeChannelId } from "@/lib/publishing/telegram";
import prisma from "@/lib/db/prisma";

/**
 * GET /api/oauth/telegram/verify
 *
 * Returns the current Telegram bot and channel verification status for this workspace.
 * Reads from SocialAccount/SocialAccountCredential for workspace-specific configs,
 * or falls back to env vars for server-wide config.
 * Never exposes the bot token.
 *
 * POST /api/oauth/telegram/verify
 * Body: { botToken: string, channelId: string }
 *
 * Verifies and persists a Telegram bot + channel configuration:
 * 1. Calls getMe to confirm the bot token is valid.
 * 2. Calls getChat to confirm the channel exists and is accessible.
 * 3. Sends and deletes a test message to confirm the bot can post.
 * 4. Encrypts the bot token and stores the connection in SocialAccount.
 *
 * Never exposes the bot token after successful storage.
 * Never marks the channel connected unless all three checks pass.
 */

export async function GET() {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Check for a workspace-specific Telegram account first
    const telegramAccount = await prisma.socialAccount.findFirst({
      where: { workspaceId: workspace.id, platform: "TELEGRAM" },
      include: { credential: { select: { tokenExpiresAt: true, scope: true } } },
    });

    if (telegramAccount && !telegramAccount.isDemo) {
      return NextResponse.json({
        connected: telegramAccount.status === "CONNECTED",
        verified: telegramAccount.status === "CONNECTED",
        channelId: telegramAccount.accountHandle,
        accountName: telegramAccount.accountName,
        lastSyncedAt: telegramAccount.lastSyncedAt,
        status: telegramAccount.status,
        isDemo: false,
      });
    }

    // Fall back to env-based status (existing behavior)
    const envToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
    const envChannel = (process.env.TELEGRAM_CHANNEL_ID || "").trim();

    const isEnvConfigured =
      envToken.length > 0 &&
      envToken !== "your_telegram_bot_token" &&
      envChannel.length > 0 &&
      envChannel !== "@your_channel_username";

    if (!isEnvConfigured) {
      return NextResponse.json({ connected: false, verified: false, channelId: null });
    }

    // Verify the env-based token
    let botUsername: string | null = null;
    let tokenValid = false;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const meRes = await fetch(`https://api.telegram.org/bot${envToken}/getMe`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const meData = await meRes.json();
      if (meRes.ok && meData.ok) {
        tokenValid = true;
        botUsername = meData.result?.username || null;
      }
    } catch {
      // Network issue — token status unknown
    }

    return NextResponse.json({
      connected: isEnvConfigured && tokenValid,
      verified: isEnvConfigured && tokenValid,
      channelId: normalizeChannelId(envChannel),
      botUsername,
      isDemo: false,
      source: "env",
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to retrieve Telegram status" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const rawBotToken = (body.botToken || "").trim();
    const rawChannelId = (body.channelId || "").trim();

    if (!rawBotToken) {
      return NextResponse.json({ error: "bot_token is required." }, { status: 400 });
    }
    if (!rawChannelId) {
      return NextResponse.json({ error: "channel_id is required." }, { status: 400 });
    }
    // Basic bot token format validation: NNNNNN:AAAA...
    if (!/^\d+:[A-Za-z0-9_-]{35,}$/.test(rawBotToken)) {
      return NextResponse.json(
        { error: "Invalid bot token format. Obtain the token from @BotFather." },
        { status: 400 },
      );
    }

    const channelId = normalizeChannelId(rawChannelId);

    // ── Step 1: Verify bot token with getMe ─────────────────────────────
    let botUsername: string;
    let botId: number;
    {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const meRes = await fetch(`https://api.telegram.org/bot${rawBotToken}/getMe`, {
          signal: controller.signal,
        });
        clearTimeout(timeout);
        const meData = await meRes.json();
        if (!meRes.ok || !meData.ok) {
          return NextResponse.json(
            {
              error:
                meData.description === "Unauthorized"
                  ? "Invalid Telegram bot token. Please obtain the correct token from @BotFather."
                  : `Telegram rejected the bot token: ${meData.description || meRes.status}`,
            },
            { status: 400 },
          );
        }
        botUsername = meData.result.username;
        botId = meData.result.id;
      } catch (err: any) {
        clearTimeout(timeout);
        return NextResponse.json(
          { error: `Could not reach Telegram API: ${err.message}. Check network and retry.` },
          { status: 503 },
        );
      }
    }

    // ── Step 2: Verify channel accessibility with getChat ───────────────
    {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const chatParams = new URLSearchParams({ chat_id: channelId });
        const chatRes = await fetch(
          `https://api.telegram.org/bot${rawBotToken}/getChat?${chatParams}`,
          { signal: controller.signal },
        );
        clearTimeout(timeout);
        const chatData = await chatRes.json();
        if (!chatRes.ok || !chatData.ok) {
          const desc = (chatData.description || "").toLowerCase();
          if (desc.includes("chat not found")) {
            return NextResponse.json(
              {
                error: `Channel '${channelId}' not found. Ensure the channel username or ID is correct. For public channels, the bot must be a member.`,
              },
              { status: 400 },
            );
          }
          return NextResponse.json(
            { error: `Could not access channel '${channelId}': ${chatData.description || chatRes.status}` },
            { status: 400 },
          );
        }
        const chatType = chatData.result?.type;
        if (chatType !== "channel" && chatType !== "supergroup") {
          return NextResponse.json(
            {
              error: `'${channelId}' is a ${chatType}, not a channel or supergroup. Social.ai only supports publishing to Telegram channels.`,
            },
            { status: 400 },
          );
        }
      } catch (err: any) {
        clearTimeout(timeout);
        return NextResponse.json(
          { error: `Could not verify channel: ${err.message}` },
          { status: 503 },
        );
      }
    }

    // ── Step 3: Test-send and delete a verification message ────────────
    // This confirms the bot has post permission.
    {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const sendRes = await fetch(`https://api.telegram.org/bot${rawBotToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: channelId,
            text: "✅ Social.ai is verifying this channel connection. This message will be deleted automatically.",
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        const sendData = await sendRes.json();

        if (!sendRes.ok || !sendData.ok) {
          const desc = (sendData.description || "").toLowerCase();
          if (desc.includes("have no rights") || desc.includes("not enough rights") || sendRes.status === 403) {
            return NextResponse.json(
              {
                error: `Bot @${botUsername} does not have permission to post in '${channelId}'. Add the bot as a channel Administrator with 'Post Messages' enabled.`,
              },
              { status: 400 },
            );
          }
          return NextResponse.json(
            { error: `Verification message failed: ${sendData.description || sendRes.status}` },
            { status: 400 },
          );
        }

        // Clean up the verification message
        const messageId = sendData.result?.message_id;
        if (messageId) {
          await fetch(`https://api.telegram.org/bot${rawBotToken}/deleteMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: channelId, message_id: messageId }),
          }).catch(() => { /* ignore delete errors */ });
        }
      } catch (err: any) {
        clearTimeout(timeout);
        return NextResponse.json(
          { error: `Verification send failed: ${err.message}` },
          { status: 503 },
        );
      }
    }

    // ── Step 4: Persist the verified connection ─────────────────────────
    const encryptedToken = encrypt(rawBotToken);
    const displayName = `Telegram: ${channelId}`;

    await prisma.socialAccount.upsert({
      where: {
        workspaceId_platform_accountHandle: {
          workspaceId: workspace.id,
          platform: "TELEGRAM",
          accountHandle: channelId.toLowerCase(),
        },
      },
      create: {
        workspaceId: workspace.id,
        platform: "TELEGRAM",
        accountHandle: channelId.toLowerCase(),
        accountName: displayName,
        externalId: channelId,
        status: "CONNECTED",
        isDemo: false,
        permissions: "send_messages",
        lastSyncedAt: new Date(),
        credential: {
          create: {
            accessToken: encryptedToken,
            encrypted: true,
            scope: "send_messages",
          },
        },
      },
      update: {
        accountName: displayName,
        externalId: channelId,
        status: "CONNECTED",
        isDemo: false,
        permissions: "send_messages",
        lastSyncedAt: new Date(),
        credential: {
          upsert: {
            create: {
              accessToken: encryptedToken,
              encrypted: true,
              scope: "send_messages",
            },
            update: {
              accessToken: encryptedToken,
              encrypted: true,
            },
          },
        },
      },
    });

    // Return confirmation without exposing the token
    return NextResponse.json({
      success: true,
      botUsername,
      channelId,
      verified: true,
    });
  } catch (err: any) {
    console.error("[Telegram Verify] Error:", err.message);
    return NextResponse.json({ error: err.message || "Failed to verify Telegram connection" }, { status: 500 });
  }
}
