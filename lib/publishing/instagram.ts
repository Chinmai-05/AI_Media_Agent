import { isPrivateOrLocalHostname, resolvePublicMediaUrl } from "./media";

const REQUEST_TIMEOUT_MS = 20_000;
const DEFAULT_POLL_INTERVAL_MS = 1_500;
const DEFAULT_MAX_STATUS_CHECKS = 10;

export type InstagramAuthProvider = "INSTAGRAM_LOGIN" | "FACEBOOK_LOGIN";

type InstagramApiError = {
  message?: string;
  type?: string;
  code?: number;
  error_subcode?: number;
  fbtrace_id?: string;
};
type InstagramApiResponse = {
  id?: string;
  status_code?: string;
  status?: string;
  error?: InstagramApiError;
};

export type InstagramPublishOptions = {
  accessToken: string;
  instagramUserId: string;
  caption: string;
  mediaUrl: string;
  authProvider?: InstagramAuthProvider;
  pollIntervalMs?: number;
  maxStatusChecks?: number;
};

function getInstagramApiBase(authProvider?: InstagramAuthProvider): string {
  const version = process.env.META_GRAPH_API_VERSION?.trim() || "v26.0";
  if (authProvider === "INSTAGRAM_LOGIN") {
    const customHost = process.env.INSTAGRAM_GRAPH_API_HOST?.trim().replace(/\/$/, "");
    const host = customHost || "https://graph.instagram.com";
    return `${host}/${version}`;
  }
  return `https://graph.facebook.com/${version}`;
}

export function validateInstagramImageUrl(rawUrl: string): string | null {
  const resolved = resolvePublicMediaUrl(rawUrl);
  let url: URL;
  try {
    url = new URL(resolved);
  } catch {
    return "Instagram publishing requires an absolute, publicly accessible HTTPS image URL.";
  }
  if (url.protocol !== "https:" || isPrivateOrLocalHostname(url.hostname)) {
    return "Instagram media must be hosted at a public HTTPS URL that Meta can fetch; local and private-network URLs are not supported.";
  }
  if (!/\.(jpe?g|png)$/i.test(url.pathname)) {
    return "Instagram image publishing currently supports JPEG and PNG files only.";
  }
  return null;
}

export function validateInstagramVideoUrl(rawUrl: string): string | null {
  const resolved = resolvePublicMediaUrl(rawUrl);
  let url: URL;
  try {
    url = new URL(resolved);
  } catch {
    return "Instagram video publishing requires an absolute, publicly accessible HTTPS video URL.";
  }
  if (url.protocol !== "https:" || isPrivateOrLocalHostname(url.hostname)) {
    return "Instagram media must be hosted at a public HTTPS URL that Meta can fetch; local and private-network URLs are not supported.";
  }
  if (!/\.(mp4|mov)$/i.test(url.pathname)) {
    return "Instagram Reels/video publishing currently supports MP4 and MOV files only.";
  }
  return null;
}

export async function publishInstagramImage(
  options: InstagramPublishOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; containerId: string }> {
  const {
    accessToken,
    instagramUserId,
    caption,
    mediaUrl,
    authProvider,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    maxStatusChecks = DEFAULT_MAX_STATUS_CHECKS,
  } = options;

  if (!accessToken || !instagramUserId) {
    throw new Error(
      "Instagram live publishing requires INSTAGRAM_ACCESS_TOKEN and INSTAGRAM_USER_ID, or a connected account token and Instagram account ID.",
    );
  }
  if (!/^\d+$/.test(instagramUserId)) {
    throw new Error("The configured Instagram account ID must be the numeric Instagram professional account ID.");
  }
  if (!caption.trim()) throw new Error("Instagram captions cannot be empty.");
  if (caption.length > 2200) throw new Error("Instagram captions cannot exceed 2,200 characters.");

  const resolvedMediaUrl = resolvePublicMediaUrl(mediaUrl);
  const mediaError = validateInstagramImageUrl(resolvedMediaUrl);
  if (mediaError) throw new Error(mediaError);

  const apiBase = getInstagramApiBase(authProvider);

  // Step 1: Create media container
  const container = await createContainerWithRetry({
    apiBase,
    path: `${instagramUserId}/media`,
    fields: { image_url: resolvedMediaUrl, caption },
    accessToken,
    authProvider,
    fetchImpl,
  });
  if (!container.id) {
    throw new Error("Meta created no Instagram media container. Check the account permissions and public image URL, then retry.");
  }

  // Step 2: Check container processing status before publishing
  await waitForContainerFinished({
    apiBase,
    containerId: container.id,
    accessToken,
    authProvider,
    pollIntervalMs,
    maxStatusChecks,
    fetchImpl,
  });

  // Step 3: Publish the container
  // Publishing is intentionally not retried: a timeout after Meta accepts this call
  // has an unknown outcome, and repeating it could publish a duplicate.
  let publication: InstagramApiResponse;
  try {
    publication = await graphRequest(
      apiBase,
      `${instagramUserId}/media_publish`,
      {
        method: "POST",
        fields: { creation_id: container.id },
        accessToken,
        authProvider,
      },
      fetchImpl,
    );
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    if (status === undefined || status >= 500) {
      const uncertain = new Error(
        "Meta may have accepted this Instagram post, but the response was lost. Check Instagram before retrying.",
      ) as Error & { outcomeUnknown?: boolean; containerId?: string };
      uncertain.outcomeUnknown = true;
      uncertain.containerId = container.id;
      throw uncertain;
    }
    throw error;
  }

  if (!publication.id) {
    const uncertain = new Error(
      "Meta accepted the media container but returned no Instagram publication ID. Check the account's publishing status before retrying.",
    ) as Error & { outcomeUnknown?: boolean; containerId?: string };
    uncertain.outcomeUnknown = true;
    uncertain.containerId = container.id;
    throw uncertain;
  }

  return { id: publication.id, containerId: container.id };
}

