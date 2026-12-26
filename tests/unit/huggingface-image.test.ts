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
  computeBufferChecksum: () => "sha256_hf_mock_checksum",
  uploadFile: (...args: any[]) => mockUploadFile(...args),
  deleteFile: (...args: any[]) => mockDeleteFile(...args),
}));

import { generateImage } from "@/lib/ai";
import { getImageProviderStatus } from "@/lib/ai/image-providers";
import { buildImageStudioPresentation } from "@/lib/ai/image-ui-status";
import { GET as getImageStatusRoute, POST as generateImageRoute } from "@/app/api/ai/image/route";

function sampleGradioSchema(endpointName = "/generate_image", stepsParam = "steps", includeDims = false) {
  const params: any[] = [
    { parameter_name: "prompt", type: "string" },
    { parameter_name: "negative_prompt", parameter_default: "", parameter_has_default: true, type: "string" },
    { parameter_name: stepsParam, parameter_default: 25, parameter_has_default: true, type: "number" },
    { parameter_name: "seed", parameter_default: 42, parameter_has_default: true, type: "number" },
  ];
  if (includeDims) {
    params.push({ parameter_name: "width", type: "number" }, { parameter_name: "height", type: "number" });
  }
  return {
    named_endpoints: {
      [endpointName]: {
        parameters: params,
        returns: [{ component: "Image", python_type: { type: "filepath" } }],
      },
    },
  };
}

