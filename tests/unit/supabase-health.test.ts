import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCookies, mockGetBucket } = vi.hoisted(() => ({
  mockCookies: vi.fn(() => ({
    getAll: () => [],
    set: vi.fn(),
  })),
  mockGetBucket: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: () => mockCookies(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({})),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    storage: {
      getBucket: (...args: any[]) => mockGetBucket(...args),
    },
  })),
}));

import { GET as getSupabaseHealth } from "@/app/api/supabase/health/route";

describe("/api/supabase/health and storage migration safety", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      NEXT_PUBLIC_SUPABASE_URL: "https://dxflwusixfjslvcpzppg.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
      STORAGE_BUCKET: "social-ai-media",
    };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  });

  it("verifies Supabase Auth + PostgREST connectivity without any todos test table and never leaks secrets", async () => {
    process.env.SUPABASE_SECRET_KEY = "sb_secret_super_sensitive_value";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "legacy_service_role_sensitive_value";

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      expect(url).not.toContain("todos");
      if (url.endsWith("/auth/v1/health")) {
        return new Response(JSON.stringify({ version: "v2.200.0", name: "GoTrue" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/rest/v1/_socialai_connectivity_probe")) {
        return new Response(
          JSON.stringify({ code: "PGRST205", message: "Could not find the table in schema cache" }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    globalThis.fetch = fetchMock as any;

    mockGetBucket.mockResolvedValue({
      data: { id: "social-ai-media", public: true },
      error: null,
    });

    const response = await getSupabaseHealth();
    const body = await response.json();
    const serialized = JSON.stringify(body);

    expect(response.status).toBe(200);
    expect(body.connected).toBe(true);
    expect(body.projectRef).toBe("dxflwusixfjslvcpzppg");
    expect(body.auth).toEqual({ reachable: true, status: 200 });
    expect(body.database).toEqual({ reachable: true, status: 404, code: "PGRST205" });
    expect(body.storage).toEqual({
      secretConfigured: true,
      bucket: "social-ai-media",
      bucketExists: true,
      bucketPublic: true,
    });
    expect(serialized).not.toContain("sb_secret_super_sensitive_value");
    expect(serialized).not.toContain("legacy_service_role_sensitive_value");
    expect(serialized).not.toContain("sb_publishable_test_key");
  });

  it("reports secretConfigured=false gracefully when server secret is empty", async () => {
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/auth/v1/health")) {
        return new Response(JSON.stringify({ name: "GoTrue" }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: "PGRST205" }), { status: 404 });
    }) as any;

    const response = await getSupabaseHealth();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.connected).toBe(true);
    expect(body.storage).toEqual({
      secretConfigured: false,
      bucket: "social-ai-media",
      bucketExists: null,
      bucketPublic: null,
    });
    expect(mockGetBucket).not.toHaveBeenCalled();
  });

  it("returns 502 when Supabase rejects credentials or is unreachable", async () => {
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ message: "Invalid API key" }), { status: 401 });
    }) as any;

    const response = await getSupabaseHealth();
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body.connected).toBe(false);
  });

  it("returns 500 when NEXT_PUBLIC_SUPABASE_URL or publishable key is missing", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const response = await getSupabaseHealth();
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.connected).toBe(false);
    expect(body.error).toMatch(/Missing NEXT_PUBLIC_SUPABASE_URL/i);
  });

  it("validates the storage migration excludes test tables and enforces owner-scoped policies", () => {
    const migrationPath = path.join(
      process.cwd(),
      "supabase",
      "migrations",
      "20261222111737_social_ai_media_storage.sql",
    );
    const rawSql = fs.readFileSync(migrationPath, "utf8");
    const executableSql = rawSql.replace(/--.*$/gm, "");

    expect(rawSql).not.toMatch(/\btodos\b/i);
    expect(executableSql).not.toMatch(/\bCREATE\s+TABLE\b/i);
    expect(executableSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(executableSql).not.toMatch(/\bTRUNCATE\b/i);
    expect(executableSql).not.toMatch(/\bALTER\s+TABLE\b/i);
    expect(executableSql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(executableSql).not.toMatch(/auth\.role\s*\(/i);

    expect(executableSql).toContain("INSERT INTO storage.buckets");
    expect(executableSql).toContain("'social-ai-media'");
    expect(executableSql).toContain("TO anon, authenticated");
    expect(executableSql).toContain("FOR INSERT");
    expect(executableSql).toContain("FOR UPDATE");
    expect(executableSql).toContain("FOR DELETE");
    expect(executableSql).toContain("(select auth.uid())::text");
    expect(executableSql).toContain("WITH CHECK");
  });
});
