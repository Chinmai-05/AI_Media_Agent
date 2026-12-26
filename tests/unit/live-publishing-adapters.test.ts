import { afterEach, describe, expect, it, vi } from "vitest";
import { publishToPlatform } from "@/lib/publishing";

const liveAccount = {
  id: "live-account",
  accountHandle: "brand",
  isDemo: false,
  status: "CONNECTED",
  credential: { accessToken: "test-token" },
};

describe("live publishing adapter safeguards", () => {
  afterEach(() => vi.restoreAllMocks());

  it("does not send unsupported X media and marks it permanent", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await publishToPlatform({
      platform: "X",
      caption: "Hello",
      mediaUrls: ["https://cdn.example/image.jpg"],
      mode: "LIVE",
      account: liveAccount,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.details?.retryable).toBe(false);
  });

  it("does not contact LinkedIn using a placeholder author", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await publishToPlatform({
      platform: "LINKEDIN",
      caption: "Hello",
      mode: "LIVE",
      account: liveAccount,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.errorMessage).toContain("not configured");
    expect(result.details?.retryable).toBe(false);
  });

  it.each([401, 429, 503])("classifies X HTTP %i for bounded retry policy", async (status) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(
      JSON.stringify({ title: "provider error" }),
      { status, headers: { "Content-Type": "application/json" } },
    ));
    const result = await publishToPlatform({
      platform: "X",
      caption: "Hello",
      mode: "LIVE",
      account: liveAccount,
    });

    expect(result.success).toBe(false);
    expect(result.details?.retryable).toBe(status === 429 || status >= 500);
  });
});
