import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import {
  generateContent,
  generateGeminiContent,
  buildCampaignPrompt,
  resolveWorkspaceAIParams,
  type WorkspaceAIContext,
} from "@/lib/ai";

describe("Workspace Profile AI Generation Unit Tests", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  // 1. Workspace creation sets demoMode true by default
  it("Workspace creation sets demoMode true by default", () => {
    const schemaPath = path.resolve(process.cwd(), "prisma/schema.prisma");
    const schemaContent = fs.readFileSync(schemaPath, "utf-8");

    // Match Workspace model definition and verify demoMode defaults to true
    const workspaceModelMatch = schemaContent.match(/model Workspace\s*\{([\s\S]*?)\n\}/);
    expect(workspaceModelMatch).not.toBeNull();

    const workspaceFields = workspaceModelMatch![1];
    expect(workspaceFields).toMatch(/demoMode\s+Boolean\s+@default\(true\)/);
  });

  // 2. AI generation uses workspace profile when request body omits fields
  it("AI generation uses workspace profile when request body omits fields", () => {
    const wsProfile: WorkspaceAIContext = {
      name: "Acme Workspace",
      demoMode: true,
      businessProfile: {
        businessName: "Acme Roasters",
        description: "Specialty coffee roastery in Bengaluru",
        industry: "Food & Beverage",
        targetAudience: "Coffee connoisseurs",
      },
      brandKit: {
        brandTone: "Warm, refined, knowledgeable",
      },
    };

    // Body only provides topic, omitting businessName, industry, targetAudience, tone, etc.
    const requestBody = {
      topic: "Ethiopian Yirgacheffe Single Origin",
    };

    const resolved = resolveWorkspaceAIParams(requestBody, wsProfile);

    // Precedence: Request Body > Workspace Profile > Empty / Default
    expect(resolved.businessName).toBe("Acme Roasters");
    expect(resolved.businessDescription).toBe("Specialty coffee roastery in Bengaluru");
    expect(resolved.industry).toBe("Food & Beverage");
    expect(resolved.targetAudience).toBe("Coffee connoisseurs");
    expect(resolved.tone).toBe("Warm, refined, knowledgeable");

    // Verify empty/default fallback when both body and workspace profile omit fields
    const emptyWs: WorkspaceAIContext = {
      name: "Fallback Name",
      businessProfile: null,
      brandKit: null,
    };
    const resolvedEmpty = resolveWorkspaceAIParams({ topic: "General Updates" }, emptyWs);
    expect(resolvedEmpty.businessName).toBe("Fallback Name");
    expect(resolvedEmpty.industry).toBe("General");
    expect(resolvedEmpty.targetAudience).toBe("General Audience");
    expect(resolvedEmpty.tone).toBe("Friendly, modern, energetic");

    const resolvedNoWs = resolveWorkspaceAIParams({ topic: "General Updates" }, null);
    expect(resolvedNoWs.businessName).toBe("Our Business");
  });

  // 3. AI generation uses request body values over workspace profile
  it("AI generation uses request body values over workspace profile", () => {
    const wsProfile: WorkspaceAIContext = {
      name: "Downtown Gym",
      businessProfile: {
        businessName: "Downtown Fitness Center",
        industry: "General Fitness",
        targetAudience: "Casual gym goers",
      },
    };

    const requestBody = {
      topic: "High Intensity Kettlebell Boot Camp",
      businessName: "Northstar Fitness",
    };

    const resolved = resolveWorkspaceAIParams(requestBody, wsProfile);
    expect(resolved.businessName).toBe("Northstar Fitness");

    const prompt = buildCampaignPrompt(resolved);
    expect(prompt).toContain("Northstar Fitness");
    expect(prompt).not.toContain("Downtown Fitness Center");
  });

  // 4. Demo mode returns demo content without calling external API
  it("Demo mode returns demo content without calling external API", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const result = await generateContent({
      businessName: "Demo Cafe",
      topic: "Artisan Latte Art",
      platforms: ["INSTAGRAM", "X"],
      contentType: "Promotional post",
      mode: "DEMO",
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.isDemo).toBe(true);
    expect(result.provider).toContain("Demo");
  });

  // 5. Live mode with missing API key throws clear error
  it("Live mode with missing API key throws clear error", async () => {
    process.env.AI_TEXT_PROVIDER = "gemini";
    delete process.env.AI_TEXT_API_KEY;

    await expect(
      generateContent({
        topic: "Summer Nitro Brew",
        platforms: ["INSTAGRAM"],
        contentType: "Post",
        mode: "LIVE",
      })
    ).rejects.toThrow(/AI_TEXT_API_KEY/);
  });

  // 6. Live mode never silently falls back to demo
  it("Live mode never silently falls back to demo", async () => {
    process.env.AI_TEXT_PROVIDER = "gemini";
    process.env.AI_TEXT_API_KEY = "invalid-key-xyz";

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      json: async () => ({
        error: { message: "API key not valid. Please pass a valid API key." },
      }),
    } as any);

    let result: any = null;
    let thrownError: any = null;
    try {
      result = await generateContent({
        topic: "Summer Cold Brew",
        platforms: ["INSTAGRAM"],
        contentType: "Post",
        mode: "LIVE",
      });
    } catch (err) {
      thrownError = err;
    }

    expect(result).toBeNull();
    expect(thrownError).not.toBeNull();
    expect(thrownError.message).toMatch(/Invalid or unauthorized/);
  });

  // 7. generateDemoContent uses provided businessName
  it("generateDemoContent uses provided businessName", async () => {
    const result = await generateContent({
      businessName: "Northstar Fitness",
      topic: "New HIIT Class",
      platforms: ["INSTAGRAM", "X", "LINKEDIN"],
      contentType: "Announcement",
      mode: "DEMO",
    });

    expect(result.isDemo).toBe(true);
    expect(result.headline).toContain("Northstar Fitness");
    expect(result.mainMessage).toContain("Northstar Fitness");
    expect(result.headline).not.toContain("Brew Haven");
    expect(result.mainMessage).not.toContain("Brew Haven");
  });

  // 8. Different workspaces use different profiles
  it("Different workspaces use different profiles", () => {
    const workspaceA: WorkspaceAIContext = {
      name: "Northstar Gym",
      businessProfile: {
        businessName: "Northstar Fitness Hub",
        industry: "CrossFit & Athletic Training",
        targetAudience: "High performance athletes",
        description: "Premier strength and conditioning facility",
      },
      brandKit: {
        brandTone: "Bold, intense, inspiring",
      },
    };

    const workspaceB: WorkspaceAIContext = {
      name: "Petals & Bloom",
      businessProfile: {
        businessName: "Petals & Bloom Floral Studio",
        industry: "Boutique Floristry",
        targetAudience: "Couples and event planners",
        description: "Artisanal floral arrangements and wedding designs",
      },
      brandKit: {
        brandTone: "Elegant, poetic, gentle",
      },
    };

    const sharedRequest = {
      topic: "Grand Reopening Special",
      contentType: "Promotional post",
      platforms: ["INSTAGRAM"],
    };

    const resolvedA = resolveWorkspaceAIParams(sharedRequest, workspaceA);
    const resolvedB = resolveWorkspaceAIParams(sharedRequest, workspaceB);

    const promptA = buildCampaignPrompt(resolvedA);
    const promptB = buildCampaignPrompt(resolvedB);

    expect(promptA).toContain("Northstar Fitness Hub");
    expect(promptA).toContain("CrossFit & Athletic Training");
    expect(promptA).toContain("Bold, intense, inspiring");

    expect(promptB).toContain("Petals & Bloom Floral Studio");
    expect(promptB).toContain("Boutique Floristry");
    expect(promptB).toContain("Elegant, poetic, gentle");

    expect(promptA).not.toEqual(promptB);
  });

  // 9. Gemini auth failure returns descriptive error
  it("Gemini auth failure returns descriptive error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        json: async () => ({
          error: {
            code: 401,
            message: "API key not valid. Please pass a valid API key.",
            status: "UNAUTHENTICATED",
          },
        }),
      })
    );

    await expect(
      generateGeminiContent(
        {
          topic: "Coffee Release",
          platforms: ["X"],
          contentType: "Announcement",
        },
        "AQ.invalid_api_key_test"
      )
    ).rejects.toThrow(/Invalid or unauthorized/);
  });

  // 10. Provider failure never returns demo output
  it("Provider failure never returns demo output", async () => {
    process.env.AI_TEXT_PROVIDER = "gemini";
    process.env.AI_TEXT_API_KEY = "test-key";

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        statusText: "Internal Server Error",
        json: async () => ({
          error: {
            code: 500,
            message: "An internal error has occurred.",
          },
        }),
      })
    );

    let result: any = null;
    let thrownError: any = null;

    try {
      result = await generateContent({
        topic: "Coffee Release",
        platforms: ["X"],
        contentType: "Announcement",
        mode: "LIVE",
      });
    } catch (err) {
      thrownError = err;
    }

    expect(thrownError).not.toBeNull();
    expect(result).toBeNull();
    expect(result?.isDemo).toBeUndefined();
  });
});
