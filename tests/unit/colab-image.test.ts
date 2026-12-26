import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetCurrentUser,
  mockGetCurrentWorkspace,
  mockGetCurrentWorkspaceLite,
  mockUploadFile,
  mockDeleteFile,
  mockPrisma,
} = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn(),
  mockGetCurrentWorkspace: vi.fn(),
  mockGetCurrentWorkspaceLite: vi.fn(),
  mockUploadFile: vi.fn(),
  mockDeleteFile: vi.fn(),
  mockPrisma: {
    mediaAsset: {
      create: vi.fn(),
    },
    usageRecord: {
      upsert: vi.fn(),
    },
  },
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
  getCurrentWorkspace: (...args: any[]) => mockGetCurrentWorkspace(...args),
  getCurrentWorkspaceLite: (...args: any[]) => mockGetCurrentWorkspaceLite(...args),
}));

vi.mock("@/lib/db/prisma", () => ({
  default: mockPrisma,
}));

vi.mock("@/lib/storage", () => ({
  computeBufferChecksum: () => "sha256_mock_checksum",
  uploadFile: (...args: any[]) => mockUploadFile(...args),
  deleteFile: (...args: any[]) => mockDeleteFile(...args),
}));

import { generateImage } from "@/lib/ai";
import { COLAB_OFFLINE_MESSAGE, getImageProviderStatus } from "@/lib/ai/image-providers";
import { buildImageStudioPresentation } from "@/lib/ai/image-ui-status";
import { GET as getImageStatusRoute, POST as generateImageRoute } from "@/app/api/ai/image/route";