export async function publishInstagramVideo(
  options: InstagramPublishOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; containerId: string }> {
  const {
    accessToken,
    instagramUserId,
    caption,
    mediaUrl,
    authProvider,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    maxStatusChecks = 20,
  } = options;

  if (!accessToken || !instagramUserId) {
    throw new Error(
      "Instagram live publishing requires INSTAGRAM_ACCESS_TOKEN and INSTAGRAM_USER_ID, or a connected account token and Instagram account ID.",
    );
  }
  if (!/^\d+$/.test(instagramUserId)) {
    throw new Error("The configured Instagram account ID must be the numeric Instagram professional account ID.");
  }
  if (!caption.trim()) throw new Error("Instagram captions cannot be empty.");
  if (caption.length > 2200) throw new Error("Instagram captions cannot exceed 2,200 characters.");

  const resolvedMediaUrl = resolvePublicMediaUrl(mediaUrl);
  const mediaError = validateInstagramVideoUrl(resolvedMediaUrl);
  if (mediaError) throw new Error(mediaError);

  const apiBase = getInstagramApiBase(authProvider);

  const container = await createContainerWithRetry({
    apiBase,
    path: `${instagramUserId}/media`,
    fields: {
      media_type: "REELS",
      video_url: resolvedMediaUrl,
      caption,
    },
    accessToken,
    authProvider,
    fetchImpl,
  });
  if (!container.id) {
    throw new Error("Meta created no Instagram video container. Check the account permissions and public video URL, then retry.");
  }

  await waitForContainerFinished({
    apiBase,
    containerId: container.id,
    accessToken,
    authProvider,
    pollIntervalMs,
    maxStatusChecks,
    fetchImpl,
  });

  let publication: InstagramApiResponse;
  try {
    publication = await graphRequest(
      apiBase,
      `${instagramUserId}/media_publish`,
      {
        method: "POST",
        fields: { creation_id: container.id },
        accessToken,
        authProvider,
      },
      fetchImpl,
    );
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    if (status === undefined || status >= 500) {
      const uncertain = new Error(
        "Meta may have accepted this Instagram video post, but the response was lost. Check Instagram before retrying.",
      ) as Error & { outcomeUnknown?: boolean; containerId?: string };
      uncertain.outcomeUnknown = true;
      uncertain.containerId = container.id;
      throw uncertain;
    }
    throw error;
  }

  if (!publication.id) {
    const uncertain = new Error(
      "Meta accepted the video container but returned no Instagram publication ID. Check the account's publishing status before retrying.",
    ) as Error & { outcomeUnknown?: boolean; containerId?: string };
    uncertain.outcomeUnknown = true;
    uncertain.containerId = container.id;
    throw uncertain;
  }

  return { id: publication.id, containerId: container.id };
}

