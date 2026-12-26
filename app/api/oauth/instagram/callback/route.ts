import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import prisma from "@/lib/db/prisma";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { encrypt } from "@/lib/security/encryption";
import {
  exchangeInstagramLoginCode,
  exchangeInstagramLongLivedToken,
  fetchInstagramLoginProfile,
  getAppBaseUrl,
  getInstagramLoginConfig,
  INSTAGRAM_LOGIN_SCOPES,
  REQUIRED_INSTAGRAM_LOGIN_PERMISSIONS,
  verifyOAuthState,
} from "@/lib/publishing/meta-oauth";

/**
 * GET /api/oauth/instagram/callback
 *
 * Handles the callback from Instagram API with Instagram Login:
 * 1. Validates CSRF state cookie and workspace session.
 * 2. Exchanges authorization code at https://api.instagram.com/oauth/access_token.
 * 3. Exchanges short-lived token for a 60-day long-lived token at https://graph.instagram.com/access_token.
 * 4. Fetches Instagram Professional profile via https://graph.instagram.com/{version}/me.
 * 5. Encrypts token at rest and persists SocialAccount + SocialAccountCredential.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const stateParam = searchParams.get("state");
  const errorParam = searchParams.get("error");
  const errorDescription = searchParams.get("error_description") || searchParams.get("error_reason");

  const baseRedirect = `${getAppBaseUrl()}/dashboard/accounts`;

  if (errorParam) {
    const reason = errorDescription || errorParam;
    console.warn("[Instagram Login Callback] Authorization declined:", reason);
    return NextResponse.redirect(`${baseRedirect}?oauth_error=${encodeURIComponent(reason)}`);
  }

  const cookieStore = cookies();
  const rawStateCookie = cookieStore.get("ig_oauth_state")?.value;
  cookieStore.delete("ig_oauth_state");

  if (!code || !stateParam) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent("Missing authorization code or state from Instagram callback.")}`,
    );
  }

  const workspace = await getCurrentWorkspace();
  if (!workspace) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent("Authentication session required. Please log in and reconnect Instagram.")}`,
    );
  }

  const stateCheck = verifyOAuthState({
    rawCookie: rawStateCookie,
    suppliedState: stateParam,
    expectedWorkspaceId: workspace.id,
    expectedFlow: "INSTAGRAM_LOGIN",
  });
  if (!stateCheck.ok) {
    return NextResponse.redirect(`${baseRedirect}?oauth_error=${encodeURIComponent(stateCheck.error)}`);
  }

  const { appId, appSecret, redirectUri } = getInstagramLoginConfig();
  if (!appId || !appSecret || !redirectUri) {
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent("Server is missing INSTAGRAM_APP_ID or INSTAGRAM_APP_SECRET configuration.")}`,
    );
  }

  try {
    const shortToken = await exchangeInstagramLoginCode({
      code,
      appId,
      appSecret,
      redirectUri,
    });

    if (shortToken.permissions.length > 0) {
      const missing = REQUIRED_INSTAGRAM_LOGIN_PERMISSIONS.filter(
        (perm) => !shortToken.permissions.includes(perm),
      );
      if (missing.length > 0) {
        return NextResponse.redirect(
          `${baseRedirect}?oauth_error=${encodeURIComponent(
            `Missing required Instagram permissions: ${missing.join(", ")}. Please approve all requested permissions when connecting.`,
          )}`,
        );
      }
    }

    const longToken = await exchangeInstagramLongLivedToken({
      shortLivedToken: shortToken.accessToken,
      appSecret,
    });

    const profile = await fetchInstagramLoginProfile({
      accessToken: longToken.accessToken,
    });

    if (profile.accountType === "PERSONAL") {
      return NextResponse.redirect(
        `${baseRedirect}?oauth_error=${encodeURIComponent(
          "Personal Instagram accounts are not eligible for API publishing. Switch your Instagram account to a Business or Creator account and reconnect.",
        )}`,
      );
    }

    const grantedScopes =
      shortToken.permissions.length > 0
        ? shortToken.permissions.join(",")
        : INSTAGRAM_LOGIN_SCOPES.join(",");

    const encryptedToken = encrypt(longToken.accessToken);
    const now = new Date();
    const tokenExpiresAt = new Date(now.getTime() + longToken.expiresIn * 1000);
    const normalizedHandle = profile.username.replace(/^@/, "").toLowerCase();
    const displayName = profile.name ? `${profile.name} (@${profile.username})` : `@${profile.username}`;

    const account = await prisma.socialAccount.upsert({
      where: {
        workspaceId_platform_accountHandle: {
          workspaceId: workspace.id,
          platform: "INSTAGRAM",
          accountHandle: normalizedHandle,
        },
      },
      create: {
        workspaceId: workspace.id,
        platform: "INSTAGRAM",
        accountHandle: normalizedHandle,
        accountName: displayName,
        avatarUrl: profile.profilePictureUrl || null,
        externalId: profile.instagramUserId,
        followerCount: profile.followersCount,
        status: "CONNECTED",
        isDemo: false,
        authProvider: "INSTAGRAM_LOGIN",
        accountType: profile.accountType || "PROFESSIONAL",
        permissions: grantedScopes,
        lastSyncedAt: now,
        lastError: null,
        credential: {
          create: {
            accessToken: encryptedToken,
            tokenExpiresAt,
            scope: grantedScopes,
            authProvider: "INSTAGRAM_LOGIN",
            tokenType: "IG_USER_LONG",
            lastRefreshedAt: now,
            encrypted: true,
          },
        },
      },
      update: {
        accountName: displayName,
        avatarUrl: profile.profilePictureUrl || null,
        externalId: profile.instagramUserId,
        followerCount: profile.followersCount,
        status: "CONNECTED",
        isDemo: false,
        authProvider: "INSTAGRAM_LOGIN",
        accountType: profile.accountType || "PROFESSIONAL",
        permissions: grantedScopes,
        lastSyncedAt: now,
        lastError: null,
        credential: {
          upsert: {
            create: {
              accessToken: encryptedToken,
              tokenExpiresAt,
              scope: grantedScopes,
              authProvider: "INSTAGRAM_LOGIN",
              tokenType: "IG_USER_LONG",
              lastRefreshedAt: now,
              encrypted: true,
            },
            update: {
              accessToken: encryptedToken,
              tokenExpiresAt,
              scope: grantedScopes,
              authProvider: "INSTAGRAM_LOGIN",
              tokenType: "IG_USER_LONG",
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
        userId: stateCheck.state.userId,
        action: "ACCOUNT_CONNECTED",
        objectType: "SocialAccount",
        objectId: account.id,
        description: `Connected Instagram Professional account @${profile.username} via Instagram Login`,
      },
    });

    return NextResponse.redirect(
      `${baseRedirect}?oauth_success=INSTAGRAM&handle=${encodeURIComponent(profile.username)}&auth_provider=INSTAGRAM_LOGIN`,
    );
  } catch (err: any) {
    console.error("[Instagram Login Callback] Failed:", err?.message || "unknown error");
    return NextResponse.redirect(
      `${baseRedirect}?oauth_error=${encodeURIComponent(err?.message || "Instagram Login connection failed.")}`,
    );
  }
}