describe("Colab Stable Diffusion image provider, config alignment & UI presentation", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.AI_IMAGE_API_KEY;

    mockGetCurrentUser.mockResolvedValue({
      id: "user_colab_1",
      email: "creator@socialai.test",
      name: "Creator",
    });

    const liveWorkspace = {
      id: "ws_colab_1",
      name: "Brew Haven",
      demoMode: false,
      businessProfile: {
        businessName: "Brew Haven",
        industry: "Cafe",
      },
    };
    mockGetCurrentWorkspace.mockResolvedValue(liveWorkspace);
    mockGetCurrentWorkspaceLite.mockResolvedValue(liveWorkspace);
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it("sends bounded generation requests with server bearer auth without needing OpenAI AI_IMAGE_API_KEY", async () => {
    process.env.AI_IMAGE_PROVIDER = "colab";
    process.env.COLAB_IMAGE_API_URL = "https://session.trycloudflare.com/";
    process.env.COLAB_IMAGE_API_TOKEN = "session-secret-token";
    delete process.env.AI_IMAGE_API_KEY;

    const pngBase64 = "iVBORw0KGgo=";
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({ images: [{ mime_type: "image/png", data: pngBase64 }] }),
    } as Response);

    const result = await generateImage({
      prompt: "Poster for the event",
      negativePrompt: "blur",
      numInferenceSteps: 22,
      seed: 9,
      visualStyle: "Editorial Magazine",
      aspectRatio: "4:5",
      mode: "LIVE",
    });

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://session.trycloudflare.com/generate");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer session-secret-token" });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      width: 448,
      height: 560,
      num_inference_steps: 22,
      negative_prompt: "blur",
      seed: 9,
    });
    expect(result.provider).toContain("Google Colab GPU");
    expect(result.imageBuffer?.toString("base64")).toBe(pngBase64);
    expect(JSON.stringify(result)).not.toContain("session-secret-token");
  });

  it("fails clearly with exact missing server settings when Colab session is not configured", async () => {
    process.env.AI_IMAGE_PROVIDER = "colab";
    delete process.env.COLAB_IMAGE_API_URL;
    delete process.env.COLAB_IMAGE_API_TOKEN;

    await expect(
      generateImage({
        prompt: "test",
        visualStyle: "Photorealistic",
        aspectRatio: "1:1",
        mode: "LIVE",
      }),
    ).rejects.toThrow(/Start the Colab notebook.*COLAB_IMAGE_API_URL.*COLAB_IMAGE_API_TOKEN/);

    const status = await getImageProviderStatus({ mode: "LIVE", probeRemote: true });
    expect(status.configured).toBe(false);
    expect(status.state).toBe("missing_config");
    expect(status.missingEnvVars).toEqual(["COLAB_IMAGE_API_URL", "COLAB_IMAGE_API_TOKEN"]);
  });

  it("detects Colab config hint when AI_IMAGE_PROVIDER=demo while Colab variables exist", async () => {
    process.env.AI_IMAGE_PROVIDER = "demo";
    process.env.COLAB_IMAGE_API_URL = "https://session.trycloudflare.com";
    process.env.COLAB_IMAGE_API_TOKEN = "secret-token";

    const res = await getImageStatusRoute(new Request("http://localhost:3000/api/ai/image?mode=LIVE"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.configured).toBe(false);
    expect(body.missingEnvVars).toEqual(["AI_IMAGE_PROVIDER"]);
    expect(body.hint).toMatch(/AI_IMAGE_PROVIDER=colab/);
    expect(JSON.stringify(body)).not.toContain("secret-token");
    expect(JSON.stringify(body)).not.toContain("session.trycloudflare.com");
  });

  it("reports offline status and blocks POST /api/ai/image pre-flight when Colab tunnel is expired or down", async () => {
    process.env.AI_IMAGE_PROVIDER = "colab";
    process.env.COLAB_IMAGE_API_URL = "https://expired-tunnel.trycloudflare.com";
    process.env.COLAB_IMAGE_API_TOKEN = "colab-token-xyz";

    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response("<html>Cloudflare Tunnel error 1033</html>", { status: 530 }),
    );

    const statusRes = await getImageStatusRoute(
      new Request("http://localhost:3000/api/ai/image?mode=LIVE"),
    );
    const statusBody = await statusRes.json();
    expect(statusBody.configured).toBe(true);
    expect(statusBody.reachable).toBe(false);
    expect(statusBody.state).toBe("offline");
    expect(statusBody.message).toBe(COLAB_OFFLINE_MESSAGE);

    const postRes = await generateImageRoute(
      new Request("http://localhost:3000/api/ai/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Specialty coffee cup", mode: "LIVE" }),
      }),
    );
    const postBody = await postRes.json();
    expect(postRes.status).toBe(503);
    expect(postBody.code).toBe("PROVIDER_OFFLINE");
    expect(postBody.error).toBe(COLAB_OFFLINE_MESSAGE);
    expect(mockUploadFile).not.toHaveBeenCalled();
  });

  it("reports invalid authentication cleanly on 401 without exposing tokens", async () => {
    process.env.AI_IMAGE_PROVIDER = "colab";
    process.env.COLAB_IMAGE_API_URL = "https://active.trycloudflare.com";
    process.env.COLAB_IMAGE_API_TOKEN = "wrong-token-do-not-leak";

    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Invalid bearer token" }), { status: 401 }),
    );

    const statusRes = await getImageStatusRoute(
      new Request("http://localhost:3000/api/ai/image?mode=LIVE"),
    );
    const statusBody = await statusRes.json();

    expect(statusBody.state).toBe("invalid_auth");
    expect(statusBody.reachable).toBe(false);
    expect(statusBody.message).toMatch(/COLAB_IMAGE_API_TOKEN/);
    expect(JSON.stringify(statusBody)).not.toContain("wrong-token-do-not-leak");
  });

  it("completes Colab live generation and uploads output image to Supabase Storage", async () => {
    process.env.AI_IMAGE_PROVIDER = "colab";
    process.env.COLAB_IMAGE_API_URL = "https://live-colab.trycloudflare.com";
    process.env.COLAB_IMAGE_API_TOKEN = "valid-colab-token";

    const pngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

    vi.spyOn(global, "fetch")
      // 1. Pre-flight /health check
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: "ok" }), { status: 200 }))
      // 2. POST /generate call
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ images: [{ mime_type: "image/png", data: pngBase64 }] }), {
          status: 200,
        }),
      );

    mockUploadFile.mockResolvedValue({
      url: "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/user_colab_1/media/ai-gen.png",
      filename: "ai-gen.png",
      storageKey: "user_colab_1/media/ai-gen.png",
      storageProvider: "SUPABASE",
      storageBucket: "social-ai-media",
      sizeBytes: 68,
      mimeType: "image/png",
    });

    mockPrisma.mediaAsset.create.mockResolvedValue({ id: "asset_colab_1" });
    mockPrisma.usageRecord.upsert.mockResolvedValue({});

    const res = await generateImageRoute(
      new Request("http://localhost:3000/api/ai/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Cold brew in studio light",
          aspectRatio: "1:1",
          overlayText: "Weekend Special",
          mode: "LIVE",
        }),
      }),
    );

    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.provider).toBe("Stable Diffusion 1.5 (Google Colab GPU)");
    expect(body.storageProvider).toBe("SUPABASE");
    expect(body.url).toContain("https://dxflwusixfjslvcpzppg.supabase.co/");
    expect(mockUploadFile).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(body)).not.toContain("valid-colab-token");
  });

  it("allows Demo mode without any live credentials", async () => {
    delete process.env.AI_IMAGE_PROVIDER;
    delete process.env.AI_IMAGE_API_KEY;
    delete process.env.COLAB_IMAGE_API_URL;
    delete process.env.COLAB_IMAGE_API_TOKEN;

    mockGetCurrentWorkspaceLite.mockResolvedValue({ id: "ws_demo", demoMode: true });
    mockGetCurrentWorkspace.mockResolvedValue({ id: "ws_demo", name: "Brew Haven", demoMode: true });
    mockPrisma.mediaAsset.create.mockResolvedValue({ id: "asset_demo_1" });
    mockPrisma.usageRecord.upsert.mockResolvedValue({});

    const statusRes = await getImageStatusRoute(new Request("http://localhost:3000/api/ai/image?mode=DEMO"));
    const statusBody = await statusRes.json();
    expect(statusRes.status).toBe(200);
    expect(statusBody.mode).toBe("DEMO");
    expect(statusBody.state).toBe("demo");

    const postRes = await generateImageRoute(
      new Request("http://localhost:3000/api/ai/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Iced coffee", mode: "DEMO" }),
      }),
    );
    const postBody = await postRes.json();
    expect(postRes.status).toBe(200);
    expect(postBody.isDemo).toBe(true);
  });

  it("rejects unauthenticated requests to /api/ai/image", async () => {
    mockGetCurrentUser.mockResolvedValue(null);
    const res = await getImageStatusRoute(new Request("http://localhost:3000/api/ai/image"));
    expect(res.status).toBe(401);
  });

  it("renders aligned frontend UI messages and hides Colab notices for non-Colab providers", () => {
    const colabReady = buildImageStudioPresentation({
      isDemoMode: false,
      status: {
        mode: "LIVE",
        provider: "colab",
        displayName: "Stable Diffusion 1.5 (Google Colab GPU)",
        shortLabel: "Stable Diffusion GPU",
        configured: true,
        reachable: true,
        state: "ready",
        missingEnvVars: [],
        message: "Ready",
      },
    });
    expect(colabReady.badgeVariant).toBe("ready");
    expect(colabReady.badgeLabel).toContain("Google Colab GPU");
    expect(colabReady.canGenerate).toBe(true);

    const openaiReady = buildImageStudioPresentation({
      isDemoMode: false,
      status: {
        mode: "LIVE",
        provider: "openai",
        displayName: "OpenAI DALL-E-3",
        shortLabel: "DALL-E-3",
        configured: true,
        reachable: true,
        state: "ready",
        missingEnvVars: [],
        message: "Ready",
      },
    });
    expect(openaiReady.badgeLabel).toBe("Live Mode Active (OpenAI DALL-E-3)");
    expect(openaiReady.infoMessage).not.toMatch(/colab/i);
    expect(openaiReady.generatingLabel).toBe("Generating with DALL-E-3...");

    const colabOffline = buildImageStudioPresentation({
      isDemoMode: false,
      status: {
        mode: "LIVE",
        provider: "colab",
        displayName: "Stable Diffusion 1.5 (Google Colab GPU)",
        shortLabel: "Stable Diffusion GPU",
        configured: true,
        reachable: false,
        state: "offline",
        missingEnvVars: [],
        message: COLAB_OFFLINE_MESSAGE,
      },
    });
    expect(colabOffline.badgeVariant).toBe("error");
    expect(colabOffline.infoMessage).toBe(COLAB_OFFLINE_MESSAGE);
    expect(colabOffline.canGenerate).toBe(false);
    expect(colabOffline.showSwitchToDemo).toBe(true);

    const demoView = buildImageStudioPresentation({
      isDemoMode: true,
      status: null,
    });
    expect(demoView.canGenerate).toBe(true);
    expect(demoView.infoMessage).toMatch(/Demo Mode/);
  });
});
