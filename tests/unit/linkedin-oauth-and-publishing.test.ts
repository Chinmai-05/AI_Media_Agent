import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
        upsert: vi.fn(),
        update: vi.fn(),
      },
      oAuthPendingSession: {
        create: vi.fn(),
        findFirst: vi.fn(),
        delete: vi.fn(),
        deleteMany: vi.fn(),
      },
      post: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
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
  buildLinkedInAuthUrl,
  createLinkedInOAuthState,
  discoverLinkedInOrganizations,
  exchangeLinkedInCode,
  fetchLinkedInMemberProfile,
  LINKEDIN_SCOPES,
  verifyLinkedInOAuthState,
} from "@/lib/publishing/linkedin-oauth";
import {
  publishToLinkedIn,
  reconcileLinkedInPublication,
} from "@/lib/publishing/linkedin";
import { publishToPlatform, validatePostForPlatform } from "@/lib/publishing/index";
import { validatePublishRequest } from "@/lib/publishing/validation";
import { executePostVariants } from "@/lib/publishing/orchestrator";
import { encrypt } from "@/lib/security/encryption";

describe("LinkedIn OAuth 2.0 & Publishing Integration", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    cookieMap.clear();
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    process.env.LINKEDIN_CLIENT_ID = "test-linkedin-client-id";
    process.env.LINKEDIN_CLIENT_SECRET = "test-linkedin-client-secret";
    process.env.LINKEDIN_REDIRECT_URI = "http://localhost:3000/api/oauth/linkedin/callback";
    process.env.AUTH_SECRET = "test-secret-key-at-least-32-chars-long";

    mockGetCurrentUser.mockResolvedValue({
      id: "usr_123",
      email: "engineer@company.com",
      name: "Lead Engineer",
    });

    mockGetCurrentWorkspace.mockResolvedValue({
      id: "ws_456",
      name: "Acme Corp",
      slug: "acme-corp",
      demoMode: false,
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  // 1. OAuth URL generation and scope verification
  it("builds the official LinkedIn OAuth URL with required member and organization scopes", () => {
    const authUrl = buildLinkedInAuthUrl({
      clientId: "test-client-id",
      redirectUri: "http://localhost:3000/api/oauth/linkedin/callback",
      state: "csrf-state-token-12345",
    });

    const parsed = new URL(authUrl);
    expect(parsed.origin).toBe("https://www.linkedin.com");
    expect(parsed.pathname).toBe("/oauth/v2/authorization");
    expect(parsed.searchParams.get("response_type")).toBe("code");
    expect(parsed.searchParams.get("client_id")).toBe("test-client-id");
    expect(parsed.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/oauth/linkedin/callback");
    expect(parsed.searchParams.get("state")).toBe("csrf-state-token-12345");

    const scopes = parsed.searchParams.get("scope")?.split(" ") || [];
    expect(scopes).toContain("openid");
    expect(scopes).toContain("profile");
    expect(scopes).toContain("email");
    expect(scopes).toContain("w_member_social");
    expect(scopes).toContain("w_organization_social");
    expect(scopes).toContain("r_organization_social");
    expect(scopes).toContain("r_organization_admin");
  });

  // 2. CSRF State Validation
  describe("CSRF state lifecycle and validation", () => {
    it("creates and successfully validates an authentic OAuth state token", () => {
      const { stateToken, statePayload } = createLinkedInOAuthState({
        workspaceId: "ws_456",
        userId: "usr_123",
      });

      const validation = verifyLinkedInOAuthState({
        rawCookie: statePayload,
        suppliedState: stateToken,
        expectedWorkspaceId: "ws_456",
      });

      expect(validation.ok).toBe(true);
      if (validation.ok) {
        expect(validation.state.flow).toBe("LINKEDIN_OAUTH");
        expect(validation.state.platform).toBe("LINKEDIN");
        expect(validation.state.workspaceId).toBe("ws_456");
      }
    });

    it("rejects state when cookie is missing or state does not match", () => {
      const missing = verifyLinkedInOAuthState({
        rawCookie: undefined,
        suppliedState: "some-token",
        expectedWorkspaceId: "ws_456",
      });
      expect(missing.ok).toBe(false);
      if (!missing.ok) {
        expect(missing.code).toBe("STATE_MISSING");
      }

      const { statePayload } = createLinkedInOAuthState({
        workspaceId: "ws_456",
      });
      const mismatch = verifyLinkedInOAuthState({
        rawCookie: statePayload,
        suppliedState: "tampered-token",
        expectedWorkspaceId: "ws_456",
      });
      expect(mismatch.ok).toBe(false);
      if (!mismatch.ok) {
        expect(mismatch.code).toBe("STATE_MISMATCH");
      }
    });

    it("rejects expired states or cross-workspace tampering", () => {
      const expiredPayload = JSON.stringify({
        token: "valid-token",
        flow: "LINKEDIN_OAUTH",
        platform: "LINKEDIN",
        workspaceId: "ws_456",
        ts: Date.now() - 700_000, // 11+ minutes old
      });
      const expired = verifyLinkedInOAuthState({
        rawCookie: expiredPayload,
        suppliedState: "valid-token",
        expectedWorkspaceId: "ws_456",
      });
      expect(expired.ok).toBe(false);
      if (!expired.ok) {
        expect(expired.code).toBe("STATE_EXPIRED");
      }

      const { stateToken, statePayload } = createLinkedInOAuthState({
        workspaceId: "ws_OTHER",
      });
      const workspaceMismatch = verifyLinkedInOAuthState({
        rawCookie: statePayload,
        suppliedState: stateToken,
        expectedWorkspaceId: "ws_456",
      });
      expect(workspaceMismatch.ok).toBe(false);
      if (!workspaceMismatch.ok) {
        expect(workspaceMismatch.code).toBe("WORKSPACE_MISMATCH");
      }
    });
  });

  // 3. Authorization Code Exchange
  it("exchanges authorization code for an access token via /oauth/v2/accessToken", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: "AQX_mock_access_token_linkedin",
        expires_in: 5184000,
        scope: "openid profile email w_member_social",
      }),
    });

    const result = await exchangeLinkedInCode({
      code: "test_authorization_code_123",
      clientId: "test_client_id",
      clientSecret: "test_client_secret",
      redirectUri: "http://localhost:3000/api/oauth/linkedin/callback",
      fetchImpl: mockFetch as any,
    });

    expect(result.accessToken).toBe("AQX_mock_access_token_linkedin");
    expect(result.expiresIn).toBe(5184000);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://www.linkedin.com/oauth/v2/accessToken",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      }),
    );
  });

  // 4. Member Profile Retrieval
  it("retrieves the member profile via OpenID userinfo and constructs urn:li:person", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        sub: "a1b2c3d4",
        name: "Jane Doe",
        given_name: "Jane",
        family_name: "Doe",
        picture: "https://media.licdn.com/dms/image/avatar.jpg",
        email: "jane.doe@example.com",
        email_verified: true,
      }),
    });

    const profile = await fetchLinkedInMemberProfile({
      accessToken: "AQX_token",
      fetchImpl: mockFetch as any,
    });

    expect(profile.sub).toBe("a1b2c3d4");
    expect(profile.urn).toBe("urn:li:person:a1b2c3d4");
    expect(profile.name).toBe("Jane Doe");
    expect(profile.picture).toBe("https://media.licdn.com/dms/image/avatar.jpg");
    expect(profile.email).toBe("jane.doe@example.com");
  });

  // 5. Organization Discovery
  it("discovers managed LinkedIn organizations and fetches organization details", async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("organizationalEntityAcls")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            elements: [
              {
                organizationalTarget: "urn:li:organization:987654",
                role: "ADMINISTRATOR",
                state: "APPROVED",
              },
              {
                organizationalTarget: "urn:li:organization:112233",
                role: "DIRECT_SPONSORED_CONTENT_POSTER",
                state: "APPROVED",
              },
            ],
          }),
        };
      }
      if (url.includes("/organizations/987654")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 987654,
            localizedName: "Acme Innovations Inc.",
            vanityName: "acme-innovations",
            logoV2: {
              "original~": {
                elements: [
                  { identifiers: [{ identifier: "https://media.licdn.com/org-logo-987654.png" }] },
                ],
              },
            },
          }),
        };
      }
      if (url.includes("/organizations/112233")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 112233,
            localizedName: "Acme Labs",
            vanityName: "acme-labs",
          }),
        };
      }
      return { ok: false, status: 404 };
    });

    const orgs = await discoverLinkedInOrganizations({
      accessToken: "AQX_token",
      fetchImpl: mockFetch as any,
    });

    expect(orgs).toHaveLength(2);
    expect(orgs[0].urn).toBe("urn:li:organization:987654");
    expect(orgs[0].name).toBe("Acme Innovations Inc.");
    expect(orgs[0].vanityName).toBe("acme-innovations");
    expect(orgs[0].logoUrl).toBe("https://media.licdn.com/org-logo-987654.png");
    expect(orgs[1].urn).toBe("urn:li:organization:112233");
    expect(orgs[1].name).toBe("Acme Labs");
  });

  // 6. Publishing Adapter: Text Posts
  describe("LinkedIn publishing adapter", () => {
    it("publishes a text post to a personal profile and records the post ID", async () => {
      const mockFetch = vi.fn().mockImplementation(async (url: string, opts: any) => {
        if (url === "https://api.linkedin.com/rest/posts") {
          const body = JSON.parse(opts.body);
          expect(body.author).toBe("urn:li:person:user_456");
          expect(body.commentary).toBe("Exciting update from Social.ai! #Tech");
          expect(body.visibility).toBe("PUBLIC");
          expect(body.lifecycleState).toBe("PUBLISHED");

          return {
            ok: true,
            status: 201,
            headers: new Headers({ "x-restli-id": "urn:li:share:777888999" }),
            json: async () => ({}),
          };
        }
        return { ok: false, status: 404 };
      });

      const result = await publishToLinkedIn(
        {
          accessToken: "AQX_token",
          authorUrn: "urn:li:person:user_456",
          caption: "Exciting update from Social.ai! #Tech",
        },
        mockFetch as any,
      );

      expect(result.postId).toBe("urn:li:share:777888999");
      expect(result.authorUrn).toBe("urn:li:person:user_456");
    });

    it("publishes a text post to an authorized Company Page", async () => {
      const mockFetch = vi.fn().mockImplementation(async (url: string, opts: any) => {
        if (url === "https://api.linkedin.com/rest/posts") {
          const body = JSON.parse(opts.body);
          expect(body.author).toBe("urn:li:organization:987654");
          return {
            ok: true,
            status: 201,
            headers: new Headers({ "x-restli-id": "urn:li:ugcPost:12345678" }),
            json: async () => ({}),
          };
        }
        return { ok: false, status: 404 };
      });

      const result = await publishToLinkedIn(
        {
          accessToken: "AQX_token",
          authorUrn: "urn:li:organization:987654",
          caption: "Official announcement from Acme Innovations.",
        },
        mockFetch as any,
      );

      expect(result.postId).toBe("urn:li:ugcPost:12345678");
    });

    // 7. Image Upload & Publishing
    it("initializes upload, transfers image binary, and publishes an image post", async () => {
      const mockFetch = vi.fn().mockImplementation(async (url: string, opts: any) => {
        if (url === "https://api.linkedin.com/rest/images?action=initializeUpload") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              value: {
                uploadUrl: "https://upload.linkedin.com/dms/media/upload123",
                image: "urn:li:image:D5600AQG_mock_img",
              },
            }),
          };
        }
        if (url === "https://images.example.com/banner.jpg") {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ "content-type": "image/jpeg" }),
            arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
          };
        }
        if (url === "https://upload.linkedin.com/dms/media/upload123") {
          expect(opts.method).toBe("PUT");
          return { ok: true, status: 201, json: async () => ({}) };
        }
        if (url === "https://api.linkedin.com/rest/posts") {
          const body = JSON.parse(opts.body);
          expect(body.content?.media?.id).toBe("urn:li:image:D5600AQG_mock_img");
          return {
            ok: true,
            status: 201,
            headers: new Headers({ "x-restli-id": "urn:li:share:998877" }),
            json: async () => ({}),
          };
        }
        return { ok: false, status: 404 };
      });

      const result = await publishToLinkedIn(
        {
          accessToken: "AQX_token",
          authorUrn: "urn:li:person:user_456",
          caption: "Check out our visual post!",
          mediaUrls: ["https://images.example.com/banner.jpg"],
        },
        mockFetch as any,
      );

      expect(result.postId).toBe("urn:li:share:998877");
      expect(result.mediaCount).toBe(1);
    });

    // 8. Video Upload & Publishing
    it("initializes upload, uploads video parts, polls status, and publishes video post", async () => {
      let pollCount = 0;
      const mockFetch = vi.fn().mockImplementation(async (url: string, opts: any) => {
        if (url === "https://api.linkedin.com/rest/videos?action=initializeUpload") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              value: {
                uploadInstructions: [{ uploadUrl: "https://upload.linkedin.com/video/part1", firstByte: 0, lastByte: 999 }],
                video: "urn:li:video:V12345678",
                uploadToken: "mock_upload_token",
              },
            }),
          };
        }
        if (url === "https://media.example.com/demo.mp4") {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ "content-type": "video/mp4" }),
            arrayBuffer: async () => new Uint8Array(1000).buffer,
          };
        }
        if (url === "https://upload.linkedin.com/video/part1") {
          return {
            ok: true,
            status: 201,
            headers: new Headers({ etag: '"part_etag_1"' }),
            json: async () => ({}),
          };
        }
        if (url === "https://api.linkedin.com/rest/videos?action=finalizeUpload") {
          return { ok: true, status: 200, json: async () => ({}) };
        }
        if (url.includes("/rest/videos/")) {
          pollCount++;
          return {
            ok: true,
            status: 200,
            json: async () => ({ status: pollCount >= 2 ? "AVAILABLE" : "WAITING_UPLOAD" }),
          };
        }
        if (url === "https://api.linkedin.com/rest/posts") {
          const body = JSON.parse(opts.body);
          expect(body.content?.media?.id).toBe("urn:li:video:V12345678");
          return {
            ok: true,
            status: 201,
            headers: new Headers({ "x-restli-id": "urn:li:share:video_post_111" }),
            json: async () => ({}),
          };
        }
        return { ok: false, status: 404 };
      });

      const result = await publishToLinkedIn(
        {
          accessToken: "AQX_token",
          authorUrn: "urn:li:person:user_456",
          caption: "Watch our product demo!",
          mediaUrls: ["https://media.example.com/demo.mp4"],
        },
        mockFetch as any,
      );

      expect(result.postId).toBe("urn:li:share:video_post_111");
    });

    // 9. Error classification (Expired Token, Rate Limit, Timeout)
    it("correctly flags 401 Unauthorized as isTokenExpired: true and 429 as retryable: true", async () => {
      const mock401 = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ message: "The access token provided has expired." }),
      });

      await expect(
        publishToLinkedIn(
          { accessToken: "expired", authorUrn: "urn:li:person:1", caption: "Hello" },
          mock401 as any,
        ),
      ).rejects.toMatchObject({
        isTokenExpired: true,
        status: 401,
      });

      const mock429 = vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({ message: "Rate limit exceeded" }),
      });

      await expect(
        publishToLinkedIn(
          { accessToken: "rate-limited", authorUrn: "urn:li:person:1", caption: "Hello" },
          mock429 as any,
        ),
      ).rejects.toMatchObject({
        retryable: true,
        status: 429,
      });
    });

    // 10. Reconcile Functionality
    it("reconciles uncertain outcome after network timeout by finding confirmed post", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          elements: [
            {
              id: "urn:li:share:reconciled_999",
              commentary: "Important company update via Social.ai",
            },
          ],
        }),
      });

      const reconciliation = await reconcileLinkedInPublication(
        {
          accessToken: "AQX_token",
          authorUrn: "urn:li:organization:123",
          expectedCommentary: "Important company update via Social.ai",
        },
        mockFetch as any,
      );

      expect(reconciliation.confirmed).toBe(true);
      expect(reconciliation.postId).toBe("urn:li:share:reconciled_999");
    });
  });

  // 11. Pipeline Integration & Multi-Destination Partial Success
  describe("Social.ai Pipeline & Multi-Platform Partial Publishing", () => {
    it("handles partial success correctly when Instagram succeeds and LinkedIn fails", async () => {
      const mockPost = {
        id: "post_multi_1",
        workspaceId: "ws_456",
        createdById: "usr_123",
        mode: "LIVE",
        status: "SCHEDULED",
        requiresApproval: false,
        approvedAt: new Date(),
        variants: [
          {
            id: "var_ig",
            platform: "INSTAGRAM",
            caption: "Instagram visual update",
            status: "SCHEDULED",
            mediaUrls: "https://images.example.com/sample.jpg",
          },
          {
            id: "var_li",
            platform: "LINKEDIN",
            caption: "LinkedIn professional update",
            status: "SCHEDULED",
            mediaUrls: "",
          },
        ],
        workspace: {
          id: "ws_456",
          slug: "acme-corp",
          socialAccounts: [
            {
              id: "acc_ig",
              workspaceId: "ws_456",
              platform: "INSTAGRAM",
              accountHandle: "acme_ig",
              externalId: "17841400000000001",
              status: "CONNECTED",
              isDemo: false,
              credential: {
                accessToken: encrypt("ig_token_abc"),
                encrypted: true,
              },
            },
            {
              id: "acc_li",
              workspaceId: "ws_456",
              platform: "LINKEDIN",
              accountHandle: "acme_li",
              externalId: "urn:li:person:li_user_456",
              status: "CONNECTED",
              isDemo: false,
              credential: {
                accessToken: encrypt("li_token_def"),
                encrypted: true,
              },
            },
          ],
        },
      };

      mockPrisma.publishingAttempt.findFirst.mockResolvedValue(null);
      mockPrisma.postVariant.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.publishingAttempt.create.mockResolvedValue({});
      mockPrisma.postVariant.update.mockResolvedValue({});
      mockPrisma.post.update.mockResolvedValue({});

      // Mock fetch: Instagram media accessibility check succeeds, Instagram publish succeeds, LinkedIn fails with 401
      const mockFetch = vi.fn().mockImplementation(async (url: string) => {
        // Media accessibility probe
        if (url.includes("sample.jpg")) {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ "content-type": "image/jpeg", "content-length": "50000" }),
          };
        }
        // Instagram Container creation
        if (url.includes("/media") && !url.includes("media_publish")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ id: "ig_container_999" }),
          };
        }
        // Instagram Container status check
        if (url.includes("ig_container_999")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ status_code: "FINISHED" }),
          };
        }
        // Instagram Publish
        if (url.includes("media_publish")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ id: "ig_media_final_888" }),
          };
        }
        // LinkedIn posts endpoint returns 401 expired
        if (url.includes("/rest/posts")) {
          return {
            ok: false,
            status: 401,
            json: async () => ({ message: "Token has expired." }),
          };
        }
        return { ok: false, status: 404 };
      });

      const outcome = await executePostVariants({
        post: mockPost,
        mode: "LIVE",
        isPublishNow: true,
        userId: "usr_123",
        fetchImpl: mockFetch as any,
      });

      // Crucial requirement: Partial success must set finalPostStatus to PARTIALLY_PUBLISHED, NOT PUBLISHED!
      expect(outcome.finalPostStatus).toBe("PARTIALLY_PUBLISHED");
      expect(outcome.allSucceeded).toBe(false);

      const igResult = outcome.variantResults.find((r) => r.platform === "INSTAGRAM");
      const liResult = outcome.variantResults.find((r) => r.platform === "LINKEDIN");

      expect(igResult?.status).toBe("PUBLISHED");
      expect(igResult?.externalId).toBe("ig_media_final_888");
      expect(liResult?.status).toBe("FAILED");
      expect(liResult?.errorMessage).toContain("expired");

      // Verify post table was updated to PARTIALLY_PUBLISHED
      expect(mockPrisma.post.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "post_multi_1" },
          data: expect.objectContaining({ status: "PARTIALLY_PUBLISHED" }),
        }),
      );
    });

    // 12. Duplicate Publishing Prevention
    it("prevents duplicate execution when a variant is already PUBLISHED", async () => {
      const post = {
        id: "post_dup_check",
        workspaceId: "ws_456",
        mode: "LIVE",
        status: "PUBLISHED",
        requiresApproval: false,
        approvedAt: new Date(),
      };
      const variant = {
        id: "var_dup",
        platform: "LINKEDIN",
        caption: "Already published content",
        status: "PUBLISHED",
      };
      const account = {
        id: "acc_li_1",
        workspaceId: "ws_456",
        platform: "LINKEDIN",
        accountHandle: "acme_org",
        externalId: "urn:li:organization:123",
        status: "CONNECTED",
        isDemo: false,
        credential: { accessToken: "token" },
      };

      const val = await validatePublishRequest({
        workspaceId: "ws_456",
        post,
        variant,
        account,
        isPublishNow: true,
      });

      expect(val.isValid).toBe(false);
      expect(val.code).toBe("ALREADY_PUBLISHED");
    });

    // 13. Demo Mode Safety
    it("never calls the live LinkedIn API when executing in Demo Mode", async () => {
      const mockFetch = vi.fn();
      const demoAccount = {
        id: "demo-account",
        workspaceId: "ws_456",
        platform: "LINKEDIN",
        accountHandle: "acme_demo_linkedin",
        status: "CONNECTED",
        isDemo: true,
        credential: null,
      };

      const result = await publishToPlatform({
        platform: "LINKEDIN",
        caption: "Demo post for testing",
        mode: "DEMO",
        account: demoAccount,
        fetchImpl: mockFetch as any,
      });

      expect(result.success).toBe(true);
      expect(result.isSimulated).toBe(true);
      expect(result.externalId).toMatch(/^linkedin_demo_/);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    // 14. Secret Protection
    it("never leaks raw access tokens or secrets in PublishResult", async () => {
      const mockFetch = vi.fn().mockImplementation(async () => ({
        ok: true,
        status: 201,
        headers: new Headers({ "x-restli-id": "urn:li:share:12345" }),
        json: async () => ({}),
      }));

      const liveAccount = {
        id: "acc_live_li",
        workspaceId: "ws_456",
        platform: "LINKEDIN",
        accountHandle: "acme_real",
        externalId: "urn:li:person:user_real",
        status: "CONNECTED",
        isDemo: false,
        credential: {
          accessToken: "SUPER_SECRET_TOKEN_DO_NOT_LEAK",
          encrypted: false,
        },
      };

      const res = await publishToPlatform({
        platform: "LINKEDIN",
        caption: "Checking secret sanitization",
        mode: "LIVE",
        account: liveAccount,
        fetchImpl: mockFetch as any,
      });

      const serialized = JSON.stringify(res);
      expect(serialized).not.toContain("SUPER_SECRET_TOKEN_DO_NOT_LEAK");
    });
  });
});
