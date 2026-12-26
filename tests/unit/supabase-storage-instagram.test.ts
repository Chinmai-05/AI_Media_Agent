import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "crypto";

const {
  mockGetCurrentUser,
  mockGetCurrentWorkspace,
  mockGetCurrentWorkspaceLite,
  mockGenerateImage,
  mockPrisma,
  mockBucketApi,
  mockStorageClient,
} = vi.hoisted(() => {
  const mockBucketApi = {
    upload: vi.fn(),
    getPublicUrl: vi.fn(),
    remove: vi.fn(),
  };

  const mockStorageClient = {
    storage: {
      getBucket: vi.fn(),
      createBucket: vi.fn(),
      updateBucket: vi.fn(),
      from: vi.fn(() => mockBucketApi),
    },
  };

  return {
    mockGetCurrentUser: vi.fn(),
    mockGetCurrentWorkspace: vi.fn(),
    mockGetCurrentWorkspaceLite: vi.fn(),
    mockGenerateImage: vi.fn(),
    mockPrisma: {
      mediaAsset: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        count: vi.fn(),
        delete: vi.fn(),
      },
      usageRecord: {
        upsert: vi.fn(),
      },
      socialAccount: {
        findMany: vi.fn(),
        update: vi.fn(),
      },
      post: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
      },
      postVariant: {
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      scheduledJob: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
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
    mockBucketApi,
    mockStorageClient,
  };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => mockStorageClient),
}));

vi.mock("@/lib/db/prisma", () => ({
  default: mockPrisma,
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
  getCurrentWorkspace: (...args: any[]) => mockGetCurrentWorkspace(...args),
  getCurrentWorkspaceLite: (...args: any[]) => mockGetCurrentWorkspaceLite(...args),
}));

vi.mock("@/lib/ai", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai")>("@/lib/ai");
  return {
    ...actual,
    generateImage: (...args: any[]) => mockGenerateImage(...args),
  };
});

