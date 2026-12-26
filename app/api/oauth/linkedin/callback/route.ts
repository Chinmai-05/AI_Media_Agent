import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { encrypt } from "@/lib/security/encryption";
import prisma from "@/lib/db/prisma";
import {
  discoverLinkedInOrganizations,
  exchangeLinkedInCode,
  fetchLinkedInMemberProfile,
  getAppBaseUrl,
  getLinkedInConfig,
  verifyLinkedInOAuthState,
} from "@/lib/publishing/linkedin-oauth";

/**
 * GET /api/oauth/linkedin/callback
 *
 * LinkedIn OAuth 2.0 callback handler:
 * 1. Validates CSRF state cookie & workspace session.
 * 2. Exchanges authorization code for an access token via /oauth/v2/accessToken.
 * 3. Fetches authorized member's profile via /v2/userinfo.
 * 4. Discovers organization company pages the member manages via /rest/organizationalEntityAcls.
 * 5. If managed organizations are found, stores encrypted pending session in OAuthPendingSession
 *    and redirects to destination selection modal.
 * 6. If no organizations are found, connects personal profile directly.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const stateParam = searchParams.get("state");
  const errorParam = searchParams.get("error");
  const errorDescription = searchParams.get("error_description");

  const baseRedirect = `${getAppBaseUrl()}/dashboard/accounts`;

  if (errorParam) {
    const reason = errorDescription || errorParam;
    console.warn(`[LinkedIn OAuth Callback] Authorization denied: ${reason}`);
    return NextResponse.redirect(`${baseRedirect}?oauth_error=${encodeURIComponent(reason)}`);
  }

  const cookieStore = cookies();
  const rawStateCookie = cookieStore.get("linkedin_oauth_state")?.value;
  cookieStore.delete("linkedin_oauth_state");

  if (!code || !stateParam) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent("Missing code or state from LinkedIn callback.")}`,
    );
  }

  const workspace = await getCurrentWorkspace();
  if (!workspace) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent("Session mismatch. Please log in and try again.")}`,
    );
  }

  const stateCheck = verifyLinkedInOAuthState({
    rawCookie: rawStateCookie,
    suppliedState: stateParam,
    expectedWorkspaceId: workspace.id,
  });
  if (!stateCheck.ok) {
    return NextResponse.redirect(`${baseRedirect}?oauth_error=${encodeURIComponent(stateCheck.error)}`);
  }

  const { reconnectAccountId, userId } = stateCheck.state;
  const { clientId, clientSecret, redirectUri } = getLinkedInConfig();
  if (!clientId || !clientSecret || !redirectUri) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent("Server is missing LinkedIn API credentials. Contact the administrator.")}`,
    );
  }

  let tokenResult;
  try {
    tokenResult = await exchangeLinkedInCode({
      code,
      clientId,
      clientSecret,
      redirectUri,
    });
  } catch (err: any) {
    console.error("[LinkedIn OAuth Callback] Token exchange failed:", err?.message || "unknown error");
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent(`Token exchange failed: ${err?.message || "unknown error"}`)}`,
    );
  }

  let profile;
  try {
    profile = await fetchLinkedInMemberProfile({
      accessToken: tokenResult.accessToken,
    });
  } catch (err: any) {
    console.error("[LinkedIn OAuth Callback] Profile lookup failed:", err?.message || "unknown error");
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent(`Profile lookup failed: ${err?.message || "unknown error"}`)}`,
    );
  }

  // Attempt organization discovery
  let organizations: any[] = [];
  try {
    organizations = await discoverLinkedInOrganizations({
      accessToken: tokenResult.accessToken,
    });
  } catch (err: any) {
    console.warn("[LinkedIn OAuth Callback] Organization discovery non-fatal error:", err?.message || "unknown error");
  }

  // If user has managed organizations, allow selection between personal profile and organization page(s)
  if (organizations.length > 0) {
    const pendingPayload = {
      workspaceId: workspace.id,
      userId: userId || null,
      reconnectAccountId: reconnectAccountId || null,
      accessTokenEncrypted: encrypt(tokenResult.accessToken),
      tokenExpiresIn: tokenResult.expiresIn,
      scope: tokenResult.scope,
      profile: {
        sub: profile.sub,
        urn: profile.urn,
        name: profile.name,
        picture: profile.picture || null,
        email: profile.email || null,
      },
      organizations,
    };

    const pending = await prisma.oAuthPendingSession.create({
      data: {
        workspaceId: workspace.id,
        userId: userId || null,
        flow: "LINKEDIN_OAUTH",
        platform: "LINKEDIN",
        payloadEncrypted: encrypt(JSON.stringify(pendingPayload)),
        expiresAt: new Date(Date.now() + 600_000), // 10 minutes
      },
    });

    cookieStore.set("linkedin_selection", pending.id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    return NextResponse.redirect(`${baseRedirect}?oauth_step=select_destination&platform=LINKEDIN`);
  }

  // Otherwise, directly persist the member's personal profile connection
  try {
    const now = new Date();
    const tokenExpiresAt = new Date(now.getTime() + tokenResult.expiresIn * 1000);
    const handle = profile.name.toLowerCase().replace(/[^a-z0-9_]/g, "_") || profile.sub;
    const encryptedToken = encrypt(tokenResult.accessToken);

    let account;
    if (reconnectAccountId) {
      account = await prisma.socialAccount.findFirst({
        where: { id: reconnectAccountId, workspaceId: workspace.id },
      });
    }

    if (account) {
      await prisma.socialAccount.update({
        where: { id: account.id },
        data: {
          accountName: profile.name,
          accountHandle: handle,
          avatarUrl: profile.picture || account.avatarUrl,
          externalId: profile.urn,
          accountType: "PROFILE",
          authProvider: "LINKEDIN_OAUTH",
          status: "CONNECTED",
          permissions: tokenResult.scope || "openid,profile,w_member_social",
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
          scope: tokenResult.scope,
          authProvider: "LINKEDIN_OAUTH",
          tokenType: "LINKEDIN_MEMBER_TOKEN",
          lastRefreshedAt: now,
          encrypted: true,
        },
        update: {
          accessToken: encryptedToken,
          tokenExpiresAt,
          scope: tokenResult.scope,
          authProvider: "LINKEDIN_OAUTH",
          tokenType: "LINKEDIN_MEMBER_TOKEN",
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
            accountHandle: handle,
          },
        },
        create: {
          workspaceId: workspace.id,
          platform: "LINKEDIN",
          accountHandle: handle,
          accountName: profile.name,
          avatarUrl: profile.picture || null,
          externalId: profile.urn,
          followerCount: 0,
          status: "CONNECTED",
          isDemo: false,
          authProvider: "LINKEDIN_OAUTH",
          accountType: "PROFILE",
          permissions: tokenResult.scope || "openid,profile,w_member_social",
          lastSyncedAt: now,
          lastError: null,
          credential: {
            create: {
              accessToken: encryptedToken,
              tokenExpiresAt,
              scope: tokenResult.scope,
              authProvider: "LINKEDIN_OAUTH",
              tokenType: "LINKEDIN_MEMBER_TOKEN",
              lastRefreshedAt: now,
              encrypted: true,
            },
          },
        },
        update: {
          accountName: profile.name,
          avatarUrl: profile.picture || null,
          externalId: profile.urn,
          accountType: "PROFILE",
          status: "CONNECTED",
          authProvider: "LINKEDIN_OAUTH",
          permissions: tokenResult.scope || "openid,profile,w_member_social",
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
          scope: tokenResult.scope,
          authProvider: "LINKEDIN_OAUTH",
          tokenType: "LINKEDIN_MEMBER_TOKEN",
          lastRefreshedAt: now,
          encrypted: true,
        },
        update: {
          accessToken: encryptedToken,
          tokenExpiresAt,
          scope: tokenResult.scope,
          authProvider: "LINKEDIN_OAUTH",
          tokenType: "LINKEDIN_MEMBER_TOKEN",
          lastRefreshedAt: now,
          encrypted: true,
        },
      });
    }

    await prisma.activityLog.create({
      data: {
        workspaceId: workspace.id,
        userId: userId || undefined,
        action: "ACCOUNT_CONNECTED",
        objectType: "SocialAccount",
        objectId: account.id,
        description: `Connected LinkedIn personal profile (${profile.name}) via official OAuth 2.0`,
      },
    });

    return NextResponse.redirect(`${baseRedirect}?oauth_success=LINKEDIN`);
  } catch (err: any) {
    console.error("[LinkedIn OAuth Callback] Account persistence failed:", err?.message || "unknown error");
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent(`Failed to save connected account: ${err?.message || "unknown error"}`)}`,
    );
  }
}

