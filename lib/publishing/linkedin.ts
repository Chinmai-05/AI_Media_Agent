/**
 * LinkedIn Publishing Adapter
 *
 * Uses the official LinkedIn REST APIs to publish to personal profiles and organization company pages.
 * Supports text-only posts, single/multi-image posts, and video posts.
 *
 * Official docs:
 * - Posts API: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
 * - Images API: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api
 * - Videos API: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api
 */

import { isVideoMediaUrl, resolvePublicMediaUrl } from "./media";

const REQUEST_TIMEOUT_MS = 25_000;
const LINKEDIN_API_VERSION = "202401";

export interface LinkedInPublishOptions {
  /** Access token from SocialAccountCredential (decrypted). */
  accessToken: string;
  /** Author URN: "urn:li:person:{id}" or "urn:li:organization:{id}". */
  authorUrn: string;
  /** Post commentary / text (max 3,000 characters). */
  caption: string;
  /** Optional title for media posts. */
  title?: string;
  /** Optional array of image or video URLs to attach. */
  mediaUrls?: string[];
  /** Post visibility. Defaults to "PUBLIC". */
  visibility?: "PUBLIC" | "CONNECTIONS";
}

export interface LinkedInPublishResult {
  postId: string; // The post URN, e.g. "urn:li:share:1234567" or "urn:li:ugcPost:1234567"
  authorUrn: string;
  mediaCount: number;
}

export interface LinkedInApiError extends Error {
  isTokenExpired?: boolean;
  retryable?: boolean;
  outcomeUnknown?: boolean;
  status?: number;
  serviceErrorCode?: number;
}

function createLinkedInError(
  message: string,
  opts: {
    status?: number;
    serviceErrorCode?: number;
    isTokenExpired?: boolean;
    retryable?: boolean;
    outcomeUnknown?: boolean;
  } = {},
): LinkedInApiError {
  const err = new Error(message) as LinkedInApiError;
  err.name = "LinkedInApiError";
  err.status = opts.status;
  err.serviceErrorCode = opts.serviceErrorCode;
  err.isTokenExpired = opts.isTokenExpired ?? (opts.status === 401);
  err.retryable = opts.retryable ?? (opts.status === 429 || (opts.status !== undefined && opts.status >= 500));
  err.outcomeUnknown = opts.outcomeUnknown ?? false;
  return err;
}

function parseLinkedInErrorResponse(status: number, data: any): LinkedInApiError {
  const serviceErrorCode = data?.serviceErrorCode || data?.code;
  const rawMessage =
    data?.message ||
    data?.error?.message ||
    data?.error_description ||
    `LinkedIn API returned error (HTTP ${status})`;

  const isTokenExpired = status === 401 || /expired|revoked|invalid token/i.test(rawMessage);
  const retryable = status === 429 || status >= 500;

  return createLinkedInError(rawMessage, {
    status,
    serviceErrorCode,
    isTokenExpired,
    retryable,
  });
}

/**
 * Initializes and uploads a single image to LinkedIn via the /rest/images API.
 * Returns the uploaded image URN (e.g. "urn:li:image:...").
 */
async function uploadLinkedInImage(
  accessToken: string,
  authorUrn: string,
  rawImageUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const imageUrl = resolvePublicMediaUrl(rawImageUrl);

  // 1. Initialize image upload
  const initController = new AbortController();
  const initTimeout = setTimeout(() => initController.abort(), REQUEST_TIMEOUT_MS);
  let uploadUrl: string;
  let imageUrn: string;

  try {
    const initRes = await fetchImpl("https://api.linkedin.com/rest/images?action=initializeUpload", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "LinkedIn-Version": LINKEDIN_API_VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        initializeUploadRequest: {
          owner: authorUrn,
        },
      }),
      signal: initController.signal,
    });

    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok || !initData?.value?.uploadUrl || !initData?.value?.image) {
      throw parseLinkedInErrorResponse(initRes.status, initData);
    }

    uploadUrl = initData.value.uploadUrl;
    imageUrn = initData.value.image;
  } finally {
    clearTimeout(initTimeout);
  }

  // 2. Fetch the image binary
  const binaryController = new AbortController();
  const binaryTimeout = setTimeout(() => binaryController.abort(), REQUEST_TIMEOUT_MS);
  let imageBuffer: ArrayBuffer;
  let contentType = "image/jpeg";

  try {
    const imgFetch = await fetchImpl(imageUrl, { signal: binaryController.signal });
    if (!imgFetch.ok) {
      throw createLinkedInError(
        `Failed to download image media from ${imageUrl} (HTTP ${imgFetch.status})`,
        { retryable: imgFetch.status >= 500 },
      );
    }
    contentType = imgFetch.headers.get("content-type") || "image/jpeg";
    imageBuffer = await imgFetch.arrayBuffer();
  } finally {
    clearTimeout(binaryTimeout);
  }

  // 3. Upload binary to uploadUrl
  const uploadController = new AbortController();
  const uploadTimeout = setTimeout(() => uploadController.abort(), REQUEST_TIMEOUT_MS);

  try {
    const putRes = await fetchImpl(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
      },
      body: imageBuffer,
      signal: uploadController.signal,
    });

    if (!putRes.ok && putRes.status !== 201) {
      const putData = await putRes.json().catch(() => ({}));
      throw parseLinkedInErrorResponse(putRes.status, putData);
    }
  } finally {
    clearTimeout(uploadTimeout);
  }

  return imageUrn;
}

