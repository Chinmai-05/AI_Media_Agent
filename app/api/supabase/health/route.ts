import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  createSupabaseStorageAdminClient,
  getSupabaseStorageConfig,
} from "@/lib/storage/supabase";

export const dynamic = "force-dynamic";

function extractProjectRef(supabaseUrl: string): string | null {
  try {
    const parsed = new URL(supabaseUrl);
    const match = parsed.hostname.match(/^([a-z0-9]+)\.supabase\.co$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/**
 * GET /api/supabase/health
 * Verifies connectivity to the configured Supabase project using @supabase/ssr,
 * GoTrue Auth health, PostgREST Data API schema-cache reachability (without requiring
 * any public test table), and server-side Storage bucket availability when configured.
 * Never returns or logs secret keys.
 */
export async function GET() {
  const rawUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const publishableKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ""
  ).trim();
  const bucketName = (
    process.env.STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_STORAGE_BUCKET ||
    "social-ai-media"
  ).trim();

  if (!rawUrl || !publishableKey) {
    return NextResponse.json(
      {
        connected: false,
        supabaseUrl: rawUrl || null,
        projectRef: rawUrl ? extractProjectRef(rawUrl) : null,
        error:
          "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in environment.",
      },
      { status: 500 },
    );
  }

  try {
    // Validate @supabase/ssr cookie/server client initialization
    createClient();

    // Verify Supabase Auth gateway + publishable key and PostgREST/Postgres schema cache in parallel
    const [authResponse, postgrestResponse] = await Promise.all([
      fetch(`${rawUrl}/auth/v1/health`, {
        method: "GET",
        headers: { apikey: publishableKey },
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      }),
      fetch(`${rawUrl}/rest/v1/_socialai_connectivity_probe?limit=0`, {
        method: "GET",
        headers: { apikey: publishableKey },
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      }),
    ]);

    const postgrestBody = await postgrestResponse.text().catch(() => "");
    let postgrestCode: string | null = null;
    try {
      const parsed = JSON.parse(postgrestBody);
      if (parsed && typeof parsed.code === "string") {
        postgrestCode = parsed.code;
      }
    } catch {
      // Ignore non-JSON body on non-standard responses
    }

    // PostgREST returns 200 (if an OpenAPI/view matches) or 404 PGRST205 (schema cache active, no test table needed)
    const databaseReachable =
      postgrestResponse.ok || (postgrestResponse.status === 404 && postgrestCode === "PGRST205");

    if (!authResponse.ok || !databaseReachable) {
      return NextResponse.json(
        {
          connected: false,
          supabaseUrl: rawUrl,
          projectRef: extractProjectRef(rawUrl),
          auth: {
            reachable: authResponse.ok,
            status: authResponse.status,
          },
          database: {
            reachable: databaseReachable,
            status: postgrestResponse.status,
            code: postgrestCode,
          },
          error: !authResponse.ok
            ? `Supabase Auth health check returned HTTP ${authResponse.status}.`
            : `Supabase PostgREST health probe returned HTTP ${postgrestResponse.status}.`,
        },
        { status: 502 },
      );
    }

    // Check server-side storage secret status & bucket availability (boolean metadata only)
    const hasServerSecret = Boolean(
      (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim(),
    );

    let storageStatus: {
      secretConfigured: boolean;
      bucket: string;
      bucketExists: boolean | null;
      bucketPublic: boolean | null;
      error?: string;
    } = {
      secretConfigured: hasServerSecret,
      bucket: bucketName,
      bucketExists: null,
      bucketPublic: null,
    };

    if (hasServerSecret) {
      try {
        const storageConfig = getSupabaseStorageConfig();
        const adminClient = createSupabaseStorageAdminClient(storageConfig, {
          timeoutMs: 5000,
        });
        const { data: bucketData, error: bucketError } = await adminClient.storage.getBucket(
          storageConfig.bucket,
        );
        if (bucketError) {
          const notFound =
            /not found/i.test(bucketError.message) ||
            (bucketError as { statusCode?: string | number }).statusCode === 404 ||
            (bucketError as { statusCode?: string | number }).statusCode === "404";
          storageStatus = {
            secretConfigured: true,
            bucket: storageConfig.bucket,
            bucketExists: notFound ? false : null,
            bucketPublic: null,
            ...(notFound ? {} : { error: bucketError.message }),
          };
        } else {
          storageStatus = {
            secretConfigured: true,
            bucket: storageConfig.bucket,
            bucketExists: true,
            bucketPublic: Boolean(bucketData?.public),
          };
        }
      } catch (storageErr: any) {
        storageStatus = {
          secretConfigured: true,
          bucket: bucketName,
          bucketExists: null,
          bucketPublic: null,
          error: storageErr?.message || "Failed to query Supabase Storage bucket metadata.",
        };
      }
    }

    return NextResponse.json({
      connected: true,
      supabaseUrl: rawUrl,
      projectRef: extractProjectRef(rawUrl),
      auth: {
        reachable: true,
        status: authResponse.status,
      },
      database: {
        reachable: true,
        status: postgrestResponse.status,
        code: postgrestCode,
      },
      storage: storageStatus,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        connected: false,
        supabaseUrl: rawUrl,
        projectRef: extractProjectRef(rawUrl),
        error: err?.message || "Supabase connectivity check failed.",
      },
      { status: 500 },
    );
  }
}
