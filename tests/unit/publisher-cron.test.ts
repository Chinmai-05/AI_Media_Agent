import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/scheduling/queue", () => ({ processDueJobs: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentWorkspace: vi.fn() }));

import { getCurrentWorkspace } from "@/lib/auth/session";
import { processDueJobs } from "@/lib/scheduling/queue";
import { GET, POST } from "@/app/api/cron/publisher/route";
import { isAuthorizedPublisherRequest } from "@/lib/scheduling/auth";

const secret = "test-only-cron-secret-with-at-least-32-characters";

describe("publisher cron authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", secret);
    vi.mocked(processDueJobs).mockResolvedValue({ processedCount: 0, results: [] });
    vi.mocked(getCurrentWorkspace).mockResolvedValue(null);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("accepts only a configured bearer secret with sufficient length", () => {
    expect(isAuthorizedPublisherRequest(new Request("http://local", {
      headers: { Authorization: `Bearer ${secret}` },
    }))).toBe(true);
    expect(isAuthorizedPublisherRequest(new Request("http://local", {
      headers: { Authorization: "Bearer wrong-secret" },
    }))).toBe(false);
    vi.stubEnv("CRON_SECRET", "short");
    expect(isAuthorizedPublisherRequest(new Request("http://local", {
      headers: { Authorization: "Bearer short" },
    }))).toBe(false);
  });

  it("rejects unauthenticated requests without processing jobs", async () => {
    const response = await GET(new Request("http://local/api/cron/publisher"));
    expect(response.status).toBe(401);
    expect(processDueJobs).not.toHaveBeenCalled();
  });

  it("allows the worker's bearer secret to process all due jobs", async () => {
    const response = await POST(new Request("http://local/api/cron/publisher", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
    }));
    expect(response.status).toBe(200);
    expect(processDueJobs).toHaveBeenCalledWith(undefined);
  });

  it("limits dashboard-triggered runs to the authenticated workspace", async () => {
    vi.mocked(getCurrentWorkspace).mockResolvedValue({ id: "workspace-1" } as any);
    const response = await POST(new Request("http://local/api/cron/publisher", { method: "POST" }));
    expect(response.status).toBe(200);
    expect(processDueJobs).toHaveBeenCalledWith("workspace-1");
  });

  it("requires machine configuration when there is no authenticated user", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const response = await GET(new Request("http://local/api/cron/publisher"));
    expect(response.status).toBe(503);
    expect(processDueJobs).not.toHaveBeenCalled();
  });
});
