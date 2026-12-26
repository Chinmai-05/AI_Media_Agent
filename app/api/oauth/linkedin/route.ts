import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import {
  buildLinkedInAuthUrl,
  createLinkedInOAuthState,
  getLinkedInConfig,
} from "@/lib/publishing/linkedin-oauth";

/**
 * GET /api/oauth/linkedin
 *
 * Initiates the official LinkedIn OAuth 2.0 flow
 * (https://www.linkedin.com/oauth/v2/authorization) for personal profile
 * and organization company page management & publishing.
 */
export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { clientId, redirectUri } = getLinkedInConfig();
    if (!clientId) {
      return NextResponse.json(
        {
          error:
            "LINKEDIN_CLIENT_ID is not configured. Add your LinkedIn Client ID from LinkedIn Developer Portal > Auth.",
        },
        { status: 503 },
      );
    }

    const { searchParams } = new URL(request.url);
    const reconnectAccountId = searchParams.get("accountId") || undefined;

    const { stateToken, statePayload } = createLinkedInOAuthState({
      workspaceId: workspace.id,
      userId: user.id,
      reconnectAccountId,
    });

    const cookieStore = cookies();
    cookieStore.set("linkedin_oauth_state", statePayload, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    const authUrl = buildLinkedInAuthUrl({
      clientId,
      redirectUri,
      state: stateToken,
    });

    return NextResponse.redirect(authUrl);
  } catch (err: any) {
    console.error("[LinkedIn OAuth] Initiation error:", err?.message || "unknown error");
    return NextResponse.json(
      { error: err?.message || "Failed to initiate LinkedIn OAuth flow" },
      { status: 500 },
    );
  }
}

