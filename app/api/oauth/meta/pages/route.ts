import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import { encrypt, decrypt } from "@/lib/security/encryption";
import prisma from "@/lib/db/prisma";
import { fetchInstagramAccountViaFacebook } from "@/lib/publishing/meta-oauth";

interface PendingPageEntry {
  id: string;
  name: string;
  category?: string;
  pictureUrl?: string;
  followersCount?: number;
  pageToken: string; // encrypted
  linkedInstagram?: {
    id: string;
    username?: string;
    name?: string;
    profilePictureUrl?: string;
    followersCount?: number;
  } | null;
}

interface PendingPayload {
  workspaceId: string;
  userToken: string; // encrypted
  expiresIn: number;
  grantedScopes: string;
  pages: PendingPageEntry[];
}

/**
 * GET /api/oauth/meta/pages
 * Returns pending Facebook Pages (or IG-linked Pages) from the server-side OAuthPendingSession.
 * Tokens are never returned to the browser.
 *
 * POST /api/oauth/meta/pages
 * Connects the selected Facebook Page (or linked Instagram account).
 * Body: { pageId: string, connectLinkedInstagram?: boolean }
 */
export async function GET() {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const cookieStore = cookies();
    const sessionId = cookieStore.get("meta_fb_selection")?.value;
    if (!sessionId) {
      return NextResponse.json(
        { error: "No pending Meta Page selection found. Please reconnect your Facebook account." },
        { status: 404 },
      );
    }

    const session = await prisma.oAuthPendingSession.findFirst({
      where: {
        id: sessionId,
        workspaceId: workspace.id,
        expiresAt: { gt: new Date() },
      },
    });

    if (!session) {
      return NextResponse.json(
        { error: "Page selection session expired. Please reconnect your Facebook account." },
        { status: 404 },
      );
    }

    const decrypted = decrypt(session.payloadEncrypted);
    if (!decrypted) {
      return NextResponse.json({ error: "Could not read selection session. Please reconnect." }, { status: 500 });
    }

    const payload = JSON.parse(decrypted) as PendingPayload;
    if (payload.workspaceId !== workspace.id) {
      return NextResponse.json({ error: "Workspace mismatch." }, { status: 403 });
    }

    return NextResponse.json({
      platform: session.platform,
      grantedScopes: payload.grantedScopes.split(",").filter(Boolean),
      pages: payload.pages.map(({ id, name, category, pictureUrl, followersCount, linkedInstagram }) => ({
        id,
        name,
        category,
        pictureUrl,
        followersCount: followersCount || 0,
        linkedInstagram: linkedInstagram || null,
      })),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to retrieve Facebook Pages" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { pageId, connectLinkedInstagram = false } = await request.json();
    if (typeof pageId !== "string" || !pageId || !/^\d+$/.test(pageId)) {
      return NextResponse.json(
        { error: "A valid numeric Facebook Page ID is required." },
        { status: 400 },
      );
    }

    const cookieStore = cookies();
    const sessionId = cookieStore.get("meta_fb_selection")?.value;
    cookieStore.delete("meta_fb_selection");

    if (!sessionId) {
      return NextResponse.json(
        { error: "Page selection session expired. Please reconnect your Facebook account." },
        { status: 404 },
      );
    }

    const session = await prisma.oAuthPendingSession.findFirst({
      where: {
        id: sessionId,
        workspaceId: workspace.id,
        expiresAt: { gt: new Date() },
      },
    });

    if (!session) {
      return NextResponse.json(
        { error: "Page selection session expired. Please reconnect your Facebook account." },
        { status: 404 },
      );
    }

    // Delete single-use session
    await prisma.oAuthPendingSession.delete({ where: { id: session.id } }).catch(() => {});

    const decrypted = decrypt(session.payloadEncrypted);
    if (!decrypted) {
      return NextResponse.json({ error: "Could not decrypt selection session. Please reconnect." }, { status: 500 });
    }

    const payload = JSON.parse(decrypted) as PendingPayload;
    if (payload.workspaceId !== workspace.id) {
      return NextResponse.json({ error: "Workspace mismatch." }, { status: 403 });
    }

    const selectedPage = payload.pages.find((p) => p.id === pageId);
    if (!selectedPage) {
      return NextResponse.json(
        { error: `Page ID ${pageId} was not found in the authorized pages list.` },
        { status: 404 },
      );
    }

    const now = new Date();
    const scopeList = payload.grantedScopes.split(",").filter(Boolean);

    if (session.platform === "INSTAGRAM") {
      if (!selectedPage.linkedInstagram?.id) {
        return NextResponse.json(
          { error: `Facebook Page "${selectedPage.name}" does not have a linked Instagram Professional account.` },
          { status: 400 },
        );
      }

      const rawUserToken = decrypt(payload.userToken);
      if (!rawUserToken) {
        return NextResponse.json({ error: "User token could not be decrypted. Please reconnect." }, { status: 500 });
      }

      const igProfile = await fetchInstagramAccountViaFacebook({
        igAccountId: selectedPage.linkedInstagram.id,
        accessToken: rawUserToken,
      });

      const encryptedUserToken = encrypt(rawUserToken);
      const tokenExpiresAt = new Date(now.getTime() + (payload.expiresIn || 5_183_944) * 1000);
      const handle = igProfile.username.replace(/^@/, "").toLowerCase();
      const displayName = igProfile.name
        ? `${igProfile.name} (@${igProfile.username})`
        : `@${igProfile.username}`;

      const igAccount = await prisma.socialAccount.upsert({
        where: {
          workspaceId_platform_accountHandle: {
            workspaceId: workspace.id,
            platform: "INSTAGRAM",
            accountHandle: handle,
          },
        },
        create: {
          workspaceId: workspace.id,
          platform: "INSTAGRAM",
          accountHandle: handle,
          accountName: displayName,
          avatarUrl: igProfile.profilePictureUrl || null,
          externalId: igProfile.id,
          followerCount: igProfile.followersCount,
          status: "CONNECTED",
          isDemo: false,
          authProvider: "FACEBOOK_LOGIN",
          linkedPageId: selectedPage.id,
          linkedPageName: selectedPage.name,
          accountType: "BUSINESS",
          permissions: payload.grantedScopes,
          lastSyncedAt: now,
          lastError: null,
          credential: {
            create: {
              accessToken: encryptedUserToken,
              tokenExpiresAt,
              scope: payload.grantedScopes,
              authProvider: "FACEBOOK_LOGIN",
              tokenType: "FB_USER_LONG",
              lastRefreshedAt: now,
              encrypted: true,
            },
          },
        },
        update: {
          accountName: displayName,
          avatarUrl: igProfile.profilePictureUrl || null,
          externalId: igProfile.id,
          followerCount: igProfile.followersCount,
          status: "CONNECTED",
          isDemo: false,
          authProvider: "FACEBOOK_LOGIN",
          linkedPageId: selectedPage.id,
          linkedPageName: selectedPage.name,
          accountType: "BUSINESS",
          permissions: payload.grantedScopes,
          lastSyncedAt: now,
          lastError: null,
          credential: {
            upsert: {
              create: {
                accessToken: encryptedUserToken,
                tokenExpiresAt,
                scope: payload.grantedScopes,
                authProvider: "FACEBOOK_LOGIN",
                tokenType: "FB_USER_LONG",
                lastRefreshedAt: now,
                encrypted: true,
              },
              update: {
                accessToken: encryptedUserToken,
                tokenExpiresAt,
                scope: payload.grantedScopes,
                authProvider: "FACEBOOK_LOGIN",
                tokenType: "FB_USER_LONG",
                lastRefreshedAt: now,
                encrypted: true,
              },
            },
          },
        },
      });

      await prisma.activityLog.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
          action: "ACCOUNT_CONNECTED",
          objectType: "SocialAccount",
          objectId: igAccount.id,
          description: `Connected Instagram @${igProfile.username} via Facebook Page "${selectedPage.name}"`,
        },
      });

      return NextResponse.json({
        success: true,
        platform: "INSTAGRAM",
        page: { id: selectedPage.id, name: selectedPage.name },
        instagram: { id: igProfile.id, username: igProfile.username },
      });
    }

    // Standard FACEBOOK Page connection
    const rawPageToken = decrypt(selectedPage.pageToken);
    if (!rawPageToken) {
      return NextResponse.json({ error: "Page token could not be decrypted. Please reconnect." }, { status: 500 });
    }
    const encryptedPageToken = encrypt(rawPageToken);

    const fbAccount = await prisma.socialAccount.upsert({
      where: {
        workspaceId_platform_accountHandle: {
          workspaceId: workspace.id,
          platform: "FACEBOOK",
          accountHandle: selectedPage.id,
        },
      },
      create: {
        workspaceId: workspace.id,
        platform: "FACEBOOK",
        accountHandle: selectedPage.id,
        accountName: selectedPage.name,
        externalId: selectedPage.id,
        avatarUrl: selectedPage.pictureUrl || null,
        followerCount: selectedPage.followersCount || 0,
        status: "CONNECTED",
        isDemo: false,
        authProvider: "FACEBOOK_LOGIN",
        linkedPageId: selectedPage.id,
        linkedPageName: selectedPage.name,
        accountType: "PAGE",
        permissions: payload.grantedScopes,
        lastSyncedAt: now,
        lastError: null,
        credential: {
          create: {
            accessToken: encryptedPageToken,
            tokenExpiresAt: null, // Page access tokens derived from long-lived user tokens do not expire unless revoked
            scope: payload.grantedScopes,
            authProvider: "FACEBOOK_LOGIN",
            tokenType: "FB_PAGE",
            lastRefreshedAt: now,
            encrypted: true,
          },
        },
      },
      update: {
        accountName: selectedPage.name,
        externalId: selectedPage.id,
        avatarUrl: selectedPage.pictureUrl || null,
        followerCount: selectedPage.followersCount || 0,
        status: "CONNECTED",
        isDemo: false,
        authProvider: "FACEBOOK_LOGIN",
        linkedPageId: selectedPage.id,
        linkedPageName: selectedPage.name,
        accountType: "PAGE",
        permissions: payload.grantedScopes,
        lastSyncedAt: now,
        lastError: null,
        credential: {
          upsert: {
            create: {
              accessToken: encryptedPageToken,
              tokenExpiresAt: null,
              scope: payload.grantedScopes,
              authProvider: "FACEBOOK_LOGIN",
              tokenType: "FB_PAGE",
              lastRefreshedAt: now,
              encrypted: true,
            },
            update: {
              accessToken: encryptedPageToken,
              tokenExpiresAt: null,
              scope: payload.grantedScopes,
              authProvider: "FACEBOOK_LOGIN",
              tokenType: "FB_PAGE",
              lastRefreshedAt: now,
              encrypted: true,
            },
          },
        },
      },
    });

    await prisma.activityLog.create({
      data: {
        workspaceId: workspace.id,
        userId: user.id,
        action: "ACCOUNT_CONNECTED",
        objectType: "SocialAccount",
        objectId: fbAccount.id,
        description: `Connected Facebook Page "${selectedPage.name}" (${selectedPage.id})`,
      },
    });

    let connectedInstagram: { id: string; username: string } | null = null;
    if (
      connectLinkedInstagram &&
      selectedPage.linkedInstagram?.id &&
      scopeList.includes("instagram_basic") &&
      scopeList.includes("instagram_content_publish")
    ) {
      const rawUserToken = decrypt(payload.userToken);
      if (rawUserToken) {
        const igProfile = await fetchInstagramAccountViaFacebook({
          igAccountId: selectedPage.linkedInstagram.id,
          accessToken: rawUserToken,
        });
        const encryptedUserToken = encrypt(rawUserToken);
        const tokenExpiresAt = new Date(now.getTime() + (payload.expiresIn || 5_183_944) * 1000);
        const handle = igProfile.username.replace(/^@/, "").toLowerCase();
        await prisma.socialAccount.upsert({
          where: {
            workspaceId_platform_accountHandle: {
              workspaceId: workspace.id,
              platform: "INSTAGRAM",
              accountHandle: handle,
            },
          },
          create: {
            workspaceId: workspace.id,
            platform: "INSTAGRAM",
            accountHandle: handle,
            accountName: igProfile.name ? `${igProfile.name} (@${igProfile.username})` : `@${igProfile.username}`,
            avatarUrl: igProfile.profilePictureUrl || null,
            externalId: igProfile.id,
            followerCount: igProfile.followersCount,
            status: "CONNECTED",
            isDemo: false,
            authProvider: "FACEBOOK_LOGIN",
            linkedPageId: selectedPage.id,
            linkedPageName: selectedPage.name,
            accountType: "BUSINESS",
            permissions: payload.grantedScopes,
            lastSyncedAt: now,
            lastError: null,
            credential: {
              create: {
                accessToken: encryptedUserToken,
                tokenExpiresAt,
                scope: payload.grantedScopes,
                authProvider: "FACEBOOK_LOGIN",
                tokenType: "FB_USER_LONG",
                lastRefreshedAt: now,
                encrypted: true,
              },
            },
          },
          update: {
            accountName: igProfile.name ? `${igProfile.name} (@${igProfile.username})` : `@${igProfile.username}`,
            avatarUrl: igProfile.profilePictureUrl || null,
            externalId: igProfile.id,
            followerCount: igProfile.followersCount,
            status: "CONNECTED",
            isDemo: false,
            authProvider: "FACEBOOK_LOGIN",
            linkedPageId: selectedPage.id,
            linkedPageName: selectedPage.name,
            accountType: "BUSINESS",
            permissions: payload.grantedScopes,
            lastSyncedAt: now,
            lastError: null,
            credential: {
              upsert: {
                create: {
                  accessToken: encryptedUserToken,
                  tokenExpiresAt,
                  scope: payload.grantedScopes,
                  authProvider: "FACEBOOK_LOGIN",
                  tokenType: "FB_USER_LONG",
                  lastRefreshedAt: now,
                  encrypted: true,
                },
                update: {
                  accessToken: encryptedUserToken,
                  tokenExpiresAt,
                  scope: payload.grantedScopes,
                  authProvider: "FACEBOOK_LOGIN",
                  tokenType: "FB_USER_LONG",
                  lastRefreshedAt: now,
                  encrypted: true,
                },
              },
            },
          },
        });
        connectedInstagram = { id: igProfile.id, username: igProfile.username };
      }
    }

    return NextResponse.json({
      success: true,
      platform: "FACEBOOK",
      page: { id: selectedPage.id, name: selectedPage.name },
      linkedInstagram: selectedPage.linkedInstagram || null,
      connectedInstagram,
    });
  } catch (err: any) {
    console.error("[Meta Pages] Page selection failed:", err?.message || "unknown error");
    return NextResponse.json(
      { error: err?.message || "Failed to connect Facebook Page" },
      { status: 500 },
    );
  }
}
