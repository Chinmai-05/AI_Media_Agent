/**
 * Facebook Pages Publishing Adapter
 *
 * Uses the official Meta Graph API to publish to a managed Facebook Page.
 * Supports text-only posts, single-image posts, and video posts.
 *
 * Official docs:
 * - https://developers.facebook.com/docs/pages-api/posts
 * - https://developers.facebook.com/docs/graph-api/reference/page/photos
 * - https://developers.facebook.com/docs/video-api/guides/publishing
 *
 * IMPORTANT:
 * - pageAccessToken must be the Page-level access token (not a user token).
 * - pageId must be the numeric Facebook Page ID (not a username or URL).
 * - Never hard-code credentials. Always read from the connected account record.
 */

import { isPrivateOrLocalHostname, resolvePublicMediaUrl } from "./media";

const REQUEST_TIMEOUT_MS = 20_000;

function getGraphVersion(): string {
  return process.env.META_GRAPH_API_VERSION?.trim() || "v21.0";
}

function getGraphApiBase(): string {
  return `https://graph.facebook.com/${getGraphVersion()}`;
}

function getGraphVideoApiBase(): string {
  return `https://graph-video.facebook.com/${getGraphVersion()}`;
}

export type FacebookPublishOptions = {
  /** Page-level access token from SocialAccountCredential.accessToken (decrypted). */
  pageAccessToken: string;
  /** Numeric Facebook Page ID from SocialAccount.externalId. */
  pageId: string;
  /** Post caption / message text (max 63,206 chars). */
  message: string;
  /**
   * Optional publicly accessible HTTPS URL of an image to attach.
   * When present, the post is published via /photos instead of /feed.
   */
  imageUrl?: string;
  /**
   * Optional publicly accessible HTTPS URL of a video to attach.
   * When present, the post is published via graph-video.facebook.com/{page-id}/videos.
   */
  videoUrl?: string;
  /** Optional title for video posts. */
  videoTitle?: string;
};

export type FacebookPublishResult = {
  /** Numeric Facebook post ID (e.g. "123456789_987654321"). */
  postId: string;
  /** The underlying photo ID when an image was attached. */
  photoId?: string;
  /** The underlying video ID when a video was attached. */
  videoId?: string;
};

type FacebookApiError = {
  message?: string;
  type?: string;
  code?: number;
  error_subcode?: number;
  fbtrace_id?: string;
};
type FacebookApiResponse = { id?: string; post_id?: string; error?: FacebookApiError };

/**
 * Publishes a text, image, or video post to a Facebook Page.
 * Throws a descriptive error on any failure; never returns a fake success.
 */
