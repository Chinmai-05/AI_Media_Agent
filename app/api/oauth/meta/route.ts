import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import {
  buildFacebookLoginAuthUrl,
  createOAuthState,
  FACEBOOK_IG_SCOPES,
  FACEBOOK_PAGE_SCOPES,
  getFacebookLoginConfig,
} from "@/lib/publishing/meta-oauth";

/**
 * GET /api/oauth/meta
 *
 * Initiates the Facebook Login OAuth 2.0 flow:
 *  - platform=FACEBOOK: Facebook Pages discovery & publishing permissions
 *  - platform=INSTAGRAM: Instagram Professional account discovery via linked Facebook Page
 */
const SUPPORTED_PLATFORMS = ["INSTAGRAM", "FACEBOOK"] as const;
type MetaPlatform = (typeof SUPPORTED_PLATFORMS)[number];

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const platform = (searchParams.get("platform") || "FACEBOOK").toUpperCase() as MetaPlatform;
    const reconnect = searchParams.get("reconnect") === "1";

    if (!SUPPORTED_PLATFORMS.includes(platform)) {
      return NextResponse.json(
        {
          error: `Unsupported platform '${platform}'. Supported: ${SUPPORTED_PLATFORMS.join(", ")}`,
        },
        { status: 400 },
      );
    }

    const { appId, redirectUri } = getFacebookLoginConfig();
    if (!appId) {
      return NextResponse.json(
        {
          error:
            "META_APP_ID is not configured. Add it to .env or .env.local and restart the server.",
        },
        { status: 503 },
      );
    }

    const { stateToken, statePayload } = createOAuthState({
      flow: "FACEBOOK_LOGIN",
      platform,
      workspaceId: workspace.id,
      userId: user.id,
    });

    const cookieStore = cookies();
    cookieStore.set("meta_oauth_state", statePayload, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    const scopes = platform === "INSTAGRAM" ? FACEBOOK_IG_SCOPES : FACEBOOK_PAGE_SCOPES;
    const authUrl = buildFacebookLoginAuthUrl({
      appId,
      redirectUri,
      state: stateToken,
      scopes,
      rerequest: reconnect,
    });

    return NextResponse.redirect(authUrl);
  } catch (err: any) {
    console.error("[Facebook Login OAuth] Initiation error:", err?.message || "unknown error");
    return NextResponse.json(
      { error: err?.message || "Failed to initiate Meta Facebook Login flow" },
      { status: 500 },
    );
  }
}
