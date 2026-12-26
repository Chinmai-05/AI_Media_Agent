import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { encrypt } from "@/lib/security/encryption";
import prisma from "@/lib/db/prisma";
import { discoverFacebookPages, exchangeForLongLivedToken } from "@/lib/publishing/facebook";
import {
  exchangeFacebookCode,
  fetchFacebookGrantedPermissions,
  fetchInstagramAccountViaFacebook,
  getAppBaseUrl,
  getFacebookLoginConfig,
  REQUIRED_FACEBOOK_IG_PERMISSIONS,
  REQUIRED_FACEBOOK_PAGE_PERMISSIONS,
  verifyOAuthState,
} from "@/lib/publishing/meta-oauth";

/**
 * GET /api/oauth/meta/callback
 *
 * Facebook Login OAuth 2.0 callback handler:
 * 1. Validates CSRF state cookie & workspace session.
 * 2. Exchanges authorization code for short-lived token, then 60-day long-lived token.
 * 3. Inspects granted permissions via /me/permissions.
 * 4. Discovers Facebook Pages (and any linked Instagram Business accounts).
 * 5. Stores encrypted pending selection server-side (OAuthPendingSession) when user selection is needed,
 *    or persists single linked Instagram Professional account immediately.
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
    console.warn(`[Meta OAuth Callback] Authorization denied: ${reason}`);
    return NextResponse.redirect(`${baseRedirect}?oauth_error=${encodeURIComponent(reason)}`);
  }

  const cookieStore = cookies();
  const rawStateCookie = cookieStore.get("meta_oauth_state")?.value;
  cookieStore.delete("meta_oauth_state");

  if (!code || !stateParam) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent("Missing code or state from Meta callback.")}`,
    );
  }

  const workspace = await getCurrentWorkspace();
  if (!workspace) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent("Session mismatch. Please log in and try again.")}`,
    );
  }

  const stateCheck = verifyOAuthState({
    rawCookie: rawStateCookie,
    suppliedState: stateParam,
    expectedWorkspaceId: workspace.id,
    expectedFlow: "FACEBOOK_LOGIN",
  });
  if (!stateCheck.ok) {
    return NextResponse.redirect(`${baseRedirect}?oauth_error=${encodeURIComponent(stateCheck.error)}`);
  }

  const { platform, userId } = stateCheck.state;
  const { appId, appSecret, redirectUri } = getFacebookLoginConfig();
  if (!appId || !appSecret || !redirectUri) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent("Server is missing Meta API credentials. Contact the administrator.")}`,
    );
  }

  let longLivedToken: string;
  let tokenExpiresIn: number;
  try {
    const shortLived = await exchangeFacebookCode({
      code,
      appId,
      appSecret,
      redirectUri,
    });
    const exchanged = await exchangeForLongLivedToken({
      shortLivedToken: shortLived.accessToken,
      appId,
      appSecret,
    });
    longLivedToken = exchanged.accessToken;
    tokenExpiresIn = exchanged.expiresIn;
  } catch (err: any) {
    console.error("[Meta OAuth Callback] Token exchange failed:", err?.message || "unknown error");
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent(`Token exchange failed: ${err?.message || "unknown error"}`)}`,
    );
  }

  // Verify granted permissions via /me/permissions
  let grantedScopes: string[] = [];
  try {
    const perms = await fetchFacebookGrantedPermissions({ accessToken: longLivedToken });
    grantedScopes = perms.granted;
    const required =
      platform === "INSTAGRAM" ? REQUIRED_FACEBOOK_IG_PERMISSIONS : REQUIRED_FACEBOOK_PAGE_PERMISSIONS;
    const missing = required.filter((req) => !grantedScopes.includes(req));
    if (missing.length > 0) {
      return NextResponse.redirect(
        `${baseRedirect}?oauth_error=${encodeURIComponent(
          `Missing required Meta permissions: ${missing.join(", ")}. Please reconnect and grant all requested permissions.`,
        )}`,
      );
    }
  } catch (err: any) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent(`Permission check failed: ${err?.message || "unknown error"}`)}`,
    );
  }

  // Discover Facebook Pages (and any linked Instagram Business accounts)
  let pages;
  try {
    pages = await discoverFacebookPages(longLivedToken);
  } catch (err: any) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent(`Could not retrieve Facebook Pages: ${err?.message || "unknown error"}`)}`,
    );
  }

  if (pages.length === 0) {
    const msg =
      platform === "INSTAGRAM"
        ? "No Facebook Pages found. Instagram discovery via Facebook Login requires an Instagram Professional account linked to a Facebook Page you manage (or use Instagram Login directly)."
        : "No Facebook Pages found. Create or manage a Page before connecting.";
    return NextResponse.redirect(`${baseRedirect}?oauth_error=${encodeURIComponent(msg)}`);
  }

  const encryptedUserToken = encrypt(longLivedToken);
  const scopeStr = grantedScopes.join(",");

  if (platform === "FACEBOOK") {
    const selectionPayload = JSON.stringify({
      workspaceId: workspace.id,
      userToken: encryptedUserToken,
      expiresIn: tokenExpiresIn,
      grantedScopes: scopeStr,
      pages: pages.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        pictureUrl: p.picture?.data?.url,
        followersCount: Number(p.followers_count ?? p.fan_count) || 0,
        pageToken: encrypt(p.access_token),
        linkedInstagram: p.instagram_business_account?.id
          ? {
            id: p.instagram_business_account.id,
            username: p.instagram_business_account.username,
            name: p.instagram_business_account.name,
            profilePictureUrl: p.instagram_business_account.profile_picture_url,
            followersCount: Number(p.instagram_business_account.followers_count) || 0,
          }
          : null,
      })),
    });

    const pending = await prisma.oAuthPendingSession.create({
      data: {
        workspaceId: workspace.id,
        userId: userId || null,
        flow: "FACEBOOK_LOGIN",
        platform: "FACEBOOK",
        payloadEncrypted: encrypt(selectionPayload),
        expiresAt: new Date(Date.now() + 600_000),
      },
    });

    cookieStore.set("meta_fb_selection", pending.id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    return NextResponse.redirect(`${baseRedirect}?oauth_step=select_page&platform=FACEBOOK`);
  }

  if (platform === "INSTAGRAM") {
    const igLinkedPages = pages.filter((p) => Boolean(p.instagram_business_account?.id));
    if (igLinkedPages.length === 0) {
      return NextResponse.redirect(
        `${baseRedirect}?oauth_error=${encodeURIComponent(
          "No Instagram Professional account linked to your Facebook Pages. Link your Instagram Business/Creator account to a Facebook Page, or use 'Connect Instagram (Instagram Login)' directly.",
        )}`,
      );
    }

    if (igLinkedPages.length > 1) {
      const selectionPayload = JSON.stringify({
        workspaceId: workspace.id,
        userToken: encryptedUserToken,
        expiresIn: tokenExpiresIn,
        grantedScopes: scopeStr,
        pages: igLinkedPages.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          pictureUrl: p.picture?.data?.url,
          followersCount: Number(p.followers_count ?? p.fan_count) || 0,
          pageToken: encrypt(p.access_token),
          linkedInstagram: p.instagram_business_account
            ? {
              id: p.instagram_business_account.id,
              username: p.instagram_business_account.username,
              name: p.instagram_business_account.name,
              profilePictureUrl: p.instagram_business_account.profile_picture_url,
              followersCount: Number(p.instagram_business_account.followers_count) || 0,
            }
            : null,
        })),
      });

      const pending = await prisma.oAuthPendingSession.create({
        data: {
          workspaceId: workspace.id,
          userId: userId || null,
          flow: "FACEBOOK_LOGIN",
          platform: "INSTAGRAM",
          payloadEncrypted: encrypt(selectionPayload),
          expiresAt: new Date(Date.now() + 600_000),
        },
      });

      cookieStore.set("meta_fb_selection", pending.id, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 600,
      });

      return NextResponse.redirect(`${baseRedirect}?oauth_step=select_page&platform=INSTAGRAM`);
    }

    // Single linked Instagram Professional account — fetch details and persist
    try {
      const page = igLinkedPages[0];
      const igId = page.instagram_business_account!.id;
      const igProfile = await fetchInstagramAccountViaFacebook({
        igAccountId: igId,
        accessToken: longLivedToken,
      });

      const now = new Date();
      const tokenExpiresAt = new Date(now.getTime() + tokenExpiresIn * 1000);
      const handle = igProfile.username.replace(/^@/, "").toLowerCase();
      const displayName = igProfile.name
        ? `${igProfile.name} (@${igProfile.username})`
        : `@${igProfile.username}`;

      const account = await prisma.socialAccount.upsert({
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
          linkedPageId: page.id,
          linkedPageName: page.name,
          accountType: "BUSINESS",
          permissions: scopeStr,
          lastSyncedAt: now,
          lastError: null,
          credential: {
            create: {
              accessToken: encryptedUserToken,
              tokenExpiresAt,
              scope: scopeStr,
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
          linkedPageId: page.id,
          linkedPageName: page.name,
          accountType: "BUSINESS",
          permissions: scopeStr,
          lastSyncedAt: now,
          lastError: null,
          credential: {
            upsert: {
              create: {
                accessToken: encryptedUserToken,
                tokenExpiresAt,
                scope: scopeStr,
                authProvider: "FACEBOOK_LOGIN",
                tokenType: "FB_USER_LONG",
                lastRefreshedAt: now,
                encrypted: true,
              },
              update: {
                accessToken: encryptedUserToken,
                tokenExpiresAt,
                scope: scopeStr,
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
          userId,
          action: "ACCOUNT_CONNECTED",
          objectType: "SocialAccount",
          objectId: account.id,
          description: `Connected Instagram Professional account @${igProfile.username} via Facebook Page "${page.name}"`,
        },
      });

      return NextResponse.redirect(
        `${baseRedirect}?oauth_success=INSTAGRAM&handle=${encodeURIComponent(igProfile.username)}&auth_provider=FACEBOOK_LOGIN`,
      );
    } catch (err: any) {
      console.error("[Meta OAuth Callback] Instagram discovery failed:", err?.message || "unknown error");
      return NextResponse.redirect(
        `${baseRedirect}?oauth_error=${encodeURIComponent(`Instagram connection failed: ${err?.message || "unknown error"}`)}`,
      );
    }
  }

  return NextResponse.redirect(`${baseRedirect}?oauth_error=${encodeURIComponent("Unsupported platform in callback")}`);
}