export async function publishToFacebookPage(
  options: FacebookPublishOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<FacebookPublishResult> {
  const { pageAccessToken, pageId, message, imageUrl, videoUrl, videoTitle } = options;

  if (!pageAccessToken) {
    throw new Error(
      "Facebook publishing requires a Page access token. Reconnect the Facebook Page to obtain a fresh token.",
    );
  }
  if (!pageId || !/^\d+$/.test(pageId)) {
    throw new Error(
      "Facebook publishing requires the numeric Page ID stored in the connected account record. Page usernames and URLs are not accepted.",
    );
  }
  if (!message.trim()) {
    throw new Error("Facebook post message cannot be empty.");
  }
  if (message.length > 63_206) {
    throw new Error(
      `Facebook post message exceeds the maximum length of 63,206 characters (currently ${message.length}).`,
    );
  }

  if (videoUrl) {
    return publishFacebookVideo({
      pageAccessToken,
      pageId,
      description: message,
      title: videoTitle,
      videoUrl,
      fetchImpl,
    });
  }

  if (imageUrl) {
    return publishFacebookPhoto({ pageAccessToken, pageId, message, imageUrl, fetchImpl });
  }
  return publishFacebookTextPost({ pageAccessToken, pageId, message, fetchImpl });
}

// ---------------------------------------------------------------------------
// Text post: POST /{page-id}/feed
// ---------------------------------------------------------------------------
async function publishFacebookTextPost(opts: {
  pageAccessToken: string;
  pageId: string;
  message: string;
  fetchImpl: typeof fetch;
}): Promise<FacebookPublishResult> {
  const data = await graphPost(
    `${getGraphApiBase()}/${opts.pageId}/feed`,
    { message: opts.message },
    opts.pageAccessToken,
    opts.fetchImpl,
  );

  if (!data.id) {
    const uncertain = new Error(
      "Meta accepted the Facebook post request but returned no post ID. Verify the post on the Page before retrying.",
    ) as Error & { outcomeUnknown?: boolean };
    uncertain.outcomeUnknown = true;
    throw uncertain;
  }

  return { postId: data.id };
}

// ---------------------------------------------------------------------------
// Photo post: POST /{page-id}/photos
// ---------------------------------------------------------------------------
async function publishFacebookPhoto(opts: {
  pageAccessToken: string;
  pageId: string;
  message: string;
  imageUrl: string;
  fetchImpl: typeof fetch;
}): Promise<FacebookPublishResult> {
  const resolvedUrl = resolvePublicMediaUrl(opts.imageUrl);
  const urlError = validateFacebookImageUrl(resolvedUrl);
  if (urlError) throw new Error(urlError);

  const data = await graphPost(
    `${getGraphApiBase()}/${opts.pageId}/photos`,
    { url: resolvedUrl, message: opts.message, published: "true" },
    opts.pageAccessToken,
    opts.fetchImpl,
  );

  const photoId = data.id;
  const postId = data.post_id || data.id;

  if (!postId) {
    const uncertain = new Error(
      "Meta accepted the photo upload but returned no post ID. Verify the post on the Page before retrying.",
    ) as Error & { outcomeUnknown?: boolean };
    uncertain.outcomeUnknown = true;
    throw uncertain;
  }

  return { postId, photoId };
}

// ---------------------------------------------------------------------------
// Video post: POST https://graph-video.facebook.com/{version}/{page-id}/videos
// ---------------------------------------------------------------------------
async function publishFacebookVideo(opts: {
  pageAccessToken: string;
  pageId: string;
  description: string;
  title?: string;
  videoUrl: string;
  fetchImpl: typeof fetch;
}): Promise<FacebookPublishResult> {
  const resolvedUrl = resolvePublicMediaUrl(opts.videoUrl);
  const urlError = validateFacebookVideoUrl(resolvedUrl);
  if (urlError) throw new Error(urlError);

  const fields: Record<string, string> = {
    file_url: resolvedUrl,
    description: opts.description,
  };
  if (opts.title?.trim()) {
    fields.title = opts.title.trim();
  }

  const data = await graphPost(
    `${getGraphVideoApiBase()}/${opts.pageId}/videos`,
    fields,
    opts.pageAccessToken,
    opts.fetchImpl,
  );

  const videoId = data.id;
  const postId = data.post_id || data.id;

  if (!postId) {
    const uncertain = new Error(
      "Meta accepted the video upload but returned no video/post ID. Verify the post on the Page before retrying.",
    ) as Error & { outcomeUnknown?: boolean };
    uncertain.outcomeUnknown = true;
    throw uncertain;
  }

  return { postId, videoId };
}

// ---------------------------------------------------------------------------
// Media URL validation
// ---------------------------------------------------------------------------
export function validateFacebookImageUrl(rawUrl: string): string | null {
  const resolved = resolvePublicMediaUrl(rawUrl);
  let url: URL;
  try {
    url = new URL(resolved);
  } catch {
    return "Facebook image publishing requires an absolute, publicly accessible HTTPS image URL.";
  }
  if (url.protocol !== "https:" || isPrivateOrLocalHostname(url.hostname)) {
    return "Facebook image must be hosted at a public HTTPS URL that Meta can fetch; local and private-network URLs are not supported.";
  }
  if (!/\.(jpe?g|png|gif|bmp|tiff?)$/i.test(url.pathname)) {
    return "Facebook image publishing supports JPEG, PNG, GIF, BMP, and TIFF files.";
  }
  return null;
}

export function validateFacebookVideoUrl(rawUrl: string): string | null {
  const resolved = resolvePublicMediaUrl(rawUrl);
  let url: URL;
  try {
    url = new URL(resolved);
  } catch {
    return "Facebook video publishing requires an absolute, publicly accessible HTTPS video URL.";
  }
  if (url.protocol !== "https:" || isPrivateOrLocalHostname(url.hostname)) {
    return "Facebook video must be hosted at a public HTTPS URL that Meta can fetch; local and private-network URLs are not supported.";
  }
  if (!/\.(mp4|mov|m4v|avi|mkv)$/i.test(url.pathname)) {
    return "Facebook video publishing supports MP4, MOV, M4V, AVI, and MKV files.";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Graph API POST helper (uses Authorization: Bearer header; no token in URL)
// ---------------------------------------------------------------------------
async function graphPost(
  endpointUrl: string,
  fields: Record<string, string>,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<FacebookApiResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const body = new URLSearchParams(fields);

  try {
    const response = await fetchImpl(endpointUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as FacebookApiResponse;

    if (!response.ok || data.error) {
      const apiError = data.error;

      // Expired or invalid token
      if (response.status === 401 || apiError?.code === 190) {
        const error = new Error(
          "The Facebook Page access token has expired or is invalid. Reconnect the Facebook Page to obtain a fresh token.",
        ) as Error & { status?: number; retryable?: boolean; isTokenExpired?: boolean };
        error.status = response.status || 401;
        error.retryable = false;
        error.isTokenExpired = true;
        throw error;
      }

      // Permission errors
      if (apiError?.code === 10 || apiError?.code === 200 || response.status === 403) {
        const error = new Error(
          `Meta denied Facebook publishing (code ${apiError?.code ?? response.status}). ` +
            "Ensure the connected Page has granted pages_manage_posts and pages_read_engagement permissions. " +
            "If the token is a short-lived user token, exchange it for a long-lived Page access token.",
        ) as Error & { status?: number; retryable?: boolean };
        error.status = response.status || 403;
        error.retryable = false;
        throw error;
      }

      // Rate limits
      if (response.status === 429 || apiError?.code === 4 || apiError?.code === 17) {
        const error = new Error(
          "Meta rate limited Facebook publishing. Wait before retrying; Social.ai does not automatically resubmit the request.",
        ) as Error & { status?: number; retryable?: boolean; retryAfterMs?: number };
        error.status = 429;
        error.retryable = true;
        const retryAfter = response.headers.get("retry-after");
        if (retryAfter) {
          const seconds = Number(retryAfter);
          error.retryAfterMs = Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : undefined;
        }
        throw error;
      }

      // Server errors
      if (response.status >= 500) {
        const error = new Error(
          `Meta Facebook API is temporarily unavailable (HTTP ${response.status}). Check the post status before retrying.`,
        ) as Error & { status?: number; retryable?: boolean };
        error.status = response.status;
        error.retryable = true;
        throw error;
      }

      // Generic API error
      const message =
        apiError?.message || `Meta Facebook Graph API returned HTTP ${response.status}.`;
      const error = new Error(message) as Error & { status?: number; retryable?: boolean };
      error.status = response.status;
      error.retryable = false;
      throw error;
    }

    return data;
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      const timeoutError = new Error(
        "Meta Facebook API request timed out. Check the Page before retrying to avoid a duplicate post.",
      ) as Error & { retryable?: boolean; outcomeUnknown?: boolean };
      timeoutError.retryable = false;
      timeoutError.outcomeUnknown = true;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

// ---------------------------------------------------------------------------
// Account discovery: GET /me/accounts
// Lists all Facebook Pages the authorized user can manage, plus any linked IG Business account.
// ---------------------------------------------------------------------------
export type LinkedInstagramSummary = {
  id: string;
  username?: string;
  name?: string;
  profile_picture_url?: string;
  followers_count?: number;
};

export type FacebookPage = {
  id: string;
  name: string;
  access_token: string;
  category?: string;
  picture?: { data?: { url?: string } };
  fan_count?: number;
  followers_count?: number;
  instagram_business_account?: LinkedInstagramSummary;
};

export async function discoverFacebookPages(
  userAccessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FacebookPage[]> {
  if (!userAccessToken) {
    throw new Error("A valid user access token is required to discover managed Facebook Pages.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const params = new URLSearchParams({
      fields:
        "id,name,access_token,category,picture,fan_count,followers_count,instagram_business_account{id,username,name,profile_picture_url,followers_count}",
    });
    const response = await fetchImpl(`${getGraphApiBase()}/me/accounts?${params}`, {
      headers: { Authorization: `Bearer ${userAccessToken}` },
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({ data: [] }));

    if (!response.ok || data.error) {
      const error = new Error(
        data.error?.message ||
          `Failed to retrieve Facebook Pages (HTTP ${response.status}). Reconnect the account.`,
      ) as Error & { status?: number; isTokenExpired?: boolean };
      error.status = response.status;
      if (response.status === 401 || data.error?.code === 190) {
        error.isTokenExpired = true;
      }
      throw error;
    }

    return (data.data || []) as FacebookPage[];
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw new Error("Request to list Facebook Pages timed out. Check network and retry.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

// ---------------------------------------------------------------------------
// Token exchange: short-lived -> long-lived user access token
// ---------------------------------------------------------------------------
export async function exchangeForLongLivedToken(opts: {
  shortLivedToken: string;
  appId: string;
  appSecret: string;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; expiresIn: number }> {
  const fi = opts.fetchImpl || fetch;
  const params = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: opts.appId,
    client_secret: opts.appSecret,
    fb_exchange_token: opts.shortLivedToken,
  });
  const response = await fi(`${getGraphApiBase()}/oauth/access_token?${params}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new Error(
      data.error?.message ||
        `Failed to exchange Facebook access token (HTTP ${response.status}).`,
    );
  }
  return { accessToken: data.access_token, expiresIn: data.expires_in ?? 5_183_944 };
}

export type FacebookReconciliationResult =
  | { outcome: "PUBLISHED"; externalId: string; permalink?: string }
  | { outcome: "FAILED"; reason: string }
  | { outcome: "UNKNOWN"; reason: string };

/**
 * Reconciles an uncertain Facebook Page publication by checking recent Page posts.
 */
export async function reconcileFacebookPagePublication(
  options: {
    pageAccessToken: string;
    pageId: string;
    expectedMessage: string;
    sinceTimestampMs?: number;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<FacebookReconciliationResult> {
  const normalizeText = (v: string) => v.replace(/\s+/g, " ").trim();
  const expectedNorm = normalizeText(options.expectedMessage);

  try {
    const res = await fetchImpl(
      `${getGraphApiBase()}/${options.pageId}/posts?fields=id,message,created_time,permalink_url&limit=10`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${options.pageAccessToken}` },
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; message?: string; created_time?: string; permalink_url?: string }>;
      error?: FacebookApiError;
    };

    if (!res.ok || data.error) {
      return {
        outcome: "UNKNOWN",
        reason: data.error?.message || `Could not query recent Facebook Page posts (HTTP ${res.status}).`,
      };
    }

    const since = options.sinceTimestampMs ? options.sinceTimestampMs - 5 * 60_000 : 0;
    for (const item of data.data || []) {
      if (!item?.id) continue;
      const createdMs = item.created_time ? Date.parse(item.created_time) : 0;
      const messageMatch = item.message ? normalizeText(item.message) === expectedNorm : false;
      if (messageMatch && (!since || !createdMs || createdMs >= since)) {
        return {
          outcome: "PUBLISHED",
          externalId: String(item.id),
          permalink: item.permalink_url,
        };
      }
    }

    return {
      outcome: "FAILED",
      reason: "Post was not found in recent Facebook Page posts. Safe to retry.",
    };
  } catch (err: any) {
    return {
      outcome: "UNKNOWN",
      reason: err?.message || "Facebook reconciliation check failed.",
    };
  }
}