async function waitForContainerFinished(opts: {
  apiBase: string;
  containerId: string;
  accessToken: string;
  authProvider?: InstagramAuthProvider;
  pollIntervalMs: number;
  maxStatusChecks: number;
  fetchImpl: typeof fetch;
}): Promise<void> {
  const maxChecks = Math.max(1, opts.maxStatusChecks);

  for (let check = 0; check < maxChecks; check++) {
    const statusData = await graphRequest(
      opts.apiBase,
      `${opts.containerId}?fields=status_code,status`,
      {
        method: "GET",
        accessToken: opts.accessToken,
        authProvider: opts.authProvider,
      },
      opts.fetchImpl,
    );

    const statusCode = (statusData.status_code || "").toUpperCase();
    if (statusCode === "FINISHED" || statusCode === "PUBLISHED" || !statusCode) {
      return;
    }
    if (statusCode === "ERROR" || statusCode === "EXPIRED") {
      const detail = statusData.status ? `: ${statusData.status}` : "";
      const err = new Error(
        `Instagram media container failed processing (${statusCode}${detail}). Check image format and public accessibility, then retry.`,
      ) as Error & { retryable?: boolean };
      err.retryable = false;
      throw err;
    }

    // IN_PROGRESS: wait before polling again
    if (check + 1 < maxChecks && opts.pollIntervalMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, opts.pollIntervalMs));
    }
  }

  const pendingErr = new Error(
    "Instagram media container is still processing (IN_PROGRESS). Retry shortly.",
  ) as Error & { retryable?: boolean };
  pendingErr.retryable = true;
  throw pendingErr;
}

async function createContainerWithRetry(options: {
  apiBase: string;
  path: string;
  fields: Record<string, string>;
  accessToken: string;
  authProvider?: InstagramAuthProvider;
  fetchImpl: typeof fetch;
}): Promise<InstagramApiResponse> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await graphRequest(
        options.apiBase,
        options.path,
        {
          method: "POST",
          fields: options.fields,
          accessToken: options.accessToken,
          authProvider: options.authProvider,
        },
        options.fetchImpl,
      );
    } catch (error) {
      const status = (error as Error & { status?: number }).status;
      const retryable =
        status === 429 ||
        (status !== undefined && status >= 500) ||
        (error as Error).name === "TypeError" ||
        (error as Error & { retryable?: boolean }).retryable === true;
      if (!retryable) throw error;
      if (attempt >= 2) {
        (error as Error & { retryable?: boolean }).retryable = false;
        throw error;
      }
      const retryAfterMs = (error as Error & { retryAfterMs?: number }).retryAfterMs;
      const backoffMs = Math.min(5000, 300 * 2 ** attempt + Math.floor(Math.random() * 250));
      await new Promise((resolve) => setTimeout(resolve, Math.min(60_000, retryAfterMs ?? backoffMs)));
    }
  }
}

