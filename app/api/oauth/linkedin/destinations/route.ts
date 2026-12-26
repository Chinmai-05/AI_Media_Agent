import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import { encrypt, decrypt } from "@/lib/security/encryption";
import prisma from "@/lib/db/prisma";

interface LinkedInPendingPayload {
  workspaceId: string;
  userId?: string | null;
  reconnectAccountId?: string | null;
  accessTokenEncrypted: string;
  tokenExpiresIn: number;
  scope: string;
  profile: {
    sub: string;
    urn: string;
    name: string;
    picture?: string | null;
    email?: string | null;
  };
  organizations: Array<{
    id: string;
    urn: string;
    name: string;
    vanityName?: string;
    logoUrl?: string;
    role: string;
  }>;
}

/**
 * GET /api/oauth/linkedin/destinations
 * Returns pending destinations (personal profile + managed company pages) from OAuthPendingSession.
 * Tokens are never returned to the browser.
 */
export async function GET() {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const cookieStore = cookies();
    const sessionId = cookieStore.get("linkedin_selection")?.value;
    if (!sessionId) {
      return NextResponse.json(
        { error: "No pending LinkedIn selection session found. Please reconnect your LinkedIn account." },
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
        { error: "LinkedIn selection session expired. Please reconnect your account." },
        { status: 404 },
      );
    }

    const decrypted = decrypt(session.payloadEncrypted);
    if (!decrypted) {
      return NextResponse.json({ error: "Could not read selection session. Please reconnect." }, { status: 500 });
    }

    const payload = JSON.parse(decrypted) as LinkedInPendingPayload;
    if (payload.workspaceId !== workspace.id) {
      return NextResponse.json({ error: "Workspace mismatch." }, { status: 403 });
    }

    // Safely return destinations without exposing tokens
    return NextResponse.json({
      platform: "LINKEDIN",
      profile: payload.profile,
      organizations: payload.organizations,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to retrieve LinkedIn destinations" },
      { status: 500 },
    );
  }
}

