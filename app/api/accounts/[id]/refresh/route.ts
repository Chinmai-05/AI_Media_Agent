import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import { encrypt } from "@/lib/security/encryption";
import { resolveAccessToken } from "@/lib/publishing/credentials";
import { markAccountExpiredAndNotify } from "@/lib/publishing/account-resolver";
import { refreshInstagramLongLivedToken } from "@/lib/publishing/meta-oauth";

/**
 * POST /api/accounts/[id]/refresh
 * Refreshes a long-lived Instagram Login token via graph.instagram.com/refresh_access_token.
 */
export async function POST(
  _request: Request,
  { params }: { params: { id: string } },
) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const account = await prisma.socialAccount.findFirst({
      where: { id: params.id, workspaceId: workspace.id },
      include: { credential: true },
    });

    if (!account) {
      return NextResponse.json({ error: "Social account not found" }, { status: 404 });
    }

    if (account.isDemo) {
      return NextResponse.json({ error: "Demo accounts do not hold real OAuth tokens." }, { status: 400 });
    }

    const authProvider = account.authProvider || account.credential?.authProvider;
    if (account.platform.toUpperCase() !== "INSTAGRAM" || authProvider !== "INSTAGRAM_LOGIN") {
      return NextResponse.json(
        {
          error:
            "Token refresh via /refresh_access_token is only supported for accounts connected with Instagram Login. Reconnect via Facebook Login to renew Facebook/Page tokens.",
        },
        { status: 400 },
      );
    }

    const plainToken = resolveAccessToken(account.credential);
    if (!plainToken) {
      return NextResponse.json(
        { error: "Stored Instagram token could not be read. Reconnect via Instagram Login." },
        { status: 400 },
      );
    }

    try {
      const refreshed = await refreshInstagramLongLivedToken({ accessToken: plainToken });
      const now = new Date();
      const newExpiresAt = new Date(now.getTime() + refreshed.expiresIn * 1000);
      const encryptedToken = encrypt(refreshed.accessToken);

      await prisma.socialAccountCredential.update({
        where: { socialAccountId: account.id },
        data: {
          accessToken: encryptedToken,
          tokenExpiresAt: newExpiresAt,
          lastRefreshedAt: now,
          encrypted: true,
        },
      });

      await prisma.socialAccount.update({
        where: { id: account.id },
        data: {
          status: "CONNECTED",
          lastSyncedAt: now,
          lastError: null,
        },
      });

      return NextResponse.json({
        success: true,
        tokenExpiresAt: newExpiresAt.toISOString(),
      });
    } catch (refreshErr: any) {
      const msg = refreshErr?.message || "Token refresh failed.";
      if (refreshErr?.isTokenExpired || refreshErr?.status === 401) {
        await markAccountExpiredAndNotify({
          accountId: account.id,
          workspaceId: workspace.id,
          userId: user.id,
          platform: account.platform,
          accountName: account.accountName,
          reason: msg,
        });
        return NextResponse.json({ error: msg, status: "EXPIRED" }, { status: 401 });
      }
      return NextResponse.json({ error: msg }, { status: 400 });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed to refresh token" }, { status: 500 });
  }
}

