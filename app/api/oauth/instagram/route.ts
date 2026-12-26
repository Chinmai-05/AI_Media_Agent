import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import {
  buildInstagramLoginAuthUrl,
  createOAuthState,
  getInstagramLoginConfig,
} from "@/lib/publishing/meta-oauth";

/**
 * GET /api/oauth/instagram
 *
 * Initiates the official Instagram API with Instagram Login OAuth 2.0 flow
 * (https://www.instagram.com/oauth/authorize) for Professional (Business / Creator) accounts.
 */
export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { appId, redirectUri } = getInstagramLoginConfig();
    if (!appId) {
      return NextResponse.json(
        {
          error:
            "INSTAGRAM_APP_ID is not configured. Add your Instagram App ID from Meta App Dashboard > Instagram > API setup with Instagram login.",
        },
        { status: 503 },
      );
    }

    const { searchParams } = new URL(request.url);
    const reconnect = searchParams.get("reconnect") === "1";
    const reconnectAccountId = searchParams.get("accountId") || undefined;

    const { stateToken, statePayload } = createOAuthState({
      flow: "INSTAGRAM_LOGIN",
      platform: "INSTAGRAM",
      workspaceId: workspace.id,
      userId: user.id,
      reconnectAccountId,
    });

    const cookieStore = cookies();
    cookieStore.set("ig_oauth_state", statePayload, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    const authUrl = buildInstagramLoginAuthUrl({
      appId,
      redirectUri,
      state: stateToken,
      forceAuthentication: reconnect,
    });

    return NextResponse.redirect(authUrl);
  } catch (err: any) {
    console.error("[Instagram Login OAuth] Initiation error:", err?.message || "unknown error");
    return NextResponse.json(
      { error: err?.message || "Failed to initiate Instagram Login OAuth flow" },
      { status: 500 },
    );
  }
}

