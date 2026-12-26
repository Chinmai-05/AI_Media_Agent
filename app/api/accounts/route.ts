import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentUser, getCurrentWorkspaceLite } from "@/lib/auth/session";
import { markAccountExpiredAndNotify } from "@/lib/publishing/account-resolver";

export async function GET() {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rawAccounts = await prisma.socialAccount.findMany({
      where: { workspaceId: workspace.id },
      include: {
        credential: {
          select: {
            scope: true,
            tokenExpiresAt: true,
            authProvider: true,
            tokenType: true,
            lastRefreshedAt: true,
          },
        },
      },
      orderBy: [{ platform: "asc" }, { isDemo: "asc" }, { createdAt: "desc" }],
    });

    const now = Date.now();
    const accounts = await Promise.all(
      rawAccounts.map(async (acc) => {
        if (
          !acc.isDemo &&
          acc.status === "CONNECTED" &&
          acc.credential?.tokenExpiresAt &&
          new Date(acc.credential.tokenExpiresAt).getTime() <= now
        ) {
          const reason = "Stored access token has reached its expiration date. Reconnect to restore publishing.";
          await markAccountExpiredAndNotify({
            accountId: acc.id,
            workspaceId: workspace.id,
            platform: acc.platform,
            accountName: acc.accountName || `@${acc.accountHandle}`,
            reason,
          });
          return { ...acc, status: "EXPIRED", lastError: acc.lastError || reason };
        }
        return acc;
      }),
    );

    const envInstagramConfigured = Boolean(
      process.env.INSTAGRAM_ACCESS_TOKEN?.trim() && process.env.INSTAGRAM_USER_ID?.trim(),
    );

    return NextResponse.json({
      accounts,
      envConfig: {
        instagramConfigured: envInstagramConfigured,
        instagramUserId: envInstagramConfigured ? process.env.INSTAGRAM_USER_ID?.trim() || null : null,
        instagramAuthMethod: process.env.INSTAGRAM_AUTH_METHOD?.trim() || null,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch social accounts" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { platform, handle, isDemo = true } = body;

    if (typeof platform !== "string" || typeof handle !== "string" || !platform || !handle.trim()) {
      return NextResponse.json(
        { error: "Platform and handle are required" },
        { status: 400 }
      );
    }

    const normalizedPlatform = String(platform).toUpperCase();
    if (isDemo === false) {
      if (normalizedPlatform === "INSTAGRAM" && !(
        process.env.INSTAGRAM_ACCESS_TOKEN?.trim() && process.env.INSTAGRAM_USER_ID?.trim()
      )) {
        return NextResponse.json({ error: "Configure INSTAGRAM_ACCESS_TOKEN and INSTAGRAM_USER_ID on the server before connecting a live Instagram account." }, { status: 400 });
      }
      if (normalizedPlatform === "TELEGRAM" && !(
        process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHANNEL_ID?.trim()
      )) {
        return NextResponse.json({ error: "Configure TELEGRAM_BOT_TOKEN and TELEGRAM_CHANNEL_ID on the server before connecting a live Telegram channel." }, { status: 400 });
      }
      if (normalizedPlatform === "LINKEDIN") {
        return NextResponse.json({ error: "Connect live LinkedIn accounts using the official Connect LinkedIn button." }, { status: 400 });
      }
      if (normalizedPlatform !== "INSTAGRAM" && normalizedPlatform !== "TELEGRAM") {
        return NextResponse.json({ error: `Live publishing is not configured for ${normalizedPlatform}. Connect it as a demo account.` }, { status: 400 });
      }
    }

    const cleanHandle = handle.replace(/^@/, "").toLowerCase();
    if (!isDemo && normalizedPlatform === "TELEGRAM") {
      const configuredChannel = (process.env.TELEGRAM_CHANNEL_ID || "").trim();
      const normalizeChannel = (value: string) => /^-?\d+$/.test(value) ? value : value.replace(/^@/, "").toLowerCase();
      if (normalizeChannel(cleanHandle) !== normalizeChannel(configuredChannel)) {
        return NextResponse.json({ error: "The Telegram account handle must match TELEGRAM_CHANNEL_ID configured on the server." }, { status: 400 });
      }
    }
    const envExternalId =
      !isDemo && normalizedPlatform === "INSTAGRAM"
        ? process.env.INSTAGRAM_USER_ID?.trim() || null
        : null;
    const envAuthProvider = !isDemo && normalizedPlatform === "INSTAGRAM" ? "ENV_LEGACY" : null;

    const account = await prisma.socialAccount.upsert({
      where: {
        workspaceId_platform_accountHandle: {
          workspaceId: workspace.id,
          platform: normalizedPlatform,
          accountHandle: cleanHandle,
        },
      },
      create: {
        workspaceId: workspace.id,
        platform: normalizedPlatform,
        accountHandle: cleanHandle,
        accountName: `${workspace.name} (${platform})`,
        externalId: envExternalId,
        authProvider: envAuthProvider,
        accountType: !isDemo && normalizedPlatform === "INSTAGRAM" ? "BUSINESS" : null,
        followerCount: isDemo ? 5420 : 0,
        status: "CONNECTED",
        isDemo,
        lastSyncedAt: new Date(),
      },
      update: {
        status: "CONNECTED",
        isDemo,
        ...(envExternalId ? { externalId: envExternalId } : {}),
        ...(envAuthProvider ? { authProvider: envAuthProvider } : {}),
        lastSyncedAt: new Date(),
      },
    });

    return NextResponse.json({ success: true, account });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to connect account" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const [user, workspace] = await Promise.all([getCurrentUser(), getCurrentWorkspaceLite()]);
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await request.json();
    if (typeof id !== "string" || !id) {
      return NextResponse.json({ error: "Account id is required" }, { status: 400 });
    }

    const account = await prisma.socialAccount.findFirst({
      where: { id, workspaceId: workspace.id },
    });

    if (!account) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    await prisma.socialAccount.delete({ where: { id } });

    await prisma.activityLog.create({
      data: {
        workspaceId: workspace.id,
        userId: user?.id,
        action: "ACCOUNT_DISCONNECTED",
        objectType: "SocialAccount",
        objectId: account.id,
        description: `Disconnected ${account.platform} account (${account.accountName || account.accountHandle})`,
      },
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to disconnect account" },
      { status: 500 }
    );
  }
}
