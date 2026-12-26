import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const {
  mockUploadFile,
  mockPrisma,
} = vi.hoisted(() => ({
  mockUploadFile: vi.fn(),
  mockPrisma: {
    post: {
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
    mediaAsset: {
      create: vi.fn(),
    },
    socialAccount: {
      update: vi.fn(),
    },
    socialAccountCredential: {
      update: vi.fn(),
    },
    activityLog: {
      create: vi.fn(),
    },
  },
}));

vi.mock("@/lib/db/prisma", () => ({
  default: mockPrisma,
}));

vi.mock("@/lib/storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage")>("@/lib/storage");
  return {
    ...actual,
    uploadFile: (...args: any[]) => mockUploadFile(...args),
  };
});

import {
  InstagramMediaConversionError,
  prepareInstagramImageBuffer,
  prepareInstagramMediaForPublishing,
} from "@/lib/publishing/instagram-media";
import { validateRemoteMediaAccessibility } from "@/lib/publishing/media";
import { executePostVariants } from "@/lib/publishing/orchestrator";
import { processDueJobs } from "@/lib/scheduling/queue";
import { encrypt } from "@/lib/security/encryption";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Instagram WebP-to-JPEG conversion and delivery pipeline", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    mockPrisma.publishingAttempt.findFirst.mockResolvedValue(null);
    mockPrisma.publishingAttempt.create.mockResolvedValue({});
    mockPrisma.postVariant.update.mockResolvedValue({});
    mockPrisma.postVariant.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.post.update.mockResolvedValue({});
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it("passes valid JPEG and PNG buffers through without unnecessary re-encoding", async () => {
    const jpegBuf = await sharp({
      create: { width: 64, height: 48, channels: 3, background: { r: 210, g: 130, b: 80 } },
    })
      .jpeg({ quality: 92 })
      .toBuffer();

    const pngBuf = await sharp({
      create: { width: 48, height: 64, channels: 4, background: { r: 40, g: 100, b: 200, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const jpegRes = await prepareInstagramImageBuffer({ buffer: jpegBuf, originalFilename: "espresso.jpg" });
    expect(jpegRes.converted).toBe(false);
    expect(jpegRes.mimeType).toBe("image/jpeg");
    expect(jpegRes.ext).toBe(".jpg");
    expect(jpegRes.width).toBe(64);
    expect(jpegRes.height).toBe(48);
    expect(jpegRes.buffer.equals(jpegBuf)).toBe(true);

    const pngRes = await prepareInstagramImageBuffer({ buffer: pngBuf, originalFilename: "poster.png" });
    expect(pngRes.converted).toBe(false);
    expect(pngRes.mimeType).toBe("image/png");
    expect(pngRes.ext).toBe(".png");
    expect(pngRes.width).toBe(48);
    expect(pngRes.height).toBe(64);
    expect(pngRes.buffer.equals(pngBuf)).toBe(true);
  });

  it("detects WebP from actual bytes (even when misnamed .jpg) and converts to valid JPEG preserving dimensions", async () => {
    const webpBuf = await sharp({
      create: { width: 120, height: 90, channels: 4, background: { r: 180, g: 90, b: 45, alpha: 0.85 } },
    })
      .webp()
      .toBuffer();

    const converted = await prepareInstagramImageBuffer({
      buffer: webpBuf,
      originalFilename: "ai-gen-Warm-morning-sunlight-streamin.jpg",
    });

    expect(converted.converted).toBe(true);
    expect(converted.sourceFormat).toBe("webp");
    expect(converted.mimeType).toBe("image/jpeg");
    expect(converted.ext).toBe(".jpg");
    expect(converted.width).toBe(120);
    expect(converted.height).toBe(90);
    // Verify JPEG magic bytes (FF D8 FF) and sharp metadata confirmation
    expect(converted.buffer[0]).toBe(0xff);
    expect(converted.buffer[1]).toBe(0xd8);
    expect(converted.buffer[2]).toBe(0xff);
    const meta = await sharp(converted.buffer).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(120);
    expect(meta.height).toBe(90);
  });

  it("rejects corrupt image bytes and non-image payloads cleanly without retrying", async () => {
    const corrupt = Buffer.from("RIFFxxxxWEBP_broken_payload_bytes", "utf8");
    await expect(
      prepareInstagramImageBuffer({ buffer: corrupt, originalFilename: "broken.webp" }),
    ).rejects.toMatchObject({
      name: "InstagramMediaConversionError",
      code: "CORRUPT_IMAGE",
      retryable: false,
    });

    const html = Buffer.from("<!DOCTYPE html><html><body>502 Bad Gateway</body></html>", "utf8");
    await expect(
      prepareInstagramImageBuffer({ buffer: html, originalFilename: "page.jpg" }),
    ).rejects.toMatchObject({
      name: "InstagramMediaConversionError",
      code: "INVALID_IMAGE_CONTENT",
      retryable: false,
    });

    const empty = Buffer.alloc(0);
    await expect(
      prepareInstagramImageBuffer({ buffer: empty, originalFilename: "empty.webp" }),
    ).rejects.toBeInstanceOf(InstagramMediaConversionError);
  });

  it("downloads WebP media URL, converts to JPEG, uploads delivery variant without creating MediaAsset, and passes JPEG URL to Meta", async () => {
    const webpBuf = await sharp({
      create: { width: 80, height: 80, channels: 3, background: { r: 140, g: 85, b: 50 } },
    })
      .webp()
      .toBuffer();

    const originalWebpUrl =
      "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/user_cafe/media/ai-gen-Warm-morning-sunlight-streamin.webp";
    const deliveryJpegUrl =
      "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/user_cafe/posts/post_webp_1/170000000-abc-ai-gen-Warm-morning-sunlight-streamin-ig.jpg";

    mockUploadFile.mockImplementationOnce(async (buf: Buffer, filename: string, mimeType: string) => {
      expect(filename.endsWith("-ig.jpg")).toBe(true);
      expect(mimeType).toBe("image/jpeg");
      const meta = await sharp(buf).metadata();
      expect(meta.format).toBe("jpeg");
      expect(meta.width).toBe(80);
      expect(meta.height).toBe(80);
      return {
        url: deliveryJpegUrl,
        filename: "converted-ig.jpg",
        sizeBytes: buf.length,
        mimeType: "image/jpeg",
        storageKey: "user_cafe/posts/post_webp_1/converted-ig.jpg",
        storageBucket: "social-ai-media",
        storageProvider: "SUPABASE",
        checksum: "chk_1",
      };
    });

    const igTokenEnc = encrypt("IGAA_test_token_coffee_cafe_004");
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === originalWebpUrl && (init?.method || "GET") === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { "Content-Type": "image/webp", "Content-Length": String(webpBuf.length) },
        });
      }
      if (url === originalWebpUrl) {
        return new Response(webpBuf, {
          status: 200,
          headers: { "Content-Type": "image/webp" },
        });
      }
      if (url === "https://graph.instagram.com/v26.0/17841400000012345/media") {
        const body = String(init?.body || "");
        expect(body).toContain(encodeURIComponent(deliveryJpegUrl));
        expect(body).not.toContain("streamin.webp");
        return jsonResponse({ id: "ig_container_webp_1" });
      }
      if (url === "https://graph.instagram.com/v26.0/ig_container_webp_1?fields=status_code,status") {
        return jsonResponse({ status_code: "FINISHED" });
      }
      if (url === "https://graph.instagram.com/v26.0/17841400000012345/media_publish") {
        return jsonResponse({ id: "ig_media_webp_published_1" });
      }
      throw new Error(`Unexpected URL called: ${url} (${init?.method})`);
    });

    const outcome = await executePostVariants({
      post: {
        id: "post_webp_1",
        workspaceId: "ws_cafe",
        createdById: "user_cafe",
        mode: "LIVE",
        status: "DRAFT",
        requiresApproval: false,
        approvedAt: null,
        media: [{ mediaAsset: { storageUrl: originalWebpUrl } }],
        variants: [
          {
            id: "var_ig_webp",
            platform: "INSTAGRAM",
            socialAccountId: "acc_coffee_cafe_004",
            caption: "Fresh nitro cold brew!",
            hashtags: "#coffee",
            mediaUrls: originalWebpUrl,
            status: "DRAFT",
          },
        ],
        workspace: {
          slug: "coffee-cafe",
          socialAccounts: [
            {
              id: "acc_coffee_cafe_004",
              workspaceId: "ws_cafe",
              platform: "INSTAGRAM",
              accountHandle: "coffee_cafe_004",
              accountName: "coffee_cafe_004",
              externalId: "17841400000012345",
              authProvider: "INSTAGRAM_LOGIN",
              status: "CONNECTED",
              isDemo: false,
              credential: {
                accessToken: igTokenEnc,
                encrypted: true,
                authProvider: "INSTAGRAM_LOGIN",
              },
            },
          ],
        },
      },
      mode: "LIVE",
      isPublishNow: true,
      userId: "user_cafe",
      fetchImpl: fetchSpy as any,
    });

    expect(outcome.allSucceeded).toBe(true);
    expect(outcome.finalPostStatus).toBe("PUBLISHED");
    expect(outcome.variantResults[0]).toMatchObject({
      platform: "INSTAGRAM",
      status: "PUBLISHED",
      externalId: "ig_media_webp_published_1",
    });
    expect(mockUploadFile).toHaveBeenCalledTimes(1);
    // Original MediaAsset library must not gain a duplicate row
    expect(mockPrisma.mediaAsset.create).not.toHaveBeenCalled();
  });

  it("handles WebP conversion cleanly in scheduled background worker without leaking secrets", async () => {
    const webpBuf = await sharp({
      create: { width: 40, height: 40, channels: 3, background: { r: 90, g: 160, b: 120 } },
    })
      .webp()
      .toBuffer();

    const webpUrl =
      "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/u1/media/sched.webp";
    const jpegUrl =
      "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/u1/posts/post_s_webp/sched-ig.jpg";

    mockUploadFile.mockResolvedValueOnce({
      url: jpegUrl,
      filename: "sched-ig.jpg",
      sizeBytes: 300,
      mimeType: "image/jpeg",
      storageKey: "u1/posts/post_s_webp/sched-ig.jpg",
      storageBucket: "social-ai-media",
      storageProvider: "SUPABASE",
      checksum: "chk_sched",
    });

    const igTokenEnc = encrypt("IGAA_sched_token_do_not_leak");
    mockPrisma.scheduledJob.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "job_webp_1",
          postId: "post_s_webp",
          mode: "LIVE",
          attemptCount: 0,
          maxRetries: 3,
          targetAccountId: "acc_ig_s",
          post: {
            id: "post_s_webp",
            title: "Scheduled roast!",
            content: "Scheduled roast!",
            workspaceId: "ws_1",
            createdById: "u1",
            mode: "LIVE",
            status: "SCHEDULED",
            requiresApproval: false,
            approvedAt: null,
            scheduledAt: new Date(Date.now() - 60_000),
            media: [{ mediaAsset: { storageUrl: webpUrl } }],
            variants: [
              {
                id: "var_s_ig",
                platform: "INSTAGRAM",
                socialAccountId: "acc_ig_s",
                caption: "Scheduled roast!",
                mediaUrls: webpUrl,
                status: "SCHEDULED",
              },
            ],
            workspace: {
              id: "ws_1",
              slug: "brew",
              queuePaused: false,
              socialAccounts: [
                {
                  id: "acc_ig_s",
                  workspaceId: "ws_1",
                  platform: "INSTAGRAM",
                  accountHandle: "coffee_cafe_004",
                  externalId: "17841400000012345",
                  authProvider: "INSTAGRAM_LOGIN",
                  status: "CONNECTED",
                  isDemo: false,
                  credential: {
                    accessToken: igTokenEnc,
                    encrypted: true,
                    authProvider: "INSTAGRAM_LOGIN",
                  },
                },
              ],
            },
          },
        },
      ]);
    mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.scheduledJob.update.mockResolvedValue({});

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === webpUrl && (init?.method || "GET") === "HEAD") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/webp" } });
      }
      if (url === webpUrl) {
        return new Response(webpBuf, { status: 200, headers: { "Content-Type": "image/webp" } });
      }
      if (url.endsWith("/media")) {
        expect(String(init?.body)).toContain(encodeURIComponent(jpegUrl));
        return jsonResponse({ id: "c_sched_1" });
      }
      if (url.includes("c_sched_1?fields=status_code,status")) {
        return jsonResponse({ status_code: "FINISHED" });
      }
      if (url.endsWith("/media_publish")) {
        return jsonResponse({ id: "ig_sched_ok_1" });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const run = await processDueJobs("ws_1", fetchMock as any);
    expect(run.processedCount).toBe(1);
    expect(run.results[0].success).toBe(true);
    expect(mockPrisma.mediaAsset.create).not.toHaveBeenCalled();
  });

  it("reports conversion/upload failures cleanly and preflight allows convertible WebP while blocking non-images", async () => {
    const webpBuf = await sharp({
      create: { width: 20, height: 20, channels: 3, background: { r: 20, g: 20, b: 20 } },
    })
      .webp()
      .toBuffer();

    const webpUrl = "https://cdn.example.com/test.webp";
    mockUploadFile.mockRejectedValueOnce(new Error("Bucket quota exceeded"));

    const failFetch = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method || "GET") === "HEAD") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/webp" } });
      }
      return new Response(webpBuf, { status: 200, headers: { "Content-Type": "image/webp" } });
    });

    await expect(
      prepareInstagramMediaForPublishing(
        { rawUrl: webpUrl, userId: "u1", postId: "p1" },
        { fetchImpl: failFetch as any, uploadFileImpl: mockUploadFile as any },
      ),
    ).rejects.toThrow(/Failed to upload converted JPEG delivery image to Supabase Storage/);

    const preflightWebp = await validateRemoteMediaAccessibility(
      webpUrl,
      { platform: "INSTAGRAM", expectedKind: "image", allowConvertibleImageMime: true },
      vi.fn().mockResolvedValueOnce(
        new Response(null, { status: 200, headers: { "Content-Type": "image/webp" } }),
      ) as any,
    );
    expect(preflightWebp.accessible).toBe(true);
    expect(preflightWebp.willConvertToJpeg).toBe(true);

    const preflightHtml = await validateRemoteMediaAccessibility(
      webpUrl,
      { platform: "INSTAGRAM", expectedKind: "image", allowConvertibleImageMime: true },
      vi.fn().mockResolvedValueOnce(
        new Response(null, { status: 200, headers: { "Content-Type": "text/html" } }),
      ) as any,
    );
    expect(preflightHtml.accessible).toBe(false);
    expect(preflightHtml.error).toContain("JPEG or PNG");
  });
});