/**
 * Initializes, uploads, finalizes, and polls a video on LinkedIn via the /rest/videos API.
 * Returns the ready video URN (e.g. "urn:li:video:...").
 */
async function uploadLinkedInVideo(
  accessToken: string,
  authorUrn: string,
  rawVideoUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const videoUrl = resolvePublicMediaUrl(rawVideoUrl);

  // 1. Fetch video binary
  const binaryController = new AbortController();
  const binaryTimeout = setTimeout(() => binaryController.abort(), 60_000);
  let videoBuffer: ArrayBuffer;
  let contentType = "video/mp4";

  try {
    const vidFetch = await fetchImpl(videoUrl, { signal: binaryController.signal });
    if (!vidFetch.ok) {
      throw createLinkedInError(
        `Failed to download video media from ${videoUrl} (HTTP ${vidFetch.status})`,
        { retryable: vidFetch.status >= 500 },
      );
    }
    contentType = vidFetch.headers.get("content-type") || "video/mp4";
    videoBuffer = await vidFetch.arrayBuffer();
  } finally {
    clearTimeout(binaryTimeout);
  }

  const fileSizeBytes = videoBuffer.byteLength;

  // 2. Initialize video upload
  const initController = new AbortController();
  const initTimeout = setTimeout(() => initController.abort(), REQUEST_TIMEOUT_MS);
  let uploadUrl: string;
  let videoUrn: string;
  let uploadToken: string;

  try {
    const initRes = await fetchImpl("https://api.linkedin.com/rest/videos?action=initializeUpload", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "LinkedIn-Version": LINKEDIN_API_VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        initializeUploadRequest: {
          owner: authorUrn,
          fileSizeBytes,
          uploadCaptions: false,
          uploadThumbnail: false,
        },
      }),
      signal: initController.signal,
    });

    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok || !initData?.value?.uploadInstructions?.[0]?.uploadUrl || !initData?.value?.video) {
      throw parseLinkedInErrorResponse(initRes.status, initData);
    }

    uploadUrl = initData.value.uploadInstructions[0].uploadUrl;
    videoUrn = initData.value.video;
    uploadToken = initData.value.uploadToken || "";
  } finally {
    clearTimeout(initTimeout);
  }

  // 3. Upload video part
  const uploadController = new AbortController();
  const uploadTimeout = setTimeout(() => uploadController.abort(), 60_000);
  let etag: string | null = null;

  try {
    const putRes = await fetchImpl(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
      },
      body: videoBuffer,
      signal: uploadController.signal,
    });

    if (!putRes.ok && putRes.status !== 201) {
      const putData = await putRes.json().catch(() => ({}));
      throw parseLinkedInErrorResponse(putRes.status, putData);
    }

    etag = putRes.headers.get("etag");
  } finally {
    clearTimeout(uploadTimeout);
  }

  // 4. Finalize video upload
  const finalController = new AbortController();
  const finalTimeout = setTimeout(() => finalController.abort(), REQUEST_TIMEOUT_MS);

  try {
    const finalRes = await fetchImpl("https://api.linkedin.com/rest/videos?action=finalizeUpload", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "LinkedIn-Version": LINKEDIN_API_VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        finalizeUploadRequest: {
          video: videoUrn,
          uploadToken,
          uploadedPartIds: etag ? [etag.replace(/"/g, "")] : [videoUrn],
        },
      }),
      signal: finalController.signal,
    });

    if (!finalRes.ok && finalRes.status !== 200 && finalRes.status !== 204) {
      const finalData = await finalRes.json().catch(() => ({}));
      throw parseLinkedInErrorResponse(finalRes.status, finalData);
    }
  } finally {
    clearTimeout(finalTimeout);
  }

  // 5. Poll status until AVAILABLE
  const encodedVideoUrn = encodeURIComponent(videoUrn);
  const maxAttempts = 15;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const pollRes = await fetchImpl(`https://api.linkedin.com/rest/videos/${encodedVideoUrn}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "LinkedIn-Version": LINKEDIN_API_VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
      },
    });

    if (pollRes.ok) {
      const pollData = await pollRes.json().catch(() => ({}));
      const status = pollData?.status;
      if (status === "AVAILABLE") {
        return videoUrn;
      }
      if (status === "PROCESSING_FAILED") {
        throw createLinkedInError("LinkedIn video processing failed on the server.", { retryable: false });
      }
    }

    // Wait 1.5 seconds between status polls
    await new Promise((r) => setTimeout(r, 1500));
  }

  return videoUrn;
}

/**
 * Publishes a post to LinkedIn using the REST Posts API.
 * Supports text posts, image posts, and video posts.
 */
export async function publishToLinkedIn(
  options: LinkedInPublishOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<LinkedInPublishResult> {
  const { accessToken, authorUrn, caption, title, mediaUrls = [], visibility = "PUBLIC" } = options;

  if (!accessToken) {
    throw createLinkedInError("Missing LinkedIn access token.", { retryable: false, isTokenExpired: true });
  }

  if (!authorUrn) {
    throw createLinkedInError("Missing LinkedIn author URN: Live LinkedIn publishing is not configured for this account. Reconnect via LinkedIn OAuth.", {
      retryable: false,
    });
  }

  if (!caption || !caption.trim()) {
    throw createLinkedInError("LinkedIn post text cannot be empty.", { retryable: false });
  }

  if (caption.length > 3000) {
    throw createLinkedInError(`LinkedIn post text exceeds 3000 characters (length: ${caption.length}).`, {
      retryable: false,
    });
  }

  // Determine media content to attach, if any
  let contentPayload: any = undefined;

  if (mediaUrls.length > 0) {
    const firstMedia = mediaUrls[0];
    const isVideo = isVideoMediaUrl(firstMedia);

    if (isVideo) {
      const videoUrn = await uploadLinkedInVideo(accessToken, authorUrn, firstMedia, fetchImpl);
      contentPayload = {
        media: {
          id: videoUrn,
          title: title || undefined,
        },
      };
    } else if (mediaUrls.length === 1) {
      const imageUrn = await uploadLinkedInImage(accessToken, authorUrn, firstMedia, fetchImpl);
      contentPayload = {
        media: {
          id: imageUrn,
          title: title || undefined,
        },
      };
    } else {
      // Multi-image post
      const imageUrns: string[] = [];
      for (const imgUrl of mediaUrls.slice(0, 9)) {
        const urn = await uploadLinkedInImage(accessToken, authorUrn, imgUrl, fetchImpl);
        imageUrns.push(urn);
      }
      contentPayload = {
        multiImage: {
          images: imageUrns.map((id) => ({
            id,
            title: title || undefined,
          })),
        },
      };
    }
  }

  const postRequestBody: any = {
    author: authorUrn,
    commentary: caption,
    visibility,
    distribution: {
      feedDistribution: "MAIN_FEED",
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };

  if (contentPayload) {
    postRequestBody.content = contentPayload;
  }

  const postController = new AbortController();
  const postTimeout = setTimeout(() => postController.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetchImpl("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "LinkedIn-Version": LINKEDIN_API_VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(postRequestBody),
      signal: postController.signal,
    });

    if (res.status === 201 || res.status === 200) {
      // The post ID is usually returned in the 'x-restli-id' header
      const restliId = res.headers.get("x-restli-id");
      let bodyData: any = {};
      try {
        bodyData = await res.json();
      } catch {
        // Status 201 often has empty body with x-restli-id header
      }

      const postId = restliId || bodyData?.id;
      if (!postId) {
        throw createLinkedInError(
          "LinkedIn returned 201 Created but did not return a post ID header (x-restli-id). Check LinkedIn post status.",
          { outcomeUnknown: true, retryable: false },
        );
      }

      return {
        postId,
        authorUrn,
        mediaCount: mediaUrls.length,
      };
    }

    const errData = await res.json().catch(() => ({}));
    throw parseLinkedInErrorResponse(res.status, errData);
  } catch (err: any) {
    if (err?.name === "AbortError" || err?.name === "TypeError") {
      throw createLinkedInError(
        `Network error or timeout contacting LinkedIn Posts API: ${err.message}`,
        { outcomeUnknown: true, retryable: false },
      );
    }
    throw err;
  } finally {
    clearTimeout(postTimeout);
  }
}

/**
 * Reconciles an uncertain LinkedIn publishing outcome by querying recent posts.
 * Prevents accidental duplicate submissions after network interruptions.
 */
export async function reconcileLinkedInPublication(
  options: {
    accessToken: string;
    authorUrn: string;
    expectedCommentary: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ confirmed: boolean; postId?: string }> {
  try {
    const encodedAuthor = encodeURIComponent(options.authorUrn);
    const res = await fetchImpl(
      `https://api.linkedin.com/rest/posts?author=${encodedAuthor}&q=author&count=5&sortBy=LAST_MODIFIED`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${options.accessToken}`,
          "LinkedIn-Version": LINKEDIN_API_VERSION,
          "X-Restli-Protocol-Version": "2.0.0",
        },
      },
    );

    if (!res.ok) {
      return { confirmed: false };
    }

    const data = await res.json().catch(() => ({}));
    const elements: any[] = Array.isArray(data?.elements) ? data.elements : [];

    const expectedTrimmed = options.expectedCommentary.trim();
    for (const post of elements) {
      if (post.commentary && post.commentary.trim() === expectedTrimmed) {
        return { confirmed: true, postId: post.id };
      }
    }

    return { confirmed: false };
  } catch {
    return { confirmed: false };
  }
}