/**
 * POST /api/oauth/linkedin/destinations
 * Connects the selected LinkedIn destination (Personal Profile or Company Page).
 * Body: { destinationType: "PROFILE" | "ORGANIZATION", organizationId?: string, destinationUrn?: string }
 */
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const cookieStore = cookies();
    const sessionId = cookieStore.get("linkedin_selection")?.value;
    if (!sessionId) {
      return NextResponse.json(
        { error: "No pending LinkedIn selection session found. Please reconnect." },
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
        { error: "Selection session expired. Please reconnect your LinkedIn account." },
        { status: 404 },
      );
    }

    const decrypted = decrypt(session.payloadEncrypted);
    if (!decrypted) {
      return NextResponse.json({ error: "Could not read selection session. Please reconnect." }, { status: 500 });
    }

    const payload = JSON.parse(decrypted) as LinkedInPendingPayload;
    const body = await request.json().catch(() => ({}));
    const { destinationType = "PROFILE", organizationId, destinationUrn } = body;

    const rawToken = decrypt(payload.accessTokenEncrypted);
    if (!rawToken) {
      return NextResponse.json({ error: "Failed to resolve access token. Please reconnect." }, { status: 500 });
    }

    const now = new Date();
    const tokenExpiresAt = new Date(now.getTime() + payload.tokenExpiresIn * 1000);
    const encryptedToken = encrypt(rawToken);

    let accountName: string;
    let accountHandle: string;
    let externalId: string;
    let avatarUrl: string | null = null;
    let accountType: "PROFILE" | "ORGANIZATION";
    let tokenType: "LINKEDIN_MEMBER_TOKEN" | "LINKEDIN_ORGANIZATION_TOKEN";
    let linkedPageId: string | null = null;
    let linkedPageName: string | null = null;

    if (destinationType === "ORGANIZATION") {
      const matchOrg = payload.organizations.find(
        (o) => o.id === organizationId || o.urn === destinationUrn || (organizationId && o.urn.endsWith(organizationId)),
      );
      if (!matchOrg) {
        return NextResponse.json(
          { error: "Selected organization was not found in authorized company pages." },
          { status: 400 },
        );
      }
      accountName = matchOrg.name;
      accountHandle = matchOrg.vanityName || matchOrg.id;
      externalId = matchOrg.urn;
      avatarUrl = matchOrg.logoUrl || null;
      accountType = "ORGANIZATION";
      tokenType = "LINKEDIN_ORGANIZATION_TOKEN";
      linkedPageId = matchOrg.id;
      linkedPageName = matchOrg.name;
    } else {
      // Personal Profile
      accountName = payload.profile.name;
      accountHandle = payload.profile.name.toLowerCase().replace(/[^a-z0-9_]/g, "_") || payload.profile.sub;
      externalId = payload.profile.urn;
      avatarUrl = payload.profile.picture || null;
      accountType = "PROFILE";
      tokenType = "LINKEDIN_MEMBER_TOKEN";
    }

    let account;
    if (payload.reconnectAccountId) {
      account = await prisma.socialAccount.findFirst({
        where: { id: payload.reconnectAccountId, workspaceId: workspace.id },
      });
    }

    if (account) {
      account = await prisma.socialAccount.update({
        where: { id: account.id },
        data: {
          accountName,
          accountHandle,
          externalId,
          avatarUrl,
          accountType,
          authProvider: "LINKEDIN_OAUTH",
          linkedPageId,
          linkedPageName,
          status: "CONNECTED",
          permissions: payload.scope || "openid,profile,w_member_social,w_organization_social",
          lastSyncedAt: now,
          lastError: null,
          isDemo: false,
        },
      });

      await prisma.socialAccountCredential.upsert({
        where: { socialAccountId: account.id },
        create: {
          socialAccountId: account.id,
          accessToken: encryptedToken,
          tokenExpiresAt,
          scope: payload.scope,
          authProvider: "LINKEDIN_OAUTH",
          tokenType,
          lastRefreshedAt: now,
          encrypted: true,
        },
        update: {
          accessToken: encryptedToken,
          tokenExpiresAt,
          scope: payload.scope,
          authProvider: "LINKEDIN_OAUTH",
          tokenType,
          lastRefreshedAt: now,
          encrypted: true,
        },
      });
    } else {
      account = await prisma.socialAccount.upsert({
        where: {
          workspaceId_platform_accountHandle: {
            workspaceId: workspace.id,
            platform: "LINKEDIN",
            accountHandle,
          },
        },
        create: {
          workspaceId: workspace.id,
          platform: "LINKEDIN",
          accountHandle,
          accountName,
          avatarUrl,
          externalId,
          followerCount: 0,
          status: "CONNECTED",
          isDemo: false,
          authProvider: "LINKEDIN_OAUTH",
          accountType,
          linkedPageId,
          linkedPageName,
          permissions: payload.scope || "openid,profile,w_member_social,w_organization_social",
          lastSyncedAt: now,
          lastError: null,
          credential: {
            create: {
              accessToken: encryptedToken,
              tokenExpiresAt,
              scope: payload.scope,
              authProvider: "LINKEDIN_OAUTH",
              tokenType,
              lastRefreshedAt: now,
              encrypted: true,
            },
          },
        },
        update: {
          accountName,
          avatarUrl,
          externalId,
          accountType,
          linkedPageId,
          linkedPageName,
          status: "CONNECTED",
          authProvider: "LINKEDIN_OAUTH",
          permissions: payload.scope || "openid,profile,w_member_social,w_organization_social",
          lastSyncedAt: now,
          lastError: null,
          isDemo: false,
        },
      });

      await prisma.socialAccountCredential.upsert({
        where: { socialAccountId: account.id },
        create: {
          socialAccountId: account.id,
          accessToken: encryptedToken,
          tokenExpiresAt,
          scope: payload.scope,
          authProvider: "LINKEDIN_OAUTH",
          tokenType,
          lastRefreshedAt: now,
          encrypted: true,
        },
        update: {
          accessToken: encryptedToken,
          tokenExpiresAt,
          scope: payload.scope,
          authProvider: "LINKEDIN_OAUTH",
          tokenType,
          lastRefreshedAt: now,
          encrypted: true,
        },
      });
    }

    // Clean up pending session and cookie
    await prisma.oAuthPendingSession.deleteMany({
      where: { id: session.id },
    });
    cookieStore.delete("linkedin_selection");

    await prisma.activityLog.create({
      data: {
        workspaceId: workspace.id,
        userId: user.id,
        action: "ACCOUNT_CONNECTED",
        objectType: "SocialAccount",
        objectId: account.id,
        description: `Connected LinkedIn ${accountType === "ORGANIZATION" ? "Company Page" : "personal profile"} (${accountName}) via official OAuth 2.0`,
      },
    });

    return NextResponse.json({
      success: true,
      account: {
        id: account.id,
        platform: account.platform,
        accountHandle: account.accountHandle,
        accountName: account.accountName,
        accountType: account.accountType,
        avatarUrl: account.avatarUrl,
        status: account.status,
      },
    });
  } catch (err: any) {
    console.error("[LinkedIn Destinations] Connection error:", err?.message || "unknown error");
    return NextResponse.json(
      { error: err?.message || "Failed to connect chosen LinkedIn destination" },
      { status: 500 },
    );
  }
}

