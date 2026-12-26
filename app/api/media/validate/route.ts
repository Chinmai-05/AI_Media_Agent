import { NextResponse } from "next/server";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { isVideoMediaUrl, validateRemoteMediaAccessibility } from "@/lib/publishing/media";

/**
 * POST /api/media/validate
 * Preflight media URL accessibility and format check for Instagram / Facebook live publishing.
 */
export async function POST(request: Request) {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { url, platform = "INSTAGRAM" } = await request.json();
    if (typeof url !== "string" || !url.trim()) {
      return NextResponse.json({ accessible: false, error: "Media URL is required." }, { status: 400 });
    }

    const normPlat = String(platform).toUpperCase();
    if (normPlat !== "INSTAGRAM" && normPlat !== "FACEBOOK") {
      return NextResponse.json({ accessible: true, resolvedUrl: url });
    }

    const expectedKind = isVideoMediaUrl(url) ? "video" : "image";
    const result = await validateRemoteMediaAccessibility(url, {
      platform: normPlat as "INSTAGRAM" | "FACEBOOK",
      expectedKind,
      allowConvertibleImageMime: normPlat === "INSTAGRAM" && expectedKind === "image",
    });

    return NextResponse.json(result, { status: result.accessible ? 200 : 400 });
  } catch (err: any) {
    return NextResponse.json(
      { accessible: false, error: err?.message || "Media validation failed" },
      { status: 500 },
    );
  }
}

