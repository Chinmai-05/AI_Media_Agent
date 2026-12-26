import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateImage } from "@/lib/ai";

describe("Live and Demo AI Image Generation Unit & Safety Tests", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  // 1. Demo Mode never calls external image providers
  it("Test 1: Demo Mode never calls external image providers", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");

    const result = await generateImage({
      prompt: "Single-origin espresso cup on granite table",
      visualStyle: "Photorealistic",
      aspectRatio: "1:1",
      mode: "DEMO",
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.isDemo).toBe(true);
    expect(result.url).toBeTruthy();
    expect(result.provider).toContain("Demo");
    expect(result.aspectRatio).toBe("1:1");
  });

  // 2. Demo Mode handles different categories without calling external providers
  it("Test 2: Demo Mode provides curated imagery across categories", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");

    const cafeImg = await generateImage({
      prompt: "Coffee brewing",
      businessCategory: "cafe",
      visualStyle: "Photorealistic",
      aspectRatio: "1:1",
      mode: "DEMO",
    });

    const techImg = await generateImage({
      prompt: "SaaS dashboard visual",
      businessCategory: "technology",
      visualStyle: "Minimal & Clean",
      aspectRatio: "16:9",
      mode: "DEMO",
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(cafeImg.isDemo).toBe(true);
    expect(techImg.isDemo).toBe(true);
    expect(cafeImg.url).toMatch(/^https:\/\/images\.unsplash\.com\//);
    expect(techImg.url).toMatch(/^https:\/\/images\.unsplash\.com\//);
  });

  // 3. Live Mode calls OpenAI DALL-E 3 with mapped dimensions and Bearer token
  it("Test 3: Live Mode calls OpenAI DALL-E 3 with correct headers, size, and model", async () => {
    process.env.AI_IMAGE_PROVIDER = "openai";
    process.env.AI_IMAGE_API_KEY = "sk-test-dalle-key";
    process.env.AI_IMAGE_MODEL = "dall-e-3";

    const mockBase64 = Buffer.from("fake-png-content").toString("base64");
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          {
            b64_json: mockBase64,
          },
        ],
      }),
    } as any);

    const result = await generateImage({
      prompt: "Specialty cold brew pouring with microfoam",
      businessName: "Brew Haven Cafe",
      industry: "Cafe",
      visualStyle: "Photorealistic",
      aspectRatio: "16:9",
      mode: "LIVE",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [callUrl, callOptions] = fetchSpy.mock.calls[0];
    expect(callUrl).toBe("https://api.openai.com/v1/images/generations");
    expect(callOptions?.headers).toMatchObject({
      Authorization: "Bearer sk-test-dalle-key",
      "Content-Type": "application/json",
    });

    const parsedBody = JSON.parse(callOptions?.body as string);
    expect(parsedBody.model).toBe("dall-e-3");
    expect(parsedBody.size).toBe("1792x1024"); // 16:9 ratio
    expect(parsedBody.response_format).toBe("b64_json");
    expect(parsedBody.prompt).toContain("Specialty cold brew");
    expect(parsedBody.prompt).toContain("Brew Haven Cafe");

    expect(result.isDemo).toBe(false);
    expect(result.provider).toBe("OpenAI DALL-E-3");
    expect(result.imageBuffer).toBeDefined();
    expect(result.imageBuffer?.toString()).toBe("fake-png-content");
    expect(result.mimeType).toBe("image/png");
  });

  it("keeps Groq text configuration separate from the existing image provider", async () => {
    process.env.AI_TEXT_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "groq-test-text-key";
    process.env.AI_IMAGE_PROVIDER = "openai";
    process.env.AI_IMAGE_API_KEY = "image-test-key";
    const mockBase64 = Buffer.from("fake-png-content").toString("base64");
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ b64_json: mockBase64 }] }), { status: 200 }));
    await generateImage({ prompt: "A studio product image", visualStyle: "Photorealistic", aspectRatio: "1:1", mode: "LIVE" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe("https://api.openai.com/v1/images/generations");
  });

  // 4. Live Mode maps 9:16 and 4:5 aspect ratios to vertical dimensions
  it("Test 4: Live Mode correctly maps 9:16 aspect ratio to 1024x1792", async () => {
    process.env.AI_IMAGE_PROVIDER = "openai";
    process.env.AI_IMAGE_API_KEY = "sk-test-dalle-key";

    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ url: "https://oaidalleapiprodscus.blob.core.windows.net/test-image.png" }],
      }),
    } as any);

    await generateImage({
      prompt: "Instagram Story Vertical Pour",
      visualStyle: "Luxury Cinematic",
      aspectRatio: "9:16",
      mode: "LIVE",
    });

    const parsedBody = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string);
    expect(parsedBody.size).toBe("1024x1792");
  });

  // 5. Live Mode throws when credentials are not configured
  it("Test 5: Live Mode throws clear provider-specific error when provider or key is missing", async () => {
    delete process.env.AI_IMAGE_API_KEY;
    process.env.AI_IMAGE_PROVIDER = "demo";

    await expect(
      generateImage({
        prompt: "A delicious cappuccino",
        visualStyle: "Photorealistic",
        aspectRatio: "1:1",
        mode: "LIVE",
      })
    ).rejects.toThrow(/Live AI image generation requires AI_IMAGE_PROVIDER/);

    process.env.AI_IMAGE_PROVIDER = "openai";
    await expect(
      generateImage({
        prompt: "A delicious cappuccino",
        visualStyle: "Photorealistic",
        aspectRatio: "1:1",
        mode: "LIVE",
      })
    ).rejects.toThrow(/requires AI_IMAGE_API_KEY/);
  });

  // 6. Live Mode throws on 401 unauthorized and never falls back silently to demo image
  it("Test 6: Live Mode fails with clear message on 401 without silent demo fallback", async () => {
    process.env.AI_IMAGE_PROVIDER = "openai";
    process.env.AI_IMAGE_API_KEY = "sk-invalid-key";

    vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      json: async () => ({
        error: { message: "Incorrect API key provided" },
      }),
    } as any);

    await expect(
      generateImage({
        prompt: "Artisan espresso shot",
        visualStyle: "Photorealistic",
        aspectRatio: "1:1",
        mode: "LIVE",
      })
    ).rejects.toThrow(/Invalid or unauthorized OpenAI API key/);
  });

  // 7. Live Mode throws on rate limit 429
  it("Test 7: Live Mode handles 429 rate limit errors with actionable message", async () => {
    process.env.AI_IMAGE_PROVIDER = "openai";
    process.env.AI_IMAGE_API_KEY = "sk-test-key";

    vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 429,
      statusText: "Too Many Requests",
      json: async () => ({
        error: { message: "Rate limit reached" },
      }),
    } as any);

    await expect(
      generateImage({
        prompt: "Artisan espresso shot",
        visualStyle: "Photorealistic",
        aspectRatio: "1:1",
        mode: "LIVE",
      })
    ).rejects.toThrow(/rate limit or quota exceeded/);
  });

  // 8. Live Mode rejects unsupported provider
  it("Test 8: Live Mode throws error when unsupported provider is configured", async () => {
    process.env.AI_IMAGE_PROVIDER = "midjourney-unofficial";
    process.env.AI_IMAGE_API_KEY = "some-key";

    await expect(
      generateImage({
        prompt: "Artisan espresso shot",
        visualStyle: "Photorealistic",
        aspectRatio: "1:1",
        mode: "LIVE",
      })
    ).rejects.toThrow(/Unsupported live AI image provider: 'midjourney-unofficial'/);
  });

  // 9. Validation: empty prompt is rejected
  it("Test 9: Empty prompt throws a validation error before any API call", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");

    await expect(
      generateImage({
        prompt: "   ",
        visualStyle: "Photorealistic",
        aspectRatio: "1:1",
        mode: "DEMO",
      })
    ).rejects.toThrow(/A valid prompt is required/);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // 10. Credentials safety: response does not leak secret API keys
  it("Test 10: AI Image response never exposes API keys or secrets in serialization", async () => {
    process.env.AI_IMAGE_PROVIDER = "openai";
    process.env.AI_IMAGE_API_KEY = "sk-super-secret-key-12345";

    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ url: "https://oaidalleapiprodscus.blob.core.windows.net/img.png" }],
      }),
    } as any);

    const result = await generateImage({
      prompt: "Latte art rosette",
      visualStyle: "Photorealistic",
      aspectRatio: "1:1",
      mode: "LIVE",
    });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("sk-super-secret-key-12345");
    expect(serialized).not.toContain("API_KEY");
  });
});
