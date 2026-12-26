import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import { resolveAccessToken } from "@/lib/publishing/credentials";
import { markAccountExpiredAndNotify } from "@/lib/publishing/account-resolver";
import {
  fetchFacebookPageMetadata,
  fetchInstagramAccountViaFacebook,
  fetchInstagramLoginProfile,
} from "@/lib/publishing/meta-oauth";
import { fetchLinkedInMemberProfile } from "@/lib/publishing/linkedin-oauth";

/**
 * POST /api/accounts/[id]/sync
 * Re-synchronizes account profile metadata and validates the stored credential with Meta.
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
      return NextResponse.json({ error: "Demo accounts cannot be synchronized with live Meta APIs." }, { status: 400 });
    }

    const authProvider = account.authProvider || account.credential?.authProvider;
    const platform = account.platform.toUpperCase();
    const token =
      resolveAccessToken(account.credential) ||
      (platform === "INSTAGRAM" && authProvider === "ENV_LEGACY"
        ? process.env.INSTAGRAM_ACCESS_TOKEN?.trim() || null
        : null);
    if (!token) {
      const reason = "No valid credential is stored for this account. Please reconnect.";
      await markAccountExpiredAndNotify({
        accountId: account.id,
        workspaceId: workspace.id,
        userId: user.id,
        platform: account.platform,
        accountName: account.accountName,
        reason,
      });
      return NextResponse.json({ error: reason, status: "EXPIRED" }, { status: 400 });
    }

    try {
      if (
        platform === "INSTAGRAM" &&
        (authProvider === "INSTAGRAM_LOGIN" ||
          (authProvider === "ENV_LEGACY" && token.startsWith("IGA")))
      ) {
        const profile = await fetchInstagramLoginProfile({ accessToken: token });
        const updated = await prisma.socialAccount.update({
          where: { id: account.id },
          data: {
            accountHandle: profile.username.toLowerCase(),
            accountName: profile.name ? `${profile.name} (@${profile.username})` : `@${profile.username}`,
            externalId: profile.instagramUserId,
            avatarUrl: profile.profilePictureUrl || account.avatarUrl,
            followerCount: profile.followersCount,
            accountType: profile.accountType || account.accountType,
            status: "CONNECTED",
            lastError: null,
            lastSyncedAt: new Date(),
          },
        });
        return NextResponse.json({ success: true, account: updated });
      }

      if (platform === "INSTAGRAM") {
        if (!account.externalId) {
          throw new Error("Instagram account ID is missing. Reconnect the account.");
        }
        const profile = await fetchInstagramAccountViaFacebook({
          igAccountId: account.externalId,
          accessToken: token,
        });
        const updated = await prisma.socialAccount.update({
          where: { id: account.id },
          data: {
            accountHandle: profile.username.toLowerCase(),
            accountName: profile.name ? `${profile.name} (@${profile.username})` : `@${profile.username}`,
            avatarUrl: profile.profilePictureUrl || account.avatarUrl,
            followerCount: profile.followersCount,
            status: "CONNECTED",
            lastError: null,
            lastSyncedAt: new Date(),
          },
        });
        return NextResponse.json({ success: true, account: updated });
      }

      if (platform === "FACEBOOK") {
        if (!account.externalId) {
          throw new Error("Facebook Page ID is missing. Reconnect the Page.");
        }
        const page = await fetchFacebookPageMetadata({
          pageId: account.externalId,
          pageAccessToken: token,
        });
        const updated = await prisma.socialAccount.update({
          where: { id: account.id },
          data: {
            accountName: page.name,
            avatarUrl: page.pictureUrl || account.avatarUrl,
            followerCount: page.followersCount,
            status: "CONNECTED",
            lastError: null,
            lastSyncedAt: new Date(),
          },
        });
        return NextResponse.json({ success: true, account: updated });
      }

      if (platform === "LINKEDIN") {
        if (!account.externalId) {
          throw new Error("LinkedIn author URN is missing. Reconnect the account.");
        }

        if (account.accountType === "ORGANIZATION") {
          const orgId = account.linkedPageId || account.externalId.replace("urn:li:organization:", "");
          const orgRes = await fetch(`https://api.linkedin.com/rest/organizations/${orgId}`, {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
              "LinkedIn-Version": "202401",
              "X-Restli-Protocol-Version": "2.0.0",
            },
          });

          if (!orgRes.ok) {
            const isTokenExpired = orgRes.status === 401;
            const err = new Error(`LinkedIn organization sync failed (HTTP ${orgRes.status})`);
            (err as any).isTokenExpired = isTokenExpired;
            (err as any).status = orgRes.status;
            throw err;
          }

          const orgData = await orgRes.json().catch(() => ({}));
          const orgName = orgData.localizedName || account.accountName;
          const logoElements = orgData.logoV2?.["original~"]?.elements;
          let logoUrl = account.avatarUrl;
          if (Array.isArray(logoElements) && logoElements.length > 0) {
            const identifiers = logoElements[0]?.identifiers;
            if (Array.isArray(identifiers) && identifiers.length > 0 && identifiers[0]?.identifier) {
              logoUrl = identifiers[0].identifier;
            }
          }

          const updated = await prisma.socialAccount.update({
            where: { id: account.id },
            data: {
              accountName: orgName,
              avatarUrl: logoUrl,
              status: "CONNECTED",
              lastError: null,
              lastSyncedAt: new Date(),
            },
          });
          return NextResponse.json({ success: true, account: updated });
        } else {
          // Personal profile sync
          const profile = await fetchLinkedInMemberProfile({ accessToken: token });
          const updated = await prisma.socialAccount.update({
            where: { id: account.id },
            data: {
              accountName: profile.name,
              avatarUrl: profile.picture || account.avatarUrl,
              status: "CONNECTED",
              lastError: null,
              lastSyncedAt: new Date(),
            },
          });
          return NextResponse.json({ success: true, account: updated });
        }
      }

      return NextResponse.json(
        { error: `Live sync is not supported for ${platform}.` },
        { status: 400 },
      );
    } catch (syncErr: any) {
      const msg = syncErr?.message || "Sync failed";
      if (syncErr?.isTokenExpired || syncErr?.status === 401) {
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

      await prisma.socialAccount.update({
        where: { id: account.id },
        data: { status: "ERROR", lastError: msg },
      });
      return NextResponse.json({ error: msg, status: "ERROR" }, { status: 400 });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Account sync failed" }, { status: 500 });
  }
}

