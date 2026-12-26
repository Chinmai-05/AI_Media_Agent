import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const {
  cookieMap,
  mockCookieStore,
  mockGetCurrentUser,
  mockGetCurrentWorkspace,
  mockPrisma,
} = vi.hoisted(() => {
  const cookieMap = new Map<string, string>();
  return {
    cookieMap,
    mockCookieStore: {
      get: (name: string) => (cookieMap.has(name) ? { name, value: cookieMap.get(name)! } : undefined),
      set: (name: string, value: string) => {
        cookieMap.set(name, value);
      },
      delete: (name: string) => {
        cookieMap.delete(name);
      },
    },
    mockGetCurrentUser: vi.fn(),
    mockGetCurrentWorkspace: vi.fn(),
    mockPrisma: {
      socialAccount: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      socialAccountCredential: {
        update: vi.fn(),
      },
      oAuthPendingSession: {
        create: vi.fn(),
        findFirst: vi.fn(),
        delete: vi.fn(),
      },
      post: {
        findMany: vi.fn(),
        update: vi.fn(),
      },
      postVariant: {
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      scheduledJob: {
        findMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      publishingAttempt: {
        create: vi.fn(),
        findFirst: vi.fn(),
      },
      notification: {
        findFirst: vi.fn(),
        create: vi.fn(),
      },
      activityLog: {
        create: vi.fn(),
      },
      workspace: {
        findUnique: vi.fn(),
      },
    },
  };
});

vi.mock("next/headers", () => ({
  cookies: () => mockCookieStore,
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
  getCurrentWorkspace: (...args: any[]) => mockGetCurrentWorkspace(...args),
  getCurrentWorkspaceLite: (...args: any[]) => mockGetCurrentWorkspace(...args),
}));

vi.mock("@/lib/db/prisma", () => ({
  default: mockPrisma,
}));

import {
  buildInstagramLoginAuthUrl,
  buildFacebookLoginAuthUrl,
  exchangeInstagramLoginCode,
  exchangeInstagramLongLivedToken,
  refreshInstagramLongLivedToken,
  fetchInstagramLoginProfile,
  fetchFacebookGrantedPermissions,
  createOAuthState,
  verifyOAuthState,
  INSTAGRAM_LOGIN_SCOPES,
  FACEBOOK_PAGE_SCOPES,
  FACEBOOK_IG_SCOPES,
} from "@/lib/publishing/meta-oauth";
import {
  publishToFacebookPage,
  reconcileFacebookPagePublication,
  discoverFacebookPages,
} from "@/lib/publishing/facebook";
import { validateRemoteMediaAccessibility } from "@/lib/publishing/media";
import { executePostVariants } from "@/lib/publishing/orchestrator";
import { resolveTargetAccountForVariant, refreshInstagramTokenIfDue } from "@/lib/publishing/account-resolver";
import { validatePublishRequest, publishToPlatform } from "@/lib/publishing";
import { processDueJobs } from "@/lib/scheduling/queue";
import { encrypt, decrypt } from "@/lib/security/encryption";

import { GET as initiateInstagramOAuth } from "@/app/api/oauth/instagram/route";
import { GET as handleInstagramCallback } from "@/app/api/oauth/instagram/callback/route";
import { GET as initiateMetaOAuth } from "@/app/api/oauth/meta/route";
import { GET as handleMetaCallback } from "@/app/api/oauth/meta/callback/route";
import { GET as listMetaPages, POST as selectMetaPage } from "@/app/api/oauth/meta/pages/route";
import { GET as listAccounts } from "@/app/api/accounts/route";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Meta OAuth Flows, Account Discovery, Security & Publishing Pipeline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieMap.clear();
    vi.stubEnv("AUTH_SECRET", "unit-test-auth-secret-1234567890abcdef");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    vi.stubEnv("INSTAGRAM_APP_ID", "ig-app-123");
    vi.stubEnv("INSTAGRAM_APP_SECRET", "ig-secret-456");
    vi.stubEnv("INSTAGRAM_OAUTH_REDIRECT_URI", "http://localhost:3000/api/oauth/instagram/callback");
    vi.stubEnv("META_APP_ID", "fb-app-789");
    vi.stubEnv("META_APP_SECRET", "fb-secret-xyz");
    vi.stubEnv("META_OAUTH_REDIRECT_URI", "http://localhost:3000/api/oauth/meta/callback");

    mockGetCurrentUser.mockResolvedValue({ id: "user-1", email: "owner@brand.test" });
    mockGetCurrentWorkspace.mockResolvedValue({ id: "ws-1", slug: "brand", name: "Brand Workspace" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  // ── 1. Separate OAuth Configurations & URLs ────────────────────────────────

  it("generates separate OAuth authorization URLs and scopes for Instagram Login vs Facebook Login", () => {
    const igUrl = new URL(
      buildInstagramLoginAuthUrl({
        appId: "ig-app-123",
        redirectUri: "http://localhost:3000/api/oauth/instagram/callback",
        state: "state-ig",
      }),
    );
    expect(igUrl.origin + igUrl.pathname).toBe("https://www.instagram.com/oauth/authorize");
    expect(igUrl.searchParams.get("scope")).toBe(INSTAGRAM_LOGIN_SCOPES.join(","));
    expect(igUrl.searchParams.get("scope")).not.toContain("pages_show_list");
    expect(igUrl.searchParams.get("enable_fb_login")).toBe("0");

    const fbPageUrl = new URL(
      buildFacebookLoginAuthUrl({
        appId: "fb-app-789",
        redirectUri: "http://localhost:3000/api/oauth/meta/callback",
        state: "state-fb",
        scopes: FACEBOOK_PAGE_SCOPES,
      }),
    );
    expect(fbPageUrl.origin).toBe("https://www.facebook.com");
    expect(fbPageUrl.pathname).toMatch(/\/dialog\/oauth$/);
    expect(fbPageUrl.searchParams.get("scope")).toContain("pages_manage_posts");
    expect(fbPageUrl.searchParams.get("scope")).not.toContain("instagram_business_");

    const fbIgUrl = new URL(
      buildFacebookLoginAuthUrl({
        appId: "fb-app-789",
        redirectUri: "http://localhost:3000/api/oauth/meta/callback",
        state: "state-fb-ig",
        scopes: FACEBOOK_IG_SCOPES,
      }),
    );
    expect(fbIgUrl.searchParams.get("scope")).toContain("instagram_content_publish");
    expect(fbIgUrl.searchParams.get("scope")).not.toContain("instagram_business_");
  });

  // ── 2. OAuth State CSRF Validation ─────────────────────────────────────────

  it("rejects missing, mismatched, expired, cross-flow, and cross-workspace OAuth state", () => {
    const { stateToken, statePayload } = createOAuthState({
      flow: "INSTAGRAM_LOGIN",
      platform: "INSTAGRAM",
      workspaceId: "ws-1",
    });

    expect(
      verifyOAuthState({
        rawCookie: undefined,
        suppliedState: stateToken,
        expectedWorkspaceId: "ws-1",
        expectedFlow: "INSTAGRAM_LOGIN",
      }),
    ).toMatchObject({ ok: false, code: "STATE_MISSING" });

    expect(
      verifyOAuthState({
        rawCookie: statePayload,
        suppliedState: "tampered-state",
        expectedWorkspaceId: "ws-1",
        expectedFlow: "INSTAGRAM_LOGIN",
      }),
    ).toMatchObject({ ok: false, code: "STATE_MISMATCH" });

    expect(
      verifyOAuthState({
        rawCookie: statePayload,
        suppliedState: stateToken,
        expectedWorkspaceId: "ws-2",
        expectedFlow: "INSTAGRAM_LOGIN",
      }),
    ).toMatchObject({ ok: false, code: "WORKSPACE_MISMATCH" });

    expect(
      verifyOAuthState({
        rawCookie: statePayload,
        suppliedState: stateToken,
        expectedWorkspaceId: "ws-1",
        expectedFlow: "FACEBOOK_LOGIN",
      }),
    ).toMatchObject({ ok: false, code: "STATE_FLOW_MISMATCH" });

    const expiredPayload = JSON.stringify({ ...JSON.parse(statePayload), ts: Date.now() - 605_000 });
    expect(
      verifyOAuthState({
        rawCookie: expiredPayload,
        suppliedState: stateToken,
        expectedWorkspaceId: "ws-1",
        expectedFlow: "INSTAGRAM_LOGIN",
      }),
    ).toMatchObject({ ok: false, code: "STATE_EXPIRED" });

    expect(
      verifyOAuthState({
        rawCookie: statePayload,
        suppliedState: stateToken,
        expectedWorkspaceId: "ws-1",
        expectedFlow: "INSTAGRAM_LOGIN",
      }),
    ).toMatchObject({ ok: true });
  });

  // ── 3. Instagram Login End-to-End Route Flow ───────────────────────────────

  it("completes official Instagram Login flow, discovers account, encrypts token, and never leaks token in URL", async () => {
    const initRes = await initiateInstagramOAuth(new Request("http://localhost:3000/api/oauth/instagram"));
    expect(initRes.status).toBe(307);
    const redirectLocation = initRes.headers.get("location")!;
    expect(redirectLocation).toMatch(/^https:\/\/www\.instagram\.com\/oauth\/authorize/);
    const state = new URL(redirectLocation).searchParams.get("state")!;
    expect(cookieMap.has("ig_oauth_state")).toBe(true);

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "ig-short-token",
          user_id: "17841400001234567",
          permissions: ["instagram_business_basic", "instagram_business_content_publish"],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "ig-long-lived-secret-token",
          token_type: "bearer",
          expires_in: 5184000,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          user_id: "17841400001234567",
          username: "brew_haven_ig",
          name: "Brew Haven Cafe",
          account_type: "BUSINESS",
          followers_count: 4210,
          profile_picture_url: "https://cdn.example.com/avatar.jpg",
        }),
      );

    mockPrisma.socialAccount.upsert.mockResolvedValueOnce({ id: "acc-ig-1" });

    const cbRes = await handleInstagramCallback(
      new Request(`http://localhost:3000/api/oauth/instagram/callback?code=auth_code_123&state=${state}`),
    );
    expect(cbRes.status).toBe(307);
    const finalLocation = cbRes.headers.get("location")!;
    expect(finalLocation).toContain("oauth_success=INSTAGRAM");
    expect(finalLocation).toContain("handle=brew_haven_ig");
    expect(finalLocation).toContain("auth_provider=INSTAGRAM_LOGIN");
    expect(finalLocation).not.toContain("ig-long-lived-secret-token");
    expect(cookieMap.has("ig_oauth_state")).toBe(false);

    const upsertCall = mockPrisma.socialAccount.upsert.mock.calls[0][0];
    expect(upsertCall.create.authProvider).toBe("INSTAGRAM_LOGIN");
    expect(upsertCall.create.externalId).toBe("17841400001234567");
    expect(upsertCall.create.credential.create.encrypted).toBe(true);
    expect(upsertCall.create.credential.create.accessToken).not.toBe("ig-long-lived-secret-token");
    expect(decrypt(upsertCall.create.credential.create.accessToken)).toBe("ig-long-lived-secret-token");
  });

  it("rejects PERSONAL Instagram accounts and declined Instagram Login permissions", async () => {
    const initRes = await initiateInstagramOAuth(new Request("http://localhost:3000/api/oauth/instagram"));
    const state = new URL(initRes.headers.get("location")!).searchParams.get("state")!;

    // Missing publish permission
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        access_token: "short",
        user_id: "1784",
        permissions: ["instagram_business_basic"],
      }),
    );

    const missingPermRes = await handleInstagramCallback(
      new Request(`http://localhost:3000/api/oauth/instagram/callback?code=c1&state=${state}`),
    );
    expect(missingPermRes.headers.get("location")).toContain("instagram_business_content_publish");
    expect(mockPrisma.socialAccount.upsert).not.toHaveBeenCalled();

    // Re-initiate and test PERSONAL account rejection
    const initRes2 = await initiateInstagramOAuth(new Request("http://localhost:3000/api/oauth/instagram"));
    const state2 = new URL(initRes2.headers.get("location")!).searchParams.get("state")!;
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "short",
          user_id: "1784",
          permissions: ["instagram_business_basic", "instagram_business_content_publish"],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ access_token: "long", expires_in: 5184000 }))
      .mockResolvedValueOnce(
        jsonResponse({
          user_id: "17841499999999",
          username: "personal_user",
          account_type: "PERSONAL",
        }),
      );

    const personalRes = await handleInstagramCallback(
      new Request(`http://localhost:3000/api/oauth/instagram/callback?code=c2&state=${state2}`),
    );
    expect(decodeURIComponent(personalRes.headers.get("location") || "")).toContain(
      "Personal Instagram accounts are not eligible",
    );
    expect(mockPrisma.socialAccount.upsert).not.toHaveBeenCalled();
  });

  // ── 4. Facebook Login Flow, Permission Validation, Page & Linked IG Discovery ─

  it("validates granted Facebook permissions, discovers Pages & linked IG, and persists selected Page safely", async () => {
    const initRes = await initiateMetaOAuth(new Request("http://localhost:3000/api/oauth/meta?platform=FACEBOOK"));
    const state = new URL(initRes.headers.get("location")!).searchParams.get("state")!;

    // First test declined pages_manage_posts
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ access_token: "fb-short" }))
      .mockResolvedValueOnce(jsonResponse({ access_token: "fb-long", expires_in: 5184000 }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            { permission: "pages_show_list", status: "granted" },
            { permission: "pages_read_engagement", status: "granted" },
            { permission: "pages_manage_posts", status: "declined" },
          ],
        }),
      );

    const missingPermCb = await handleMetaCallback(
      new Request(`http://localhost:3000/api/oauth/meta/callback?code=fb_code_1&state=${state}`),
    );
    expect(missingPermCb.headers.get("location")).toContain("pages_manage_posts");

    // Now valid Facebook Login Page discovery
    const initRes2 = await initiateMetaOAuth(new Request("http://localhost:3000/api/oauth/meta?platform=FACEBOOK"));
    const state2 = new URL(initRes2.headers.get("location")!).searchParams.get("state")!;
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ access_token: "fb-short-2" }))
      .mockResolvedValueOnce(jsonResponse({ access_token: "fb-long-2", expires_in: 5184000 }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            { permission: "pages_show_list", status: "granted" },
            { permission: "pages_read_engagement", status: "granted" },
            { permission: "pages_manage_posts", status: "granted" },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              id: "9988776655",
              name: "Brew Haven Official Page",
              access_token: "page-secret-token-9988",
              category: "Coffee Shop",
              followers_count: 8500,
              instagram_business_account: {
                id: "17841455555555",
                username: "brewhaven_linked",
              },
            },
          ],
        }),
      );

    let storedPendingPayload = "";
    mockPrisma.oAuthPendingSession.create.mockImplementationOnce(async ({ data }: any) => {
      storedPendingPayload = data.payloadEncrypted;
      return { id: "pending-sess-1", ...data };
    });

    const fbCbRes = await handleMetaCallback(
      new Request(`http://localhost:3000/api/oauth/meta/callback?code=fb_code_2&state=${state2}`),
    );
    expect(fbCbRes.headers.get("location")).toContain("oauth_step=select_page&platform=FACEBOOK");
    expect(cookieMap.get("meta_fb_selection")).toBe("pending-sess-1");

    // GET /api/oauth/meta/pages must NOT expose tokens
    mockPrisma.oAuthPendingSession.findFirst.mockResolvedValueOnce({
      id: "pending-sess-1",
      workspaceId: "ws-1",
      platform: "FACEBOOK",
      payloadEncrypted: storedPendingPayload,
      expiresAt: new Date(Date.now() + 300_000),
    });

    const pagesRes = await listMetaPages();
    const pagesJson = await pagesRes.json();
    expect(pagesJson.pages).toHaveLength(1);
    expect(pagesJson.pages[0].name).toBe("Brew Haven Official Page");
    expect(pagesJson.pages[0].linkedInstagram.username).toBe("brewhaven_linked");
    expect(JSON.stringify(pagesJson)).not.toContain("page-secret-token-9988");
    expect(JSON.stringify(pagesJson)).not.toContain("fb-long-2");

    // Cross-workspace selection fails
    mockGetCurrentWorkspace.mockResolvedValueOnce({ id: "ws-other", slug: "other" });
    mockPrisma.oAuthPendingSession.findFirst.mockResolvedValueOnce(null);
    const crossWsRes = await selectMetaPage(
      new Request("http://localhost:3000/api/oauth/meta/pages", {
        method: "POST",
        body: JSON.stringify({ pageId: "9988776655" }),
      }),
    );
    expect(crossWsRes.status).toBe(404);

    // Valid selection persists encrypted Page token
    cookieMap.set("meta_fb_selection", "pending-sess-1");
    mockPrisma.oAuthPendingSession.findFirst.mockResolvedValueOnce({
      id: "pending-sess-1",
      workspaceId: "ws-1",
      platform: "FACEBOOK",
      payloadEncrypted: storedPendingPayload,
      expiresAt: new Date(Date.now() + 300_000),
    });
    mockPrisma.oAuthPendingSession.delete.mockResolvedValueOnce({});
    mockPrisma.socialAccount.upsert.mockResolvedValueOnce({ id: "acc-fb-1" });

    const selRes = await selectMetaPage(
      new Request("http://localhost:3000/api/oauth/meta/pages", {
        method: "POST",
        body: JSON.stringify({ pageId: "9988776655" }),
      }),
    );
    expect(selRes.status).toBe(200);
    const fbUpsert = mockPrisma.socialAccount.upsert.mock.calls[0][0];
    expect(fbUpsert.create.platform).toBe("FACEBOOK");
    expect(fbUpsert.create.externalId).toBe("9988776655");
    expect(fbUpsert.create.credential.create.tokenType).toBe("FB_PAGE");
    expect(decrypt(fbUpsert.create.credential.create.accessToken)).toBe("page-secret-token-9988");
  });

  it("discovers and connects a linked Instagram Professional account via Facebook Login", async () => {
    const initRes = await initiateMetaOAuth(new Request("http://localhost:3000/api/oauth/meta?platform=INSTAGRAM"));
    const state = new URL(initRes.headers.get("location")!).searchParams.get("state")!;

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ access_token: "fb-ig-short" }))
      .mockResolvedValueOnce(jsonResponse({ access_token: "fb-ig-long-user-token", expires_in: 5184000 }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            { permission: "instagram_basic", status: "granted" },
            { permission: "instagram_content_publish", status: "granted" },
            { permission: "pages_show_list", status: "granted" },
            { permission: "pages_read_engagement", status: "granted" },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              id: "11223344",
              name: "Coffee Page",
              access_token: "page-tok",
              instagram_business_account: { id: "17841400009999999" },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: "17841400009999999",
          username: "coffee_ig_fb",
          name: "Coffee IG",
          followers_count: 1920,
        }),
      );

    mockPrisma.socialAccount.upsert.mockResolvedValueOnce({ id: "acc-ig-fb-1" });

    const res = await handleMetaCallback(
      new Request(`http://localhost:3000/api/oauth/meta/callback?code=code_ig_fb&state=${state}`),
    );
    expect(res.headers.get("location")).toContain("oauth_success=INSTAGRAM");
    expect(res.headers.get("location")).toContain("auth_provider=FACEBOOK_LOGIN");

    const upsertCall = mockPrisma.socialAccount.upsert.mock.calls[0][0];
    expect(upsertCall.create.authProvider).toBe("FACEBOOK_LOGIN");
    expect(upsertCall.create.linkedPageId).toBe("11223344");
    expect(upsertCall.create.linkedPageName).toBe("Coffee Page");
    expect(decrypt(upsertCall.create.credential.create.accessToken)).toBe("fb-ig-long-user-token");
  });

  // ── 5. Token Refresh, Expiration, and Secret Protection ────────────────────

  it("refreshes Instagram Login tokens when due and flags expired credentials without exposing secrets", async () => {
    const refreshFetch = vi.fn().mockResolvedValueOnce(
      jsonResponse({ access_token: "refreshed-ig-token", expires_in: 5184000 }),
    );
    const refreshed = await refreshInstagramLongLivedToken({
      accessToken: "old-ig-token",
      fetchImpl: refreshFetch,
    });
    expect(refreshed.accessToken).toBe("refreshed-ig-token");

    // Proactive refresh in account-resolver when expiring in 2 days and created 10 days ago
    const oldEncrypted = encrypt("expiring-soon-token");
    mockPrisma.socialAccountCredential.update.mockResolvedValueOnce({});
    mockPrisma.socialAccount.update.mockResolvedValueOnce({});
    const updatedAcc = await refreshInstagramTokenIfDue(
      {
        id: "acc-ig-refresh",
        workspaceId: "ws-1",
        platform: "INSTAGRAM",
        accountHandle: "brand_ig",
        authProvider: "INSTAGRAM_LOGIN",
        status: "CONNECTED",
        isDemo: false,
        createdAt: new Date(Date.now() - 10 * 86_400_000),
        credential: {
          accessToken: oldEncrypted,
          encrypted: true,
          authProvider: "INSTAGRAM_LOGIN",
          tokenExpiresAt: new Date(Date.now() + 2 * 86_400_000),
        },
      },
      vi.fn().mockResolvedValueOnce(jsonResponse({ access_token: "new-proactive-token", expires_in: 5184000 })),
    );
    expect(decrypt(updatedAcc.credential!.accessToken)).toBe("new-proactive-token");

    // Tampered ciphertext returns empty string instead of leaking ciphertext
    expect(decrypt("deadbeef:cafebabe:123456")).toBe("");

    // Expired credential is caught in validatePublishRequest & GET /api/accounts
    const expiredVal = await validatePublishRequest({
      workspaceId: "ws-1",
      post: { id: "p1", workspaceId: "ws-1", mode: "LIVE", status: "DRAFT", requiresApproval: false, approvedAt: null },
      variant: { id: "v1", platform: "INSTAGRAM", caption: "Hello", status: "DRAFT", mediaUrls: "https://cdn.example.com/a.jpg" },
      account: {
        id: "acc-exp",
        workspaceId: "ws-1",
        platform: "INSTAGRAM",
        accountHandle: "brand",
        authProvider: "INSTAGRAM_LOGIN",
        status: "CONNECTED",
        isDemo: false,
        credential: { accessToken: encrypt("secret-tok"), tokenExpiresAt: new Date(Date.now() - 1000) },
      },
      isPublishNow: true,
      isLiveExecution: true,
    });
    expect(expiredVal.isValid).toBe(false);
    expect(expiredVal.code).toBe("ACCOUNT_EXPIRED");

    // GET /api/accounts marks expired tokens EXPIRED and never returns accessToken
    mockPrisma.socialAccount.findMany.mockResolvedValueOnce([
      {
        id: "acc-1",
        workspaceId: "ws-1",
        platform: "INSTAGRAM",
        accountHandle: "brand",
        accountName: "@brand",
        status: "CONNECTED",
        isDemo: false,
        credential: {
          scope: "instagram_business_basic",
          tokenExpiresAt: new Date(Date.now() - 5000),
          authProvider: "INSTAGRAM_LOGIN",
        },
      },
    ]);
    mockPrisma.notification.findFirst.mockResolvedValueOnce(null);
    const listRes = await listAccounts();
    const listJson = await listRes.json();
    expect(listJson.accounts[0].status).toBe("EXPIRED");
    expect(JSON.stringify(listJson)).not.toContain("accessToken");
    expect(mockPrisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: "ACCOUNT_EXPIRED" }),
      }),
    );
  });

  // ── 6. Media Accessibility & Facebook Video Publishing ─────────────────────

  it("validates remote media accessibility and publishes video posts to Facebook Pages", async () => {
    const okHeadFetch = vi.fn().mockResolvedValueOnce(
      new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg", "Content-Length": "102400" } }),
    );
    const okRes = await validateRemoteMediaAccessibility(
      "https://cdn.example.com/photo.jpg",
      { platform: "INSTAGRAM", expectedKind: "image" },
      okHeadFetch,
    );
    expect(okRes.accessible).toBe(true);

    const htmlFetch = vi.fn().mockResolvedValueOnce(
      new Response(null, { status: 200, headers: { "Content-Type": "text/html" } }),
    );
    const badMime = await validateRemoteMediaAccessibility(
      "https://cdn.example.com/photo.jpg",
      { platform: "INSTAGRAM", expectedKind: "image" },
      htmlFetch,
    );
    expect(badMime.accessible).toBe(false);
    expect(badMime.error).toContain("JPEG or PNG");

    const fbVideoFetch = vi.fn().mockResolvedValueOnce(jsonResponse({ id: "video-555", post_id: "123456_555" }));
    const fbRes = await publishToFacebookPage(
      {
        pageAccessToken: "fb-page-token",
        pageId: "123456",
        message: "Watch our roast video!",
        videoUrl: "https://cdn.example.com/roast.mp4",
        videoTitle: "Roast Video",
      },
      fbVideoFetch,
    );
    expect(fbRes).toEqual({ postId: "123456_555", videoId: "video-555" });
    expect(fbVideoFetch.mock.calls[0][0]).toMatch(/^https:\/\/graph-video\.facebook\.com\/v21\.0\/123456\/videos$/);
    expect(fbVideoFetch.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer fb-page-token" });

    // Token must NOT be in URL query strings for discoverFacebookPages either
    const pagesFetch = vi.fn().mockResolvedValueOnce(jsonResponse({ data: [] }));
    await discoverFacebookPages("secret-user-token", pagesFetch);
    expect(String(pagesFetch.mock.calls[0][0])).not.toContain("secret-user-token");
    expect(pagesFetch.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer secret-user-token" });
  });

  // ── 7. Partial Success & Retry Without Duplicate Publishing ────────────────

  it("handles partial publishing success accurately and retries only failed destinations", async () => {
    const igEncrypted = encrypt("ig-valid-token");
    const fbEncrypted = encrypt("fb-invalid-token");

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://cdn.example.com/launch.jpg") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg", "Content-Length": "50000" } });
      }
      if (url.startsWith("https://graph.instagram.com/v26.0/1784140001/media_publish")) {
        return jsonResponse({ id: "ig_pub_777" });
      }
      if (url.startsWith("https://graph.instagram.com/v26.0/ig_cont_1")) {
        return jsonResponse({ status_code: "FINISHED" });
      }
      if (url.startsWith("https://graph.instagram.com/v26.0/1784140001/media")) {
        return jsonResponse({ id: "ig_cont_1" });
      }
      if (url.includes("/999888/photos")) {
        return jsonResponse({ error: { message: "Permissions error", code: 10 } }, 403);
      }
      return jsonResponse({}, 404);
    });

    mockPrisma.publishingAttempt.findFirst.mockResolvedValue(null);
    mockPrisma.postVariant.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.postVariant.update.mockResolvedValue({});
    mockPrisma.publishingAttempt.create.mockResolvedValue({});
    mockPrisma.post.update.mockResolvedValue({});

    const postRecord = {
      id: "post-partial-1",
      workspaceId: "ws-1",
      createdById: "user-1",
      mode: "LIVE",
      status: "PUBLISHING",
      requiresApproval: false,
      approvedAt: null,
      media: [{ mediaAsset: { storageUrl: "https://cdn.example.com/launch.jpg" } }],
      variants: [
        {
          id: "var-ig",
          platform: "INSTAGRAM",
          socialAccountId: "acc-ig-live",
          caption: "Launch day!",
          hashtags: "#coffee",
          mediaUrls: "https://cdn.example.com/launch.jpg",
          status: "DRAFT",
        },
        {
          id: "var-fb",
          platform: "FACEBOOK",
          socialAccountId: "acc-fb-live",
          caption: "Launch day on Facebook!",
          mediaUrls: "https://cdn.example.com/launch.jpg",
          status: "DRAFT",
        },
      ],
      workspace: {
        slug: "brand",
        socialAccounts: [
          {
            id: "acc-ig-live",
            workspaceId: "ws-1",
            platform: "INSTAGRAM",
            accountHandle: "brand_ig",
            accountName: "@brand_ig",
            externalId: "1784140001",
            authProvider: "INSTAGRAM_LOGIN",
            status: "CONNECTED",
            isDemo: false,
            credential: { accessToken: igEncrypted, encrypted: true, authProvider: "INSTAGRAM_LOGIN" },
          },
          {
            id: "acc-fb-live",
            workspaceId: "ws-1",
            platform: "FACEBOOK",
            accountHandle: "999888",
            accountName: "Brand Page",
            externalId: "999888",
            authProvider: "FACEBOOK_LOGIN",
            status: "CONNECTED",
            isDemo: false,
            credential: { accessToken: fbEncrypted, encrypted: true, authProvider: "FACEBOOK_LOGIN" },
          },
        ],
      },
    };

    const exec = await executePostVariants({
      post: postRecord,
      mode: "LIVE",
      isPublishNow: true,
      fetchImpl: mockFetch as any,
    });

    expect(exec.allSucceeded).toBe(false);
    expect(exec.finalPostStatus).toBe("PARTIALLY_PUBLISHED");
    expect(exec.variantResults).toEqual([
      expect.objectContaining({ platform: "INSTAGRAM", status: "PUBLISHED", externalId: "ig_pub_777" }),
      expect.objectContaining({ platform: "FACEBOOK", status: "FAILED" }),
    ]);
    expect(mockPrisma.post.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PARTIALLY_PUBLISHED" }) }),
    );
    expect(mockPrisma.publishingAttempt.create).toHaveBeenCalledTimes(2);

    // Retry ONLY failed FB variant; IG must NOT be re-published
    mockFetch.mockClear();
    const retryPost = {
      ...postRecord,
      status: "PARTIALLY_PUBLISHED",
      variants: [
        { ...postRecord.variants[0], status: "PUBLISHED", externalPostId: "ig_pub_777" },
        { ...postRecord.variants[1], status: "FAILED" },
      ],
    };
    const retryFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://cdn.example.com/launch.jpg") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg" } });
      }
      if (url.includes("/999888/photos")) {
        return jsonResponse({ id: "fb_photo_1", post_id: "999888_12345" });
      }
      throw new Error(`Unexpected call to ${url}`);
    });

    const retryExec = await executePostVariants({
      post: retryPost,
      mode: "LIVE",
      isPublishNow: true,
      variantStatusesToProcess: ["FAILED"],
      fetchImpl: retryFetch as any,
    });
    expect(retryExec.allSucceeded).toBe(true);
    expect(retryExec.finalPostStatus).toBe("PUBLISHED");
    expect(retryFetch).toHaveBeenCalledTimes(2); // HEAD image + FB /photos only; zero IG calls
  });

  // ── 8. Scheduling, Retries, Account Selection & Token Expiry in Worker ─────

  it("processes due scheduled jobs using exact selected account and handles transient retry vs expired token", async () => {
    const fbToken = encrypt("fb-page-tok");

    // Transient 503 on Facebook -> job enters RETRYING without demo fallback
    mockPrisma.scheduledJob.findMany
      .mockResolvedValueOnce([]) // recoverStaleJobs
      .mockResolvedValueOnce([
        {
          id: "job-retry-1",
          postId: "post-sched-1",
          mode: "LIVE",
          attemptCount: 0,
          maxRetries: 3,
          targetAccountId: "acc-fb-2",
          post: {
            id: "post-sched-1",
            workspaceId: "ws-1",
            createdById: "user-1",
            mode: "LIVE",
            status: "SCHEDULED",
            title: "Scheduled FB",
            content: "Scheduled update",
            targetPlatforms: "FACEBOOK",
            requiresApproval: false,
            approvedAt: null,
            media: [],
            variants: [
              {
                id: "v-fb-2",
                platform: "FACEBOOK",
                socialAccountId: "acc-fb-2",
                caption: "Scheduled update to Page 2",
                status: "SCHEDULED",
              },
            ],
            workspace: {
              slug: "brand",
              queuePaused: false,
              socialAccounts: [
                {
                  id: "acc-fb-1",
                  workspaceId: "ws-1",
                  platform: "FACEBOOK",
                  accountHandle: "111",
                  externalId: "111",
                  status: "CONNECTED",
                  isDemo: false,
                  credential: { accessToken: fbToken, encrypted: true },
                },
                {
                  id: "acc-fb-2",
                  workspaceId: "ws-1",
                  platform: "FACEBOOK",
                  accountHandle: "222",
                  externalId: "222",
                  status: "CONNECTED",
                  isDemo: false,
                  credential: { accessToken: fbToken, encrypted: true },
                },
              ],
            },
          },
        },
      ]);
    mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.postVariant.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.publishingAttempt.findFirst.mockResolvedValue(null);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({}, 503));

    const res = await processDueJobs("ws-1");
    expect(res.processedCount).toBe(1);
    expect(res.results[0].success).toBe(false);
    expect(res.results[0].isSimulated).toBe(false);
    // Must have contacted Page 2 (222), NOT Page 1 (111)
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/222/feed");
    expect(mockPrisma.scheduledJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "RETRYING", attemptCount: 1 }),
      }),
    );

    // Now simulate expired token (code 190 / 401) -> permanent failure + ACCOUNT_EXPIRED notification
    vi.clearAllMocks();
    mockPrisma.scheduledJob.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "job-exp-1",
          postId: "post-sched-exp",
          mode: "LIVE",
          attemptCount: 0,
          maxRetries: 3,
          post: {
            id: "post-sched-exp",
            workspaceId: "ws-1",
            createdById: "user-1",
            mode: "LIVE",
            status: "SCHEDULED",
            title: "Expired IG",
            content: "Hello",
            targetPlatforms: "FACEBOOK",
            requiresApproval: false,
            approvedAt: null,
            media: [],
            variants: [
              {
                id: "v-fb-exp",
                platform: "FACEBOOK",
                socialAccountId: "acc-fb-2",
                caption: "Hello Page",
                status: "SCHEDULED",
              },
            ],
            workspace: {
              slug: "brand",
              queuePaused: false,
              socialAccounts: [
                {
                  id: "acc-fb-2",
                  workspaceId: "ws-1",
                  platform: "FACEBOOK",
                  accountHandle: "222",
                  accountName: "Brand Page 2",
                  externalId: "222",
                  status: "CONNECTED",
                  isDemo: false,
                  credential: { accessToken: fbToken, encrypted: true },
                },
              ],
            },
          },
        },
      ]);
    mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.postVariant.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.publishingAttempt.findFirst.mockResolvedValue(null);
    mockPrisma.notification.findFirst.mockResolvedValue(null);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ error: { message: "Token expired", code: 190 } }, 401),
    );

    const expRes = await processDueJobs("ws-1");
    expect(expRes.results[0].success).toBe(false);
    expect(mockPrisma.scheduledJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
    expect(mockPrisma.socialAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "acc-fb-2" },
        data: expect.objectContaining({ status: "EXPIRED" }),
      }),
    );
    expect(mockPrisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: "ACCOUNT_EXPIRED" }),
      }),
    );
  });

  // ── 9. Demo/Live Separation & Account Resolver Isolation ───────────────────

  it("enforces strict demo/live account separation and reconciles uncertain Facebook posts", async () => {
    const liveOnlyAccounts = [
      {
        id: "live-ig",
        workspaceId: "ws-1",
        platform: "INSTAGRAM",
        accountHandle: "real_brand",
        status: "CONNECTED",
        isDemo: false,
        credential: { accessToken: "tok" },
      },
    ];
    // In DEMO mode, must NEVER select a live account
    const demoResolved = resolveTargetAccountForVariant({
      mode: "DEMO",
      workspaceId: "ws-1",
      workspaceSlug: "brand",
      platform: "INSTAGRAM",
      socialAccounts: liveOnlyAccounts,
    });
    expect(demoResolved.isDemo).toBe(true);
    expect(demoResolved.id).toBe("demo-account");

    // In LIVE mode with only demo account, must NOT fall back to demo account
    const liveResolved = resolveTargetAccountForVariant({
      mode: "LIVE",
      workspaceId: "ws-1",
      workspaceSlug: "brand",
      platform: "INSTAGRAM",
      socialAccounts: [{ ...liveOnlyAccounts[0], id: "demo-1", isDemo: true }],
    });
    expect(liveResolved.isDemo).toBe(false);
    expect(liveResolved.id).toBe("no-live-account");

    // INSTAGRAM_LOGIN must NEVER fall back to INSTAGRAM_ACCESS_TOKEN env var
    vi.stubEnv("INSTAGRAM_ACCESS_TOKEN", "legacy-env-token");
    vi.stubEnv("INSTAGRAM_USER_ID", "1784000");
    const igLoginMissingToken = await publishToPlatform({
      platform: "INSTAGRAM",
      caption: "Should not use legacy env token",
      mediaUrls: ["https://cdn.example.com/a.jpg"],
      mode: "LIVE",
      account: {
        id: "ig-login-no-tok",
        accountHandle: "ig_login",
        authProvider: "INSTAGRAM_LOGIN",
        externalId: "1784111",
        isDemo: false,
        status: "CONNECTED",
        credential: null,
      },
    });
    expect(igLoginMissingToken.success).toBe(false);
    expect(igLoginMissingToken.errorMessage).toContain("missing an access token");

    // Reconcile uncertain Facebook Page publication
    const recFetch = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        data: [{ id: "123_987", message: "Confirmed post text", created_time: new Date().toISOString() }],
      }),
    );
    const rec = await reconcileFacebookPagePublication(
      {
        pageAccessToken: "page-tok",
        pageId: "123",
        expectedMessage: "Confirmed post text",
      },
      recFetch,
    );
    expect(rec).toEqual({ outcome: "PUBLISHED", externalId: "123_987", permalink: undefined });
  });
});
