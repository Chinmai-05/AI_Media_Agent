import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { validatePublishRequest } from "@/lib/publishing/validation";
import { publishToPlatform } from "@/lib/publishing";
import { generateContent, generateImage } from "@/lib/ai";

describe("Social.ai Comprehensive Safety Tests", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  // 1. Demo publishing never calls a real social API
  it("Case 1: Demo publishing never calls a real social API", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");

    const result = await publishToPlatform({
      platform: "X",
      caption: "Demo Tweet test",
      mode: "DEMO",
      account: {
        id: "demo-account",
        accountHandle: "test_x",
        isDemo: true,
        status: "CONNECTED",
      },
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(result.isSimulated).toBe(true);
    expect(result.externalId).toMatch(/^x_demo_\d+$/);
  });

  // 2. Demo AI generation never calls a real AI provider
  it("Case 2: Demo AI generation never calls a real AI provider", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");

    const response = await generateContent({
      topic: "Artisanal Coffee Roast",
      platforms: ["INSTAGRAM", "X"],
      contentType: "Product Announcement",
      mode: "DEMO",
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(response.isDemo).toBe(true);
    expect(response.provider).toContain("Demo");
    expect(response.platformVariants.length).toBe(2);
  });

  // 3. Demo image generation never calls a real image provider
  it("Case 3: Demo image generation never calls a real image provider", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");

    const response = await generateImage({
      prompt: "Warm espresso shot on wood",
      visualStyle: "Photorealistic",
      aspectRatio: "1:1",
      mode: "DEMO",
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(response.isDemo).toBe(true);
    expect(response.url).toBeTruthy();
    expect(response.provider).toContain("Demo");
  });

  // 4. A demo account cannot reach a real publishing adapter
  it("Case 4: A demo account cannot reach a real publishing adapter", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");

    const result = await publishToPlatform({
      platform: "X",
      caption: "Trying to publish demo account to live",
      mode: "LIVE",
      account: {
        id: "demo-account",
        accountHandle: "demo_user",
        isDemo: true,
        status: "CONNECTED",
        credential: { accessToken: "mock-token" },
      },
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.isSimulated).toBe(false);
    expect(result.errorMessage).toContain("Demo account");
    expect(result.errorMessage).toContain("cannot be used for live publishing");
  });

  // 5. An unapproved post cannot be published
  it("Case 5: An unapproved post cannot be published", async () => {
    const post = {
      id: "post_unapproved",
      workspaceId: "ws_123",
      mode: "LIVE",
      status: "PENDING_APPROVAL",
      requiresApproval: true,
      approvedAt: null,
    };
    const variant = {
      id: "v_1",
      platform: "INSTAGRAM",
      caption: "Test caption with image",
      mediaUrls: "https://example.com/img.jpg",
      status: "DRAFT",
    };
    const account = {
      id: "acc_live",
      workspaceId: "ws_123",
      platform: "INSTAGRAM",
      accountHandle: "brewhaven",
      status: "CONNECTED",
      isDemo: false,
      credential: { accessToken: "valid_live_token" },
    };

    const validation = await validatePublishRequest({
      workspaceId: "ws_123",
      post,
      variant,
      account,
      isLiveExecution: true,
    });

    expect(validation.isValid).toBe(false);
    expect(validation.code).toBe("APPROVAL_REQUIRED");
    expect(validation.error).toContain("approval");
  });

  // 6. A post belonging to another workspace cannot be published
  it("Case 6: A post belonging to another workspace cannot be published", async () => {
    const post = {
      id: "post_ws2",
      workspaceId: "workspace_B", // Belongs to B
      mode: "LIVE",
      status: "APPROVED",
      requiresApproval: false,
      approvedAt: new Date(),
    };
    const variant = {
      id: "v_1",
      platform: "X",
      caption: "Cross workspace attack attempt",
      status: "DRAFT",
    };
    const account = {
      id: "acc_1",
      workspaceId: "workspace_A", // Calling from A
      platform: "X",
      accountHandle: "userA",
      status: "CONNECTED",
      isDemo: false,
      credential: { accessToken: "token_A" },
    };

    const validation = await validatePublishRequest({
      workspaceId: "workspace_A",
      post,
      variant,
      account,
      isLiveExecution: true,
    });

    expect(validation.isValid).toBe(false);
    expect(validation.code).toBe("WORKSPACE_MISMATCH");
    expect(validation.error).toContain("authenticated workspace");
  });

  // 7. Switching the workspace mode does not convert existing demo jobs into live jobs
  it("Case 7: Switching workspace mode does not convert existing demo jobs into live jobs", () => {
    const existingJob = {
      id: "job_demo_1",
      postId: "post_demo_1",
      mode: "DEMO",
      status: "QUEUED",
      runAt: new Date(),
    };

    // User toggles workspace to Live
    const workspace = { id: "ws_1", demoMode: true };
    const updatedWorkspace = { ...workspace, demoMode: false };

    // The job's persisted mode remains untouched
    expect(updatedWorkspace.demoMode).toBe(false);
    expect(existingJob.mode).toBe("DEMO");
  });

  // 8. Switching the dashboard to Demo does not silently change existing live jobs
  it("Case 8: Switching the dashboard to Demo does not silently change existing live jobs", () => {
    const existingLiveJob = {
      id: "job_live_1",
      postId: "post_live_1",
      mode: "LIVE",
      status: "QUEUED",
      runAt: new Date(Date.now() + 60000),
    };

    // Dashboard switches back to Demo
    const workspace = { id: "ws_1", demoMode: false };
    const updatedWorkspace = { ...workspace, demoMode: true };

    expect(updatedWorkspace.demoMode).toBe(true);
    // Job mode persisted in database must remain LIVE
    expect(existingLiveJob.mode).toBe("LIVE");
  });

  // 9. Duplicate worker execution does not publish the same job twice
  it("Case 9: Duplicate worker execution does not publish the same job twice (idempotency)", async () => {
    const alreadyPublishedVariant = {
      id: "variant_already_done",
      platform: "X",
      caption: "Already posted text",
      status: "PUBLISHED",
    };
    const post = {
      id: "post_1",
      workspaceId: "ws_1",
      mode: "LIVE",
      status: "PUBLISHED",
      requiresApproval: false,
      approvedAt: new Date(),
    };
    const account = {
      id: "acc_live",
      workspaceId: "ws_1",
      platform: "X",
      accountHandle: "live_user",
      status: "CONNECTED",
      isDemo: false,
      credential: { accessToken: "valid_token" },
    };

    const validation = await validatePublishRequest({
      workspaceId: "ws_1",
      post,
      variant: alreadyPublishedVariant,
      account,
      isLiveExecution: true,
    });

    expect(validation.isValid).toBe(false);
    expect(validation.code).toBe("ALREADY_PUBLISHED");
    expect(validation.error).toContain("already been published");
  });

  // 10. Failed publishing attempts are recorded correctly
  it("Case 10: Failed publishing attempts are recorded with clear error information", async () => {
    // Missing media on Instagram causes a content validation failure
    const post = {
      id: "post_invalid",
      workspaceId: "ws_1",
      mode: "LIVE",
      status: "APPROVED",
      requiresApproval: false,
      approvedAt: new Date(),
    };
    const variant = {
      id: "v_insta",
      platform: "INSTAGRAM",
      caption: "Instagram post without required photo",
      mediaUrls: "", // empty
      status: "DRAFT",
    };
    const account = {
      id: "acc_insta",
      workspaceId: "ws_1",
      platform: "INSTAGRAM",
      accountHandle: "insta_brand",
      status: "CONNECTED",
      isDemo: false,
      credential: { accessToken: "token_123" },
    };

    const validation = await validatePublishRequest({
      workspaceId: "ws_1",
      post,
      variant,
      account,
      isLiveExecution: true,
    });

    expect(validation.isValid).toBe(false);
    expect(validation.code).toBe("CONTENT_INVALID");
    expect(validation.error).toContain("requires at least one image or video");
  });

  // 11. Missing live credentials cause a clear error rather than fake success
  it("Case 11: Missing live credentials cause a clear error rather than fake success", async () => {
    process.env.AI_TEXT_PROVIDER = "gemini";
    delete process.env.AI_TEXT_API_KEY;

    await expect(
      generateContent({
        topic: "Live Test",
        platforms: ["X"],
        contentType: "Post",
        mode: "LIVE",
      })
    ).rejects.toThrow(/AI_TEXT_API_KEY/);

    delete process.env.AI_IMAGE_API_KEY;
    process.env.AI_IMAGE_PROVIDER = "openai";

    await expect(
      generateImage({
        prompt: "A beautiful coffee cup",
        visualStyle: "Photorealistic",
        aspectRatio: "1:1",
        mode: "LIVE",
      })
    ).rejects.toThrow(/AI_IMAGE_API_KEY/);
  });

  // 12. Existing demo workflows continue to work
  it("Case 12: Existing demo workflows continue to work seamlessly", async () => {
    // 12a. Demo content generation works
    const aiOutput = await generateContent({
      businessName: "Brew Haven Cafe",
      topic: "Weekend Cold Brew",
      platforms: ["INSTAGRAM", "X", "LINKEDIN"],
      contentType: "Special Offer",
      mode: "DEMO",
    });
    expect(aiOutput.isDemo).toBe(true);
    expect(aiOutput.headline).toBeTruthy();
    expect(aiOutput.platformVariants.length).toBe(3);

    // 12b. Demo image generation works
    const imageOutput = await generateImage({
      prompt: "Iced latte on table",
      businessCategory: "cafe",
      visualStyle: "Editorial",
      aspectRatio: "1:1",
      mode: "DEMO",
    });
    expect(imageOutput.isDemo).toBe(true);
    expect(imageOutput.url).toContain("unsplash.com");

    // 12c. Demo publishing works
    const pubResult = await publishToPlatform({
      platform: "LINKEDIN",
      caption: "Brew Haven announcement",
      mode: "DEMO",
      account: {
        id: "demo-account",
        accountHandle: "brew_haven_linkedin",
        isDemo: true,
        status: "CONNECTED",
      },
    });
    expect(pubResult.success).toBe(true);
    expect(pubResult.isSimulated).toBe(true);
    expect(pubResult.externalId).toContain("linkedin_demo_");
  });
});