import {
  buildSupabaseStoragePath,
  deleteFromSupabaseStorage,
  extractSupabaseObjectPath,
  resetSupabaseBucketCache,
  uploadToSupabaseStorage,
} from "@/lib/storage/supabase";
import { computeBufferChecksum, uploadFile } from "@/lib/storage";
import { POST as uploadMediaRoute } from "@/app/api/media/route";
import { POST as generateAiImageRoute } from "@/app/api/ai/image/route";
import { executePostVariants } from "@/lib/publishing/orchestrator";
import { publishToPlatform } from "@/lib/publishing";
import { processDueJobs } from "@/lib/scheduling/queue";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Supabase Storage Integration, Instagram IGA Token Publishing & Reliability", () => {
  const originalEnv = { ...process.env };
  const samplePngBuffer = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );

  beforeEach(() => {
    vi.clearAllMocks();
    resetSupabaseBucketCache();
    process.env = {
      ...originalEnv,
      NEXT_PUBLIC_APP_URL: "https://socialai.example.com",
      STORAGE_PROVIDER: "supabase",
      STORAGE_BUCKET: "social-ai-media",
      NEXT_PUBLIC_STORAGE_BUCKET: "social-ai-media",
      NEXT_PUBLIC_SUPABASE_URL: "https://demo-proj.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_service_role_do_not_leak_12345",
      INSTAGRAM_ACCESS_TOKEN: "IGAA_mock_user_token_abc123",
      INSTAGRAM_USER_ID: "17841400000099999",
      INSTAGRAM_GRAPH_API_HOST: "https://graph.instagram.com",
      INSTAGRAM_AUTH_METHOD: "INSTAGRAM_LOGIN",
      AI_IMAGE_PROVIDER: "openai",
      AI_IMAGE_API_KEY: "sk-mock-image-key",
    };

    mockGetCurrentUser.mockResolvedValue({
      id: "user_99",
      email: "owner@brewhaven.in",
      name: "Arjun Mehta",
    });

    const workspaceObj = {
      id: "ws_1",
      name: "Brew Haven",
      slug: "brew-haven",
      demoMode: false,
      timezone: "Asia/Kolkata",
      businessProfile: {
        businessName: "Brew Haven Cafe",
        industry: "Specialty Coffee",
      },
    };
    mockGetCurrentWorkspace.mockResolvedValue(workspaceObj);
    mockGetCurrentWorkspaceLite.mockResolvedValue(workspaceObj);

    mockStorageClient.storage.getBucket.mockResolvedValue({
      data: { name: "social-ai-media", public: true },
      error: null,
    });
    mockBucketApi.upload.mockResolvedValue({ data: { path: "mock" }, error: null });
    mockBucketApi.getPublicUrl.mockImplementation((objectPath: string) => ({
      data: {
        publicUrl: `https://demo-proj.supabase.co/storage/v1/object/public/social-ai-media/${objectPath}`,
      },
    }));
    mockBucketApi.remove.mockResolvedValue({ data: [], error: null });

    mockPrisma.mediaAsset.findFirst.mockResolvedValue(null);
    mockPrisma.mediaAsset.create.mockImplementation(async ({ data }: any) => ({
      id: "asset_supa_1",
      ...data,
    }));
    mockPrisma.usageRecord.upsert.mockResolvedValue({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  // ── Path structure & URL parsing ──────────────────────────────────────────

  it("organizes Supabase object paths cleanly by userId/postId with collision-safe filenames", () => {
    const postMediaPath = buildSupabaseStoragePath({
      userId: "user_99",
      postId: "post_42",
      originalFilename: "../Hero Photo (2).png",
      mimeType: "image/png",
    });
    expect(postMediaPath.objectPath).toMatch(/^user_99\/posts\/post_42\/\d+-[a-f0-9]+-Hero_Photo_2\.png$/);

    const libraryMediaPath = buildSupabaseStoragePath({
      userId: "user_99",
      originalFilename: "reel.mp4",
      mimeType: "video/mp4",
    });
    expect(libraryMediaPath.objectPath).toMatch(/^user_99\/media\/\d+-[a-f0-9]+-reel\.mp4$/);

    expect(
      extractSupabaseObjectPath(
        undefined,
        "https://demo-proj.supabase.co/storage/v1/object/public/social-ai-media/user_99/media/test%20file.png",
        "social-ai-media",
      ),
    ).toBe("user_99/media/test file.png");
  });

  // ── Test A: AI-generated image -> Supabase -> DB -> Instagram (IGA token) ──

  it("Test A: generates an AI image, uploads it to Supabase Storage, saves MediaAsset, and publishes to Instagram using IGA token", async () => {
    mockGenerateImage.mockResolvedValueOnce({
      url: `data:image/png;base64,${samplePngBuffer.toString("base64")}`,
      aspectRatio: "1:1",
      prompt: "Freshly pulled espresso",
      style: "Photorealistic",
      isDemo: false,
      provider: "OpenAI DALL-E-3",
      imageBuffer: samplePngBuffer,
      mimeType: "image/png",
    });

    const req = new Request("http://localhost:3000/api/ai/image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: "Freshly pulled espresso with golden crema",
        aspectRatio: "1:1",
        mode: "LIVE",
      }),
    });

    const aiRes = await generateAiImageRoute(req);
    const aiBody = await aiRes.json();

    expect(aiRes.status).toBe(200);
    expect(aiBody.url).toMatch(/^https:\/\/demo-proj\.supabase\.co\/storage\/v1\/object\/public\/social-ai-media\/user_99\/media\/.*\.png$/);
    expect(aiBody.storageProvider).toBe("SUPABASE");
    expect(aiBody.uploadStatus).toBe("READY");
    expect(aiBody.mediaAssetId).toBe("asset_supa_1");
    expect(JSON.stringify(aiBody)).not.toContain("sb_secret_service_role");

    expect(mockPrisma.mediaAsset.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          workspaceId: "ws_1",
          uploadedById: "user_99",
          storageUrl: aiBody.url,
          storageProvider: "SUPABASE",
          storageBucket: "social-ai-media",
          uploadStatus: "READY",
          sourceType: "AI_IMAGE",
        }),
      }),
    );

    // Publish the resulting Supabase URL to Instagram using existing IGA... token
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === aiBody.url) {
        return new Response(null, {
          status: 200,
          headers: { "Content-Type": "image/png", "Content-Length": String(samplePngBuffer.length) },
        });
      }
      if (url === "https://graph.instagram.com/v26.0/17841400000099999/media") {
        return jsonResponse({ id: "ig_cont_a1" });
      }
      if (url === "https://graph.instagram.com/v26.0/ig_cont_a1?fields=status_code,status") {
        return jsonResponse({ status_code: "FINISHED" });
      }
      if (url === "https://graph.instagram.com/v26.0/17841400000099999/media_publish") {
        return jsonResponse({ id: "ig_pub_a1" });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    mockPrisma.publishingAttempt.findFirst.mockResolvedValue(null);
    mockPrisma.postVariant.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.publishingAttempt.create.mockResolvedValue({});
    mockPrisma.postVariant.update.mockResolvedValue({});
    mockPrisma.post.update.mockResolvedValue({});

    const exec = await executePostVariants({
      post: {
        id: "post_ai_1",
        workspaceId: "ws_1",
        createdById: "user_99",
        mode: "LIVE",
        status: "PUBLISHING",
        requiresApproval: false,
        approvedAt: null,
        variants: [
          {
            id: "var_ig_a",
            platform: "INSTAGRAM",
            caption: "Morning espresso craft #BrewHaven",
            mediaUrls: aiBody.url,
            status: "DRAFT",
          },
        ],
        media: [],
        workspace: { slug: "brew-haven", socialAccounts: [] },
      },
      mode: "LIVE",
      isPublishNow: true,
      userId: "user_99",
      fetchImpl: fetchMock as any,
    });

    expect(exec.allSucceeded).toBe(true);
    expect(exec.finalPostStatus).toBe("PUBLISHED");
    expect(exec.variantResults[0]).toMatchObject({
      platform: "INSTAGRAM",
      status: "PUBLISHED",
      externalId: "ig_pub_a1",
    });
    expect(fetchMock.mock.calls[1][0]).toBe("https://graph.instagram.com/v26.0/17841400000099999/media");
  });

  // ── Test B: User-uploaded image & video -> Supabase -> Deduplication -> IG ─

  it("Test B: uploads user image/video to Supabase Storage, avoids duplicate uploads, and publishes Instagram image & Reels", async () => {
    const file = new File([samplePngBuffer], "latte-art.png", { type: "image/png" });
    const formData = new FormData();
    formData.append("file", file);
    formData.append("tags", "Composer Upload");

    const uploadRes = await uploadMediaRoute(
      new Request("http://localhost:3000/api/media", {
        method: "POST",
        body: formData,
      }),
    );
    const uploadJson = await uploadRes.json();

    expect(uploadRes.status).toBe(200);
    expect(uploadJson.success).toBe(true);
    expect(uploadJson.asset.storageProvider).toBe("SUPABASE");
    expect(uploadJson.asset.storageUrl).toMatch(/^https:\/\/demo-proj\.supabase\.co\/storage\/v1\/object\/public\/social-ai-media\//);
    expect(uploadJson.asset.checksum).toBe(computeBufferChecksum(samplePngBuffer));

    // Re-uploading exact same file reuses existing asset instead of uploading a duplicate object
    mockBucketApi.upload.mockClear();
    mockPrisma.mediaAsset.findFirst.mockResolvedValueOnce(uploadJson.asset);
    const dupForm = new FormData();
    dupForm.append("file", new File([samplePngBuffer], "latte-art-copy.png", { type: "image/png" }));

    const dupRes = await uploadMediaRoute(
      new Request("http://localhost:3000/api/media", {
        method: "POST",
        body: dupForm,
      }),
    );
    const dupJson = await dupRes.json();
    expect(dupRes.status).toBe(200);
    expect(dupJson.deduplicated).toBe(true);
    expect(dupJson.asset.id).toBe(uploadJson.asset.id);
    expect(mockBucketApi.upload).not.toHaveBeenCalled();

    // Also verify user-uploaded MP4 publishes to Instagram Reels via graph.instagram.com
    const reelUrl = "https://demo-proj.supabase.co/storage/v1/object/public/social-ai-media/user_99/media/brew.mp4";
    const igVideoFetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "ig_vid_container_1" }))
      .mockResolvedValueOnce(jsonResponse({ status_code: "FINISHED" }))
      .mockResolvedValueOnce(jsonResponse({ id: "ig_reel_published_1" }));

    const reelResult = await publishToPlatform({
      platform: "INSTAGRAM",
      caption: "Behind the espresso bar #Reels",
      mediaUrls: [reelUrl],
      mode: "LIVE",
      fetchImpl: igVideoFetch as any,
      account: {
        id: "env-instagram",
        accountHandle: "brewhaven_ig",
        externalId: "17841400000099999",
        authProvider: "ENV_LEGACY",
        status: "CONNECTED",
        isDemo: false,
      },
    });

    expect(reelResult.success).toBe(true);
    expect(reelResult.externalId).toBe("ig_reel_published_1");
    expect(String(igVideoFetch.mock.calls[0][1]?.body)).toContain("media_type=REELS");
  });

  // ── Test C: Scheduled publishing with Supabase URL ────────────────────────

  it("Test C: processes a scheduled post referencing a Supabase media URL via the background worker", async () => {
    const supaUrl = "https://demo-proj.supabase.co/storage/v1/object/public/social-ai-media/user_99/posts/post_sched_1/hero.jpg";

    mockPrisma.scheduledJob.findMany
      .mockResolvedValueOnce([]) // recoverStaleJobs
      .mockResolvedValueOnce([
        {
          id: "job_supa_1",
          postId: "post_sched_1",
          mode: "LIVE",
          attemptCount: 0,
          maxRetries: 3,
          targetAccountId: null,
          post: {
            id: "post_sched_1",
            workspaceId: "ws_1",
            createdById: "user_99",
            mode: "LIVE",
            status: "SCHEDULED",
            title: "Scheduled Supabase IG Post",
            content: "Scheduled pour with Supabase hosting",
            targetPlatforms: "INSTAGRAM",
            requiresApproval: false,
            approvedAt: null,
            media: [
              {
                mediaAsset: {
                  storageUrl: supaUrl,
                  storageProvider: "SUPABASE",
                },
              },
            ],
            variants: [
              {
                id: "var_sched_ig",
                platform: "INSTAGRAM",
                socialAccountId: null,
                caption: "Scheduled pour with Supabase hosting",
                mediaUrls: supaUrl,
                status: "SCHEDULED",
              },
            ],
            workspace: {
              id: "ws_1",
              slug: "brew-haven",
              queuePaused: false,
              socialAccounts: [],
            },
          },
        },
      ]);

    mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.postVariant.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.publishingAttempt.findFirst.mockResolvedValue(null);

    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === supaUrl) {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg" } });
      }
      if (url === "https://graph.instagram.com/v26.0/17841400000099999/media") {
        return jsonResponse({ id: "ig_sched_c1" });
      }
      if (url === "https://graph.instagram.com/v26.0/ig_sched_c1?fields=status_code,status") {
        return jsonResponse({ status_code: "FINISHED" });
      }
      if (url === "https://graph.instagram.com/v26.0/17841400000099999/media_publish") {
        return jsonResponse({ id: "ig_sched_pub_1" });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const jobRun = await processDueJobs("ws_1", fetchMock as any);
    expect(jobRun.processedCount).toBe(1);
    expect(jobRun.results[0]).toMatchObject({
      postId: "post_sched_1",
      success: true,
      isSimulated: false,
    });
    expect(mockPrisma.postVariant.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PUBLISHED", externalPostId: "ig_sched_pub_1" }),
      }),
    );
    expect(mockPrisma.scheduledJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "COMPLETED" }),
      }),
    );
  });

  // ── Test D: Failure handling, cleanup & duplicate prevention ──────────────

  it("Test D: handles upload failure cleanly without orphan DB records, rejects invalid URLs, handles IG errors, and blocks duplicates", async () => {
    // 1. Simulate failed Supabase upload -> no MediaAsset record created
    mockBucketApi.upload.mockResolvedValue({
      data: null,
      error: { message: "Bucket storage quota exceeded", statusCode: "413" },
    });

    const failedForm = new FormData();
    failedForm.append("file", new File([samplePngBuffer], "fail.png", { type: "image/png" }));
    const failedRes = await uploadMediaRoute(
      new Request("http://localhost:3000/api/media", { method: "POST", body: failedForm }),
    );
    const failedBody = await failedRes.json();

    expect(failedRes.status).toBe(413);
    expect(failedBody.error).toContain("Bucket storage quota exceeded");
    expect(failedBody.code).toBe("SUPABASE_UPLOAD_FAILED");
    expect(mockPrisma.mediaAsset.create).not.toHaveBeenCalled();

    // 2. If DB save fails after upload succeeds, delete the uploaded Supabase object
    mockBucketApi.upload.mockResolvedValue({ data: { path: "ok" }, error: null });
    mockPrisma.mediaAsset.create.mockRejectedValueOnce(new Error("SQLite locked"));

    const rollbackForm = new FormData();
    rollbackForm.append("file", new File([samplePngBuffer], "rollback.png", { type: "image/png" }));
    const rollbackRes = await uploadMediaRoute(
      new Request("http://localhost:3000/api/media", { method: "POST", body: rollbackForm }),
    );
    expect(rollbackRes.status).toBe(400);
    expect(mockBucketApi.remove).toHaveBeenCalledTimes(1);

    // 3. Invalid non-HTTPS/local URL is blocked before contacting Meta Instagram API
    const igSpy = vi.fn();
    mockPrisma.publishingAttempt.findFirst.mockResolvedValue(null);
    const invalidExec = await executePostVariants({
      post: {
        id: "post_bad_url",
        workspaceId: "ws_1",
        createdById: "user_99",
        mode: "LIVE",
        status: "DRAFT",
        requiresApproval: false,
        approvedAt: null,
        variants: [
          {
            id: "var_bad",
            platform: "INSTAGRAM",
            caption: "Local URL must fail preflight",
            mediaUrls: "http://localhost:3000/uploads/local-only.png",
            status: "DRAFT",
          },
        ],
        media: [],
        workspace: { slug: "brew-haven", socialAccounts: [] },
      },
      mode: "LIVE",
      isPublishNow: true,
      userId: "user_99",
      fetchImpl: igSpy as any,
    });
    expect(invalidExec.allSucceeded).toBe(false);
    expect(invalidExec.finalPostStatus).toBe("FAILED");
    expect(invalidExec.variantResults[0].errorMessage).toContain("public HTTPS URL");
    expect(igSpy).not.toHaveBeenCalled();

    // 4. Instagram 401 token failure creates reconnect notification without fake success
    const expiredIgFetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { "Content-Type": "image/png" } }))
      .mockResolvedValueOnce(jsonResponse({ error: { message: "Invalid OAuth access token", code: 190 } }, 401));

    mockPrisma.postVariant.updateMany.mockResolvedValue({ count: 1 });
    const errExec = await executePostVariants({
      post: {
        id: "post_ig_err",
        workspaceId: "ws_1",
        createdById: "user_99",
        mode: "LIVE",
        status: "DRAFT",
        requiresApproval: false,
        approvedAt: null,
        variants: [
          {
            id: "var_err",
            platform: "INSTAGRAM",
            caption: "Expired token check",
            mediaUrls: "https://demo-proj.supabase.co/storage/v1/object/public/social-ai-media/user_99/media/test.png",
            status: "DRAFT",
          },
        ],
        media: [],
        workspace: { slug: "brew-haven", socialAccounts: [] },
      },
      mode: "LIVE",
      isPublishNow: true,
      userId: "user_99",
      fetchImpl: expiredIgFetch as any,
    });
    expect(errExec.allSucceeded).toBe(false);
    expect(errExec.variantResults[0].status).toBe("FAILED");
    expect(mockPrisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: "ACCOUNT_EXPIRED" }),
      }),
    );

    // 5. Duplicate publishing protection: already PUBLISHED variant is never sent again
    const dupFetch = vi.fn();
    const dupExec = await executePostVariants({
      post: {
        id: "post_dup",
        workspaceId: "ws_1",
        createdById: "user_99",
        mode: "LIVE",
        status: "PUBLISHED",
        requiresApproval: false,
        approvedAt: null,
        variants: [
          {
            id: "var_already",
            platform: "INSTAGRAM",
            caption: "Already published",
            mediaUrls: "https://demo-proj.supabase.co/storage/v1/object/public/social-ai-media/user_99/media/test.png",
            status: "PUBLISHED",
            externalPostId: "ig_existing_999",
            isDemo: false,
          },
        ],
        media: [],
        workspace: { slug: "brew-haven", socialAccounts: [] },
      },
      mode: "LIVE",
      isPublishNow: true,
      userId: "user_99",
      fetchImpl: dupFetch as any,
    });
    expect(dupExec.allSucceeded).toBe(true);
    expect(dupExec.variantResults[0].externalId).toBe("ig_existing_999");
    expect(dupFetch).not.toHaveBeenCalled();

    // 6. Real uploadToSupabaseStorage + deleteFromSupabaseStorage helpers respect secrets
    mockBucketApi.upload.mockResolvedValue({ data: { path: "ok" }, error: null });
    const directRes = await uploadToSupabaseStorage({
      buffer: samplePngBuffer,
      originalFilename: "check.png",
      mimeType: "image/png",
      userId: "user_99",
    });
    expect(JSON.stringify(directRes)).not.toContain("sb_secret_service_role");
    const deleted = await deleteFromSupabaseStorage({
      storageKey: directRes.storageKey,
      bucket: directRes.storageBucket,
    });
    expect(deleted).toBe(true);

    // Suppress unused crypto lint warning cleanly if any
    expect(typeof crypto.randomUUID()).toBe("string");
  });

  // ── Secret safety & missing env var handling ──────────────────────────────

  it("returns actionable error without exposing secrets when Supabase configuration is missing", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    await expect(
      uploadFile(samplePngBuffer, "test.png", "image/png", { userId: "user_99", providerOverride: "SUPABASE" }),
    ).rejects.toThrow(/SUPABASE_SERVICE_ROLE_KEY is missing/);
  });
});