describe("Hugging Face ZeroGPU Space image provider integration", () => {
  const originalEnv = process.env;
  const samplePngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.AI_IMAGE_API_KEY;
    delete process.env.COLAB_IMAGE_API_URL;
    delete process.env.COLAB_IMAGE_API_TOKEN;

    mockGetCurrentUser.mockResolvedValue({
      id: "user_hf_1",
      email: "hf@socialai.test",
      name: "HF User",
    });

    const liveWorkspace = {
      id: "ws_hf_1",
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

  it("uses X-HF-Authorization on every request, maps schema parameters, polls SSE, and uploads to Supabase", async () => {
    process.env.AI_IMAGE_PROVIDER = "huggingface";
    process.env.HF_SPACE_URL = "https://chinmai05-socialai-sd15.hf.space/";
    process.env.HF_TOKEN = "hf_secret_token_do_not_leak";

    const ssePayload = [
      "event: heartbeat\ndata: null\n\n",
      "event: generating\ndata: null\n\n",
      'event: complete\ndata: [{"path":"/tmp/gradio/out123/image.png","url":"https://chinmai05-socialai-sd15.hf.space/gradio_api/file=/tmp/gradio/out123/image.png"}]\n\n',
    ].join("");

    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify(sampleGradioSchema("/generate_image", "steps", false)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ event_id: "evt_abc_123" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(ssePayload, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(samplePngBytes, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        }),
      );

    mockUploadFile.mockResolvedValue({
      url: "https://dxflwusixfjslvcpzppg.supabase.co/storage/v1/object/public/social-ai-media/user_hf_1/media/hf-gen.png",
      filename: "hf-gen.png",
      storageKey: "user_hf_1/media/hf-gen.png",
      storageProvider: "SUPABASE",
      storageBucket: "social-ai-media",
      sizeBytes: samplePngBytes.length,
      mimeType: "image/png",
    });
    mockPrisma.mediaAsset.create.mockResolvedValue({ id: "asset_hf_1" });
    mockPrisma.usageRecord.upsert.mockResolvedValue({});

    const postRes = await generateImageRoute(
      new Request("http://localhost:3000/api/ai/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Specialty iced coffee in sunlight",
          negativePrompt: "blurry, text",
          numInferenceSteps: 28,
          seed: 777,
          aspectRatio: "1:1",
          overlayText: "Summer Special",
          mode: "LIVE",
        }),
      }),
    );

    const body = await postRes.json();
    expect(postRes.status).toBe(200);
    expect(body.provider).toBe("Stable Diffusion 1.5 (Hugging Face ZeroGPU)");
    expect(body.storageProvider).toBe("SUPABASE");
    expect(body.mediaAssetId).toBe("asset_hf_1");
    expect(JSON.stringify(body)).not.toContain("hf_secret_token_do_not_leak");

    expect(fetchSpy).toHaveBeenCalledTimes(4);

    // Every request must send X-HF-Authorization and NOT Authorization
    for (const [, init] of fetchSpy.mock.calls) {
      const headers = (init?.headers || {}) as Record<string, string>;
      expect(headers["X-HF-Authorization"]).toBe("Bearer hf_secret_token_do_not_leak");
      expect(headers["Authorization"]).toBeUndefined();
    }

    expect(fetchSpy.mock.calls[0][0]).toBe("https://chinmai05-socialai-sd15.hf.space/gradio_api/info");
    expect(fetchSpy.mock.calls[1][0]).toBe("https://chinmai05-socialai-sd15.hf.space/gradio_api/call/v2/generate_image");

    const submittedBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(submittedBody).toEqual({
      prompt: "Specialty iced coffee in sunlight",
      negative_prompt: "blurry, text",
      steps: 28,
      seed: 777,
    });
    expect(submittedBody.width).toBeUndefined();

    expect(fetchSpy.mock.calls[2][0]).toBe(
      "https://chinmai05-socialai-sd15.hf.space/gradio_api/call/generate_image/evt_abc_123",
    );
    expect(fetchSpy.mock.calls[3][0]).toBe(
      "https://chinmai05-socialai-sd15.hf.space/gradio_api/file=/tmp/gradio/out123/image.png",
    );
  });

  it("downloads relative Gradio file paths when url field is absent", async () => {
    process.env.AI_IMAGE_PROVIDER = "huggingface";
    process.env.HF_SPACE_URL = "https://chinmai05-socialai-sd15.hf.space";
    process.env.HF_TOKEN = "hf_token_path_only";

    const ssePayload = 'event: complete\ndata: [{"path":"/tmp/gradio/abc/render.jpg"}]\n\n';
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(sampleGradioSchema("/predict", "num_inference_steps", true)), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ event_id: "evt_rel_1" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(ssePayload, { status: 200 }))
      .mockResolvedValueOnce(new Response(samplePngBytes, { status: 200, headers: { "Content-Type": "image/jpeg" } }));

    const res = await generateImage({
      prompt: "Espresso bar",
      visualStyle: "Editorial Magazine",
      aspectRatio: "4:5",
      numInferenceSteps: 20,
      mode: "LIVE",
    });

    const submitted = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(submitted.num_inference_steps).toBe(20);
    expect(submitted.width).toBe(448);
    expect(submitted.height).toBe(560);
    expect(typeof submitted.seed).toBe("number");
    expect(fetchSpy.mock.calls[3][0]).toBe(
      "https://chinmai05-socialai-sd15.hf.space/gradio_api/file=/tmp/gradio/abc/render.jpg",
    );
    expect(res.mimeType).toBe("image/jpeg");
    expect(res.imageBuffer?.length).toBeGreaterThan(0);
  });

  it("fails clearly when HF_TOKEN or HF_SPACE_URL is missing", async () => {
    process.env.AI_IMAGE_PROVIDER = "huggingface";
    process.env.HF_SPACE_URL = "https://chinmai05-socialai-sd15.hf.space";
    delete process.env.HF_TOKEN;

    const status = await getImageProviderStatus({ mode: "LIVE", probeRemote: true });
    expect(status.configured).toBe(false);
    expect(status.state).toBe("missing_config");
    expect(status.missingEnvVars).toEqual(["HF_TOKEN"]);

    const res = await generateImageRoute(
      new Request("http://localhost:3000/api/ai/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Coffee", mode: "LIVE" }),
      }),
    );
    const body = await res.json();
    expect(res.status).toBe(400);
    expect(body.code).toBe("HF_CONFIG_MISSING");
    expect(body.missingEnvVars).toEqual(["HF_TOKEN"]);
  });

  it("handles invalid HF token (401/403) without exposing secret values", async () => {
    process.env.AI_IMAGE_PROVIDER = "huggingface";
    process.env.HF_SPACE_URL = "https://chinmai05-socialai-sd15.hf.space";
    process.env.HF_TOKEN = "hf_invalid_secret_999";

    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Invalid credentials" }), { status: 401 }),
    );

    const statusRes = await getImageStatusRoute(new Request("http://localhost:3000/api/ai/image?mode=LIVE"));
    const statusBody = await statusRes.json();

    expect(statusBody.state).toBe("invalid_auth");
    expect(statusBody.reachable).toBe(false);
    expect(statusBody.message).toMatch(/HF_TOKEN/);
    expect(JSON.stringify(statusBody)).not.toContain("hf_invalid_secret_999");
  });

  it("handles ZeroGPU quota exhaustion both on HTTP 429 and SSE error event", async () => {
    process.env.AI_IMAGE_PROVIDER = "huggingface";
    process.env.HF_SPACE_URL = "https://chinmai05-socialai-sd15.hf.space";
    process.env.HF_TOKEN = "hf_quota_token";

    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(sampleGradioSchema()), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ event_id: "evt_q_1" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response('event: error\ndata: "You have exceeded your ZeroGPU runs limit"\n\n', { status: 200 }),
      );

    const postRes = await generateImageRoute(
      new Request("http://localhost:3000/api/ai/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Pour over coffee", mode: "LIVE" }),
      }),
    );
    const body = await postRes.json();
    expect(postRes.status).toBe(429);
    expect(body.code).toBe("ZEROGPU_QUOTA_EXCEEDED");
    expect(body.state).toBe("quota_exhausted");
  });

  it("handles Space unavailable (503 runtime error) and does not retry duplicate GPU jobs on timeout", async () => {
    process.env.AI_IMAGE_PROVIDER = "huggingface";
    process.env.HF_SPACE_URL = "https://chinmai05-socialai-sd15.hf.space";
    process.env.HF_TOKEN = "hf_test_token";

    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response("Your space is in error, check its status on hf.co", { status: 503 }),
    );

    const statusRes = await getImageStatusRoute(new Request("http://localhost:3000/api/ai/image?mode=LIVE"));
    const statusBody = await statusRes.json();
    expect(statusBody.state).toBe("offline");
    expect(statusBody.reachable).toBe(false);
    expect(statusBody.message).toMatch(/unavailable/i);

    vi.restoreAllMocks();
    const abortErr = Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(sampleGradioSchema()), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ event_id: "evt_t_1" }), { status: 200 }))
      .mockRejectedValueOnce(abortErr);

    await expect(
      generateImage({ prompt: "Latte art", visualStyle: "Photorealistic", aspectRatio: "1:1", mode: "LIVE" }),
    ).rejects.toThrow(/timed out/i);

    // Must not resubmit POST /gradio_api/call/v2/generate_image after timeout
    const postCalls = fetchSpy.mock.calls.filter(([url]) => String(url).includes("/gradio_api/call/v2/"));
    expect(postCalls).toHaveLength(1);
  });

  it("rejects malformed Gradio responses cleanly", async () => {
    process.env.AI_IMAGE_PROVIDER = "huggingface";
    process.env.HF_SPACE_URL = "https://chinmai05-socialai-sd15.hf.space";
    process.env.HF_TOKEN = "hf_test_token";

    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(sampleGradioSchema()), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ missing_event_id: true }), { status: 200 }));

    await expect(
      generateImage({ prompt: "Latte", visualStyle: "Photorealistic", aspectRatio: "1:1", mode: "LIVE" }),
    ).rejects.toThrow(/event_id/);
  });

  it("maps UI status presentations for Hugging Face states without showing Colab instructions", () => {
    const baseReady = {
      mode: "LIVE" as const,
      provider: "huggingface",
      displayName: "Stable Diffusion 1.5 (Hugging Face ZeroGPU)",
      shortLabel: "Hugging Face ZeroGPU",
      configured: true,
      reachable: true,
      state: "ready" as const,
      missingEnvVars: [],
      message: "Connected / available",
    };

    const ready = buildImageStudioPresentation({ isDemoMode: false, status: baseReady });
    expect(ready.badgeVariant).toBe("ready");
    expect(ready.infoMessage).toMatch(/Connected \/ available/);
    expect(ready.infoMessage).not.toMatch(/colab/i);

    const waiting = buildImageStudioPresentation({
      isDemoMode: false,
      status: baseReady,
      generationPhase: "waiting",
    });
    expect(waiting.infoMessage).toMatch(/Waiting for GPU/);
    expect(waiting.generatingLabel).toBe("Waiting for GPU...");

    const acquired = buildImageStudioPresentation({
      isDemoMode: false,
      status: baseReady,
      generationPhase: "acquired",
    });
    expect(acquired.infoMessage).toMatch(/GPU acquired/);
    expect(acquired.generatingLabel).toBe("GPU Acquired · Generating...");

    const quota = buildImageStudioPresentation({
      isDemoMode: false,
      status: { ...baseReady, reachable: false, state: "quota_exhausted", message: "Quota exhausted" },
    });
    expect(quota.badgeLabel).toBe("Hugging Face ZeroGPU Quota Exhausted");
    expect(quota.canGenerate).toBe(false);
    expect(quota.showSwitchToDemo).toBe(true);

    const unavailable = buildImageStudioPresentation({
      isDemoMode: false,
      status: { ...baseReady, reachable: false, state: "offline", message: "Space unavailable" },
    });
    expect(unavailable.badgeLabel).toBe("Space Unavailable");
    expect(unavailable.canGenerate).toBe(false);
  });
});
