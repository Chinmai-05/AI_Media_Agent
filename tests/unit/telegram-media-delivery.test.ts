import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const {
  mockUploadFile,
  mockPrisma,
  mockGetCurrentUser,
  mockGetCurrentWorkspace,
} = vi.hoisted(() => ({
  mockUploadFile: vi.fn(),
  mockPrisma: {
    post: {
      findFirst: vi.fn(),
    },
    postVariant: {
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    publishingAttempt: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    mediaAsset: {
      create: vi.fn(),
    },
  },
  mockGetCurrentUser: vi.fn(),
  mockGetCurrentWorkspace: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  default: mockPrisma,
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
  getCurrentWorkspace: (...args: any[]) => mockGetCurrentWorkspace(...args),
}));

vi.mock("@/lib/storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage")>("@/lib/storage");
  return {
    ...actual,
    uploadFile: (...args: any[]) => mockUploadFile(...args),
  };
});

import {
  prepareTelegramMediaForPublishing,
  TELEGRAM_MAX_PHOTO_BYTES,
} from "@/lib/publishing/telegram-media";
import { publishToTelegram } from "@/lib/publishing/telegram";
import { POST as publishTelegramRoute } from "@/app/api/telegram/publish/route";

describe("Telegram Image Preparation & Supabase Public Delivery Pipeline", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      NEXT_PUBLIC_SUPABASE_URL: "https://dxflwusixfjslvcpzppg.supabase.co",
      SUPABASE_SECRET_KEY: "sb_secret_mock_key_never_leak",
      TELEGRAM_BOT_TOKEN: "998877:TELEGRAM_BOT_SECRET_TOKEN",
      TELEGRAM_CHANNEL_ID: "@brew_haven_updates",
    };

    mockGetCurrentUser.mockResolvedValue({
      id: "user_tg_1",
      email: "owner@brewhaven.in",
      name: "Owner",
    });
    mockGetCurrentWorkspace.mockResolvedValue({
      id: "ws_tg_1",
      name: "Brew Haven",
      demoMode: false,
    });
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it("delivers already-public JPEG and PNG URLs via sendPhoto without unnecessary re-upload", async () => {
    const jpegBuf = await sharp({
      create: { width: 80, height: 60, channels: 3, background: { r: 190, g: 120, b: 70 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer();

    const jpegUrl = "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/u1/media/photo.jpg";
    const jpegFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === jpegUrl && (init?.method || "GET") === "HEAD") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg", "Content-Length": String(jpegBuf.length) } });
      }
      if (url === jpegUrl) {
        return new Response(jpegBuf, { status: 200, headers: { "Content-Type": "image/jpeg" } });
      }
      if (url.endsWith("/sendPhoto")) {
        const body = JSON.parse(String(init?.body));
        expect(body.photo).toBe(jpegUrl);
        return new Response(JSON.stringify({ ok: true, result: { message_id: 101 } }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const jpegResult = await publishToTelegram({
      caption: "Fresh JPEG roast",
      mediaUrls: [jpegUrl],
      userId: "u1",
      postId: "p_jpg",
      fetchImpl: jpegFetch as any,
    });
    expect(jpegResult.success).toBe(true);
    expect(jpegResult.externalId).toBe("101");
    expect(jpegResult.details?.deliveryMethod).toBe("public_url");
    expect(mockUploadFile).not.toHaveBeenCalled();

    // PNG passthrough
    const pngBuf = await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 50, g: 130, b: 200, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const pngUrl = "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/u1/media/poster.png";
    const pngFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === pngUrl && (init?.method || "GET") === "HEAD") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/png" } });
      }
      if (url === pngUrl) {
        return new Response(pngBuf, { status: 200, headers: { "Content-Type": "image/png" } });
      }
      if (url.endsWith("/sendPhoto")) {
        const body = JSON.parse(String(init?.body));
        expect(body.photo).toBe(pngUrl);
        return new Response(JSON.stringify({ ok: true, result: { message_id: 102 } }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const pngResult = await publishToTelegram({
      caption: "Fresh PNG poster",
      mediaUrls: [pngUrl],
      fetchImpl: pngFetch as any,
    });
    expect(pngResult.success).toBe(true);
    expect(pngResult.externalId).toBe("102");
    expect(mockUploadFile).not.toHaveBeenCalled();
  });

  it("converts WebP to JPEG, uploads to social-ai-media, verifies anonymous access, sends public URL via sendPhoto, and preserves original asset", async () => {
    const webpBuf = await sharp({
      create: { width: 160, height: 90, channels: 4, background: { r: 220, g: 140, b: 60, alpha: 0.9 } },
    })
      .webp()
      .toBuffer();

    const sourceWebpUrl =
      "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/user_tg_1/media/ai-gen-Warm-morning-sunlight-streamin.webp";
    const deliveryJpegUrl =
      "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/user_tg_1/posts/post_tg_webp/17000000-abc-ai-gen-Warm-morning-sunlight-streamin-tg.jpg";

    mockUploadFile.mockImplementationOnce(async (buf: Buffer, filename: string, mimeType: string, opts: any) => {
      expect(filename).toMatch(/-tg\.jpg$/);
      expect(mimeType).toBe("image/jpeg");
      expect(opts.providerOverride).toBe("SUPABASE");
      expect(buf.length).toBeLessThanOrEqual(TELEGRAM_MAX_PHOTO_BYTES);
      const meta = await sharp(buf).metadata();
      expect(meta.format).toBe("jpeg");
      expect(meta.width).toBe(160);
      expect(meta.height).toBe(90);
      return {
        url: deliveryJpegUrl,
        filename,
        sizeBytes: buf.length,
        mimeType: "image/jpeg",
        storageKey: "user_tg_1/posts/post_tg_webp/delivery-tg.jpg",
        storageBucket: "social-ai-media",
        storageProvider: "SUPABASE",
        checksum: "chk_tg_webp",
      };
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === sourceWebpUrl) {
        return new Response(webpBuf, { status: 200, headers: { "Content-Type": "image/webp" } });
      }
      if (url === deliveryJpegUrl && (init?.method || "GET") === "HEAD") {
        // Anonymous HEAD check must pass without Authorization header
        const headers = (init?.headers || {}) as Record<string, string>;
        expect(headers.Authorization).toBeUndefined();
        return new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg", "Content-Length": "4096" } });
      }
      if (url.endsWith("/sendPhoto")) {
        const payload = JSON.parse(String(init?.body));
        expect(payload.chat_id).toBe("@brew_haven_updates");
        expect(payload.photo).toBe(deliveryJpegUrl);
        expect(payload.caption).toBe("Morning espresso!");
        return new Response(JSON.stringify({ ok: true, result: { message_id: 7771 } }), { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${url} (${init?.method})`);
    });

    const res = await publishToTelegram({
      caption: "Morning espresso!",
      mediaUrls: [sourceWebpUrl],
      userId: "user_tg_1",
      postId: "post_tg_webp",
      fetchImpl: fetchMock as any,
    });

    expect(res.success).toBe(true);
    expect(res.externalId).toBe("7771");
    expect(res.details).toMatchObject({
      deliveryMethod: "public_url",
      mimeType: "image/jpeg",
      convertedToJpeg: true,
      deliveredMediaUrl: deliveryJpegUrl,
    });
    expect(mockUploadFile).toHaveBeenCalledTimes(1);
    expect(mockPrisma.mediaAsset.create).not.toHaveBeenCalled();
    expect(JSON.stringify(res)).not.toContain("sb_secret_mock_key_never_leak");
    expect(JSON.stringify(res)).not.toContain("TELEGRAM_BOT_SECRET_TOKEN");
  });

  it("compresses and uploads an image exceeding 10 MB before conversion down below Telegram's 10 MB limit preserving aspect ratio", async () => {
    // Generate high-entropy 2100x1400 (3:2 aspect ratio) RGBA PNG (>10 MB)
    const width = 2100;
    const height = 1400;
    const raw = crypto.randomBytes(width * height * 4);
    const oversizedPng = await sharp(raw, { raw: { width, height, channels: 4 } })
      .png({ compressionLevel: 0 })
      .toBuffer();

    expect(oversizedPng.length).toBeGreaterThan(TELEGRAM_MAX_PHOTO_BYTES);

    const bigUrl = "https://cdn.example.com/huge-raw.png";
    const supaDeliveredUrl =
      "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/u1/posts/p_big/huge-raw-tg.jpg";

    mockUploadFile.mockImplementationOnce(async (buf: Buffer, _name: string, mime: string) => {
      expect(mime).toBe("image/jpeg");
      expect(buf.length).toBeLessThanOrEqual(TELEGRAM_MAX_PHOTO_BYTES);
      const outMeta = await sharp(buf).metadata();
      expect(outMeta.format).toBe("jpeg");
      expect(outMeta.width).toBeGreaterThan(0);
      expect(outMeta.height).toBeGreaterThan(0);
      expect(Math.abs((outMeta.width || 0) / (outMeta.height || 1) - width / height)).toBeLessThan(0.02);
      return {
        url: supaDeliveredUrl,
        filename: "huge-raw-tg.jpg",
        sizeBytes: buf.length,
        mimeType: "image/jpeg",
        storageKey: "u1/posts/p_big/huge-raw-tg.jpg",
        storageBucket: "social-ai-media",
        storageProvider: "SUPABASE",
        checksum: "chk_big",
      };
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === bigUrl) {
        return new Response(oversizedPng, { status: 200, headers: { "Content-Type": "image/png" } });
      }
      if (url === supaDeliveredUrl && init?.method === "HEAD") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg" } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const prepared = await prepareTelegramMediaForPublishing(
      { rawUrlOrPath: bigUrl, userId: "u1", postId: "p_big" },
      { fetchImpl: fetchMock as any, uploadFileImpl: mockUploadFile as any },
    );

    expect(prepared.mode).toBe("public_url");
    if (prepared.mode === "public_url") {
      expect(prepared.publicUrl).toBe(supaDeliveredUrl);
      expect(prepared.converted).toBe(true);
      expect(prepared.sizeBytes).toBeLessThanOrEqual(TELEGRAM_MAX_PHOTO_BYTES);
    }
  }, 20_000);

  it("blocks private/SSRF URLs and inaccessible source URLs cleanly before contacting Telegram", async () => {
    const fetchSpy = vi.fn();

    const privateRes = await publishToTelegram({
      caption: "Private URL test",
      mediaUrls: ["https://192.168.1.50/secret.jpg"],
      fetchImpl: fetchSpy as any,
    });
    expect(privateRes.success).toBe(false);
    expect(privateRes.errorMessage).toMatch(/public HTTPS URL/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    const missingFetch = vi.fn().mockResolvedValueOnce(
      new Response("Not Found", { status: 404 }),
    );
    const missingRes = await publishToTelegram({
      caption: "Missing file test",
      mediaUrls: ["https://cdn.example.com/missing.webp"],
      fetchImpl: missingFetch as any,
    });
    expect(missingRes.success).toBe(false);
    expect(missingRes.errorMessage).toMatch(/HTTP 404/);
  });

  it("surfaces Telegram Bot API rejection cleanly through publishToTelegram and POST /api/telegram/publish", async () => {
    const jpegBuf = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 80, g: 80, b: 80 } },
    })
      .jpeg()
      .toBuffer();

    const url = "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/u1/media/ok.jpg";
    const rejFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = String(input);
      if (target === url && init?.method === "HEAD") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg" } });
      }
      if (target === url) {
        return new Response(jpegBuf, { status: 200, headers: { "Content-Type": "image/jpeg" } });
      }
      if (target.endsWith("/sendPhoto")) {
        return new Response(
          JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: chat not found" }),
          { status: 400 },
        );
      }
      throw new Error(`Unexpected: ${target}`);
    });

    const result = await publishToTelegram({
      caption: "Reject test",
      mediaUrls: [url],
      fetchImpl: rejFetch as any,
    });
    expect(result.success).toBe(false);
    expect(result.errorMessage).toContain("was not found");
    expect(result.errorMessage).not.toContain("TELEGRAM_BOT_SECRET_TOKEN");

    // Verify POST /api/telegram/publish enforces workspace ownership
    mockPrisma.post.findFirst.mockResolvedValueOnce(null);
    const notFoundRes = await publishTelegramRoute(
      new Request("http://localhost:3000/api/telegram/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: "post_other_workspace" }),
      }),
    );
    expect(notFoundRes.status).toBe(404);
  });
});
