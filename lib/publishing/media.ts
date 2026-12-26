const MEDIA_PROBE_TIMEOUT_MS = 10_000;

export function isPrivateOrLocalHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host === "[::1]" ||
    host.includes(":") ||
    host === "0.0.0.0" ||
    host === "169.254.169.254" ||
    host.startsWith("169.254.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("172.16.") ||
    /^172\.(1[7-9]|2\d|3[01])\./.test(host) ||
    host.startsWith("100.64.")
  );
}

/**
 * Resolves a stored media URL (such as `/uploads/...`) into an absolute URL
 * using NEXT_PUBLIC_APP_URL when configured.
 */
export function resolvePublicMediaUrl(rawUrl: string, appBaseUrl?: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/")) {
    const base = (appBaseUrl || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000")
      .trim()
      .replace(/\/$/, "");
    return `${base}${trimmed}`;
  }
  return trimmed;
}

export function isVideoMediaUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl, "https://placeholder.local");
    return /\.(mp4|mov|m4v|avi|mkv|webm)$/i.test(url.pathname);
  } catch {
    return /\.(mp4|mov|m4v|avi|mkv|webm)(\?|$)/i.test(rawUrl);
  }
}

export function validatePublicHttpsUrl(rawUrl: string, platformLabel: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return `${platformLabel} publishing requires an absolute, publicly accessible HTTPS media URL.`;
  }
  if (url.protocol !== "https:" || isPrivateOrLocalHostname(url.hostname)) {
    return `${platformLabel} media must be hosted at a public HTTPS URL that Meta can fetch; local and private-network URLs are not supported.`;
  }
  return null;
}

export interface MediaAccessibilityResult {
  accessible: boolean;
  resolvedUrl: string;
  contentType?: string;
  contentLength?: number;
  willConvertToJpeg?: boolean;
  error?: string;
}

const CONVERTIBLE_IMAGE_MIME_TYPES = new Set([
  "image/webp",
  "image/gif",
  "image/avif",
  "image/tiff",
  "image/bmp",
  "image/heif",
  "image/heic",
]);

/**
 * Verifies that a remote media URL is publicly accessible over HTTPS and serves
 * an expected image/video MIME type before calling Meta's publishing endpoints.
 */
export async function validateRemoteMediaAccessibility(
  rawUrl: string,
  options: {
    platform: "INSTAGRAM" | "FACEBOOK" | "LINKEDIN";
    expectedKind: "image" | "video";
    maxBytes?: number;
    allowConvertibleImageMime?: boolean;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<MediaAccessibilityResult> {
  const resolvedUrl = resolvePublicMediaUrl(rawUrl);
  const label =
    options.platform === "INSTAGRAM"
      ? "Instagram"
      : options.platform === "LINKEDIN"
      ? "LinkedIn"
      : "Facebook";
  const urlError = validatePublicHttpsUrl(resolvedUrl, label);
  if (urlError) {
    return { accessible: false, resolvedUrl, error: urlError };
  }

  const maxBytes =
    options.maxBytes ??
    (options.expectedKind === "video" ? 100 * 1024 * 1024 : options.platform === "INSTAGRAM" ? 8 * 1024 * 1024 : 10 * 1024 * 1024);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MEDIA_PROBE_TIMEOUT_MS);

  try {
    let response = await fetchImpl(resolvedUrl, {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal,
    });

    if (response.status === 405 || response.status === 501) {
      response = await fetchImpl(resolvedUrl, {
        method: "GET",
        headers: { Range: "bytes=0-0" },
        redirect: "follow",
        signal: controller.signal,
      });
    }

    if (!response.ok) {
      return {
        accessible: false,
        resolvedUrl,
        error: `${label} media URL returned HTTP ${response.status} and cannot be fetched by Meta servers.`,
      };
    }

    const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const contentLengthHeader = response.headers.get("content-length");
    const contentLength = contentLengthHeader ? Number(contentLengthHeader) : undefined;

    let willConvertToJpeg = false;

    if (contentType) {
      if (options.platform === "INSTAGRAM" && options.expectedKind === "image") {
        if (["image/jpeg", "image/jpg", "image/png"].includes(contentType)) {
          // Compatible natively
        } else if (
          options.allowConvertibleImageMime &&
          (CONVERTIBLE_IMAGE_MIME_TYPES.has(contentType) || contentType === "application/octet-stream")
        ) {
          willConvertToJpeg = true;
        } else {
          return {
            accessible: false,
            resolvedUrl,
            contentType,
            error: `Instagram image publishing requires JPEG or PNG media (received '${contentType}').`,
          };
        }
      } else if (options.platform === "INSTAGRAM" && options.expectedKind === "video") {
        if (!["video/mp4", "video/quicktime"].includes(contentType)) {
          return {
            accessible: false,
            resolvedUrl,
            contentType,
            error: `Instagram Reels/video publishing requires MP4 or MOV media (received '${contentType}').`,
          };
        }
      } else if (options.expectedKind === "image") {
        if (!contentType.startsWith("image/")) {
          return {
            accessible: false,
            resolvedUrl,
            contentType,
            error: `${label} expected an image file but the URL served '${contentType}'.`,
          };
        }
      } else if (options.expectedKind === "video") {
        if (!contentType.startsWith("video/") && contentType !== "application/octet-stream") {
          return {
            accessible: false,
            resolvedUrl,
            contentType,
            error: `${label} expected a video file but the URL served '${contentType}'.`,
          };
        }
      }
    }

    if (contentLength !== undefined && Number.isFinite(contentLength) && contentLength > maxBytes) {
      return {
        accessible: false,
        resolvedUrl,
        contentType,
        contentLength,
        error: `${label} media size (${(contentLength / (1024 * 1024)).toFixed(1)} MB) exceeds the ${(maxBytes / (1024 * 1024)).toFixed(0)} MB limit.`,
      };
    }

    return {
      accessible: true,
      resolvedUrl,
      contentType: contentType || undefined,
      contentLength: contentLength !== undefined && Number.isFinite(contentLength) ? contentLength : undefined,
      ...(willConvertToJpeg ? { willConvertToJpeg: true } : {}),
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return {
        accessible: false,
        resolvedUrl,
        error: `Timed out while checking ${label} media URL accessibility. Ensure the URL responds quickly without auth walls.`,
      };
    }
    return {
      accessible: false,
      resolvedUrl,
      error: `Could not reach ${label} media URL: ${err?.message || "network error"}.`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

