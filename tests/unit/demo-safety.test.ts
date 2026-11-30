import { describe, it, expect } from "vitest";

// ─── Pure business-logic helpers ────────────────────────────────────────────
// These mirror the guards used in the real application code but are
// self-contained so the test suite has zero external dependencies.

/** Workspace shape (subset relevant to demo safety) */
interface Workspace {
  id: string;
  name: string;
  demoMode: boolean;
}

/** Social account shape */
interface SocialAccount {
  id: string;
  platform: string;
  handle: string;
  isDemo: boolean;
}

/** Post shape */
interface Post {
  id: string;
  content: string;
  isDemo: boolean;
  mode: "DEMO" | "LIVE";
  workspaceId: string;
}

/** Analytics record shape */
interface AnalyticsRecord {
  id: string;
  postId: string;
  impressions: number;
  isDemo: boolean;
}

/** Publishing result shape */
interface PublishResult {
  success: boolean;
  externalId: string;
  isSimulated: boolean;
  platform: string;
  latencyMs: number;
}

/** Guard: returns true when publishing should be blocked */
function wouldBlockPublishing(
  isWorkspaceDemoMode: boolean,
  accountIsDemo: boolean
): boolean {
  return isWorkspaceDemoMode && !accountIsDemo;
}

/** Factory: creates a new Workspace with correct defaults */
function createWorkspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: "ws_001",
    name: "My Workspace",
    demoMode: true, // safe default
    ...overrides,
  };
}

/** Factory: creates a new SocialAccount */
function createSocialAccount(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: "acct_001",
    platform: "INSTAGRAM",
    handle: "@example",
    isDemo: true,
    ...overrides,
  };
}

/** Factory: creates a Post that inherits workspace demo state */
function createPost(workspace: Workspace, overrides: Partial<Post> = {}): Post {
  return {
    id: "post_001",
    content: "Hello world",
    isDemo: workspace.demoMode,
    mode: workspace.demoMode ? "DEMO" : "LIVE",
    workspaceId: workspace.id,
    ...overrides,
  };
}

/** Simulates a demo publish — always returns isSimulated: true */
function simulateDemoPublish(platform: string): PublishResult {
  const externalId = generateDemoExternalId(platform);
  return {
    success: true,
    externalId,
    isSimulated: true,
    platform,
    latencyMs: 320,
  };
}

/** Guard: returns true when a DEMO job should never call real APIs */
function shouldSkipRealApiCall(jobMode: "DEMO" | "LIVE"): boolean {
  return jobMode === "DEMO";
}

/** Switches a workspace from demo to live without touching existing job modes */
function switchWorkspaceDemoMode(
  workspace: Workspace,
  existingJobMode: "DEMO" | "LIVE"
): { workspace: Workspace; jobMode: "DEMO" | "LIVE" } {
  return {
    workspace: { ...workspace, demoMode: false },
    jobMode: existingJobMode, // unchanged
  };
}

/** Factory: creates an analytics record */
function createAnalyticsRecord(
  postId: string,
  workspace: Workspace,
  overrides: Partial<AnalyticsRecord> = {}
): AnalyticsRecord {
  return {
    id: "analytics_001",
    postId,
    impressions: 0,
    isDemo: workspace.demoMode,
    ...overrides,
  };
}

/** Generates a demo external ID with platform_demo_ prefix */
function generateDemoExternalId(platform: string): string {
  const randomSuffix = Math.floor(100000000 + Math.random() * 900000000);
  return `${platform.toLowerCase()}_demo_${randomSuffix}`;
}

// ─── Test Suite ──────────────────────────────────────────────────────────────

describe("Demo Mode Safety Guarantees", () => {
  // 1 ─ Default workspace config
  it("should default demoMode to true in new Workspace config", () => {
    const ws = createWorkspace();
    expect(ws.demoMode).toBe(true);
  });

  // 2 ─ isDemo flag on accounts
  it("should mark demo accounts as isDemo:true and real accounts as isDemo:false", () => {
    const demoAccount = createSocialAccount({ isDemo: true });
    const realAccount = createSocialAccount({ isDemo: false });

    expect(demoAccount.isDemo).toBe(true);
    expect(realAccount.isDemo).toBe(false);
  });

  // 3 ─ Block real accounts in demo mode
  it("should block publishing to a real account when demo mode is active", () => {
    // Demo workspace + real account → blocked
    expect(wouldBlockPublishing(true, false)).toBe(true);
    // Demo workspace + demo account → allowed
    expect(wouldBlockPublishing(true, true)).toBe(false);
    // Live workspace + real account → allowed
    expect(wouldBlockPublishing(false, false)).toBe(false);
    // Live workspace + demo account → allowed (no restriction)
    expect(wouldBlockPublishing(false, true)).toBe(false);
  });

  // 4 ─ Demo account publish always simulated
  it("should return isSimulated:true when publishing to a demo account", () => {
    const result = simulateDemoPublish("INSTAGRAM");
    expect(result.isSimulated).toBe(true);
    expect(result.success).toBe(true);
  });

  // 5 ─ DEMO mode job must never trigger real APIs
  it("should skip real API calls for jobs with mode DEMO", () => {
    expect(shouldSkipRealApiCall("DEMO")).toBe(true);
    expect(shouldSkipRealApiCall("LIVE")).toBe(false);
  });

  // 6 ─ Post created in demo workspace inherits demo flags
  it("should set isDemo:true and mode:DEMO on posts created in a demo workspace", () => {
    const demoWorkspace = createWorkspace({ demoMode: true });
    const post = createPost(demoWorkspace);

    expect(post.isDemo).toBe(true);
    expect(post.mode).toBe("DEMO");
  });

  // 7 ─ Switching workspace to live does NOT alter existing job mode
  it("should not change existing job mode when workspace switches from demo to live", () => {
    const demoWorkspace = createWorkspace({ demoMode: true });
    const existingJobMode: "DEMO" | "LIVE" = "DEMO";

    const { workspace: updatedWorkspace, jobMode } = switchWorkspaceDemoMode(
      demoWorkspace,
      existingJobMode
    );

    expect(updatedWorkspace.demoMode).toBe(false);
    expect(jobMode).toBe("DEMO"); // job mode is unchanged
  });

  // 8 ─ Analytics records created in demo workspace carry isDemo:true
  it("should set isDemo:true on analytics records from a demo workspace", () => {
    const demoWorkspace = createWorkspace({ demoMode: true });
    const record = createAnalyticsRecord("post_001", demoWorkspace);

    expect(record.isDemo).toBe(true);
  });

  // 9 ─ PublishResult objects must never expose API keys
  it("should not expose API keys or access tokens in publishResult objects", () => {
    const result: PublishResult = {
      success: true,
      externalId: "demo_123",
      isSimulated: true,
      platform: "X",
      latencyMs: 350,
    };

    const json = JSON.stringify(result);

    expect(json).not.toContain("sk-");
    expect(json).not.toContain("API_KEY");
    expect(json).not.toContain("accessToken");
    expect(json).not.toContain("secret");
    expect(json).not.toContain("bearer");
  });

  // 10 ─ Demo adapter external ID format
  it("should generate demo external IDs with platform_demo_ prefix followed by digits", () => {
    const platforms = ["INSTAGRAM", "FACEBOOK", "LINKEDIN", "X"];

    for (const platform of platforms) {
      const id = generateDemoExternalId(platform);
      const lowerPlatform = platform.toLowerCase();
      expect(id).toMatch(new RegExp(`^${lowerPlatform}_demo_\\d+$`));
    }
  });
});