async function graphRequest(
  apiBase: string,
  path: string,
  options: {
    method: "GET" | "POST";
    fields?: Record<string, string>;
    accessToken: string;
    authProvider?: InstagramAuthProvider;
  },
  fetchImpl: typeof fetch,
): Promise<InstagramApiResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const init: RequestInit = {
    method: options.method,
    headers: {
      Authorization: `Bearer ${options.accessToken}`,
      ...(options.method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    signal: controller.signal,
  };
  if (options.method === "POST" && options.fields) {
    init.body = new URLSearchParams(options.fields);
  }

  try {
    const response = await fetchImpl(`${apiBase}/${path}`, init);
    const data = (await response.json().catch(() => ({}))) as InstagramApiResponse;

    if (!response.ok || data.error) {
      const apiError = data.error;
      if (response.status === 401 || apiError?.code === 190) {
        const error = new Error(
          options.authProvider === "INSTAGRAM_LOGIN"
            ? "Meta rejected the Instagram Login access token. Refresh or reconnect the account and confirm instagram_business_content_publish permission."
            : "Meta rejected the Instagram access token. Refresh or reconnect the token and confirm instagram_content_publish permission.",
        ) as Error & { status?: number; retryable?: boolean; isTokenExpired?: boolean };
        error.status = response.status || 401;
        error.retryable = false;
        error.isTokenExpired = true;
        throw error;
      }

      if (apiError?.code === 10 || apiError?.code === 200 || response.status === 403) {
        const error = new Error(
          options.authProvider === "INSTAGRAM_LOGIN"
            ? "Meta denied Instagram publishing. Confirm the account is a Professional (Business or Creator) account and has granted instagram_business_basic and instagram_business_content_publish permissions."
            : "Meta denied Instagram publishing. Confirm the professional account is linked to a Facebook Page and the token has instagram_basic, instagram_content_publish, pages_show_list, and pages_read_engagement permissions.",
        ) as Error & { status?: number; retryable?: boolean };
        error.status = response.status || 403;
        error.retryable = false;
        throw error;
      }

      let message = apiError?.message || `Meta Instagram API returned HTTP ${response.status}.`;
      if (response.status === 429 || apiError?.code === 4 || apiError?.code === 17) {
        message =
          "Meta rate limited Instagram publishing. Wait before retrying; Social.ai does not automatically resubmit the publish request.";
      } else if (response.status >= 500) {
        message = `Meta Instagram API is temporarily unavailable (HTTP ${response.status}). Check the post status before retrying.`;
      }

      const error = new Error(message) as Error & {
        status?: number;
        retryAfterMs?: number;
        retryable?: boolean;
      };
      error.status =
        response.status === 200 && (apiError?.code === 4 || apiError?.code === 17)
          ? 429
          : response.status;
      error.retryable = error.status === 429 || error.status >= 500;
      const retryAfter = response.headers.get("retry-after");
      if (retryAfter) {
        const seconds = Number(retryAfter);
        const dateDelay = Date.parse(retryAfter) - Date.now();
        error.retryAfterMs = Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : Math.max(0, dateDelay);
      }
      throw error;
    }

    return data;
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      const timeoutError = new Error(
        "Meta Instagram API request timed out. Check the publishing status before retrying to avoid a duplicate post.",
      ) as Error & { retryable?: boolean };
      timeoutError.retryable = true;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export type InstagramReconciliationResult =
  | { outcome: "PUBLISHED"; externalId: string; permalink?: string }
  | { outcome: "FAILED"; reason: string }
  | { outcome: "UNKNOWN"; reason: string };

/**
 * Reconciles an uncertain Instagram publication outcome by inspecting container status
 * and recent published media on the Instagram account.
 */
export async function reconcileInstagramPublication(
  options: {
    accessToken: string;
    instagramUserId: string;
    expectedCaption: string;
    containerId?: string;
    sinceTimestampMs?: number;
    authProvider?: InstagramAuthProvider;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<InstagramReconciliationResult> {
  const apiBase = getInstagramApiBase(options.authProvider);
  const normalizeText = (v: string) => v.replace(/\s+/g, " ").trim();
  const expectedNorm = normalizeText(options.expectedCaption);

  try {
    if (options.containerId) {
      const containerStatus = await graphRequest(
        apiBase,
        `${options.containerId}?fields=status_code,status`,
        {
          method: "GET",
          accessToken: options.accessToken,
          authProvider: options.authProvider,
        },
        fetchImpl,
      ).catch(() => null);

      const code = (containerStatus?.status_code || "").toUpperCase();
      if (code === "ERROR" || code === "EXPIRED") {
        return {
          outcome: "FAILED",
          reason: `Container ${options.containerId} did not publish (${code}${containerStatus?.status ? `: ${containerStatus.status}` : ""}). Safe to retry.`,
        };
      }
    }

    const mediaRes = await fetchImpl(
      `${apiBase}/${options.instagramUserId}/media?fields=id,caption,timestamp,permalink&limit=10`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${options.accessToken}` },
      },
    );
    const mediaJson = (await mediaRes.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; caption?: string; timestamp?: string; permalink?: string }>;
      error?: InstagramApiError;
    };

    if (!mediaRes.ok || mediaJson.error) {
      return {
        outcome: "UNKNOWN",
        reason: mediaJson.error?.message || `Could not inspect recent Instagram media (HTTP ${mediaRes.status}).`,
      };
    }

    const since = options.sinceTimestampMs ? options.sinceTimestampMs - 5 * 60_000 : 0;
    for (const item of mediaJson.data || []) {
      if (!item?.id) continue;
      const itemTime = item.timestamp ? Date.parse(item.timestamp) : 0;
      const captionMatch = item.caption ? normalizeText(item.caption) === expectedNorm : false;
      if (captionMatch && (!since || !itemTime || itemTime >= since)) {
        return {
          outcome: "PUBLISHED",
          externalId: String(item.id),
          permalink: item.permalink,
        };
      }
    }

    if (options.containerId) {
      const containerStatus = await graphRequest(
        apiBase,
        `${options.containerId}?fields=status_code`,
        {
          method: "GET",
          accessToken: options.accessToken,
          authProvider: options.authProvider,
        },
        fetchImpl,
      ).catch(() => null);
      if ((containerStatus?.status_code || "").toUpperCase() === "FINISHED") {
        return {
          outcome: "FAILED",
          reason: "Container finished processing and was not found in recent posts. Safe to retry.",
        };
      }
    }

    return {
      outcome: "UNKNOWN",
      reason: "Could not confirm whether the post appeared on Instagram. Verify directly on Instagram before retrying.",
    };
  } catch (err: any) {
    return {
      outcome: "UNKNOWN",
      reason: err?.message || "Reconciliation check failed.",
    };
  }
}
