export type { PlatformValidationResult } from "./limits";
export { PLATFORM_LIMITS, validatePostForPlatform } from "./limits";

export interface PublishResult {
  success: boolean;
  externalId?: string;
  errorMessage?: string;
  latencyMs: number;
  isSimulated: boolean;
  platform: string;
  details?: Record<string, any>;
}

import { resolveAccessToken } from "./credentials";
import { isVideoMediaUrl } from "./media";
import { validatePostForPlatform } from "./limits";
import type { InstagramAuthProvider } from "./instagram";

export { validatePublishRequest } from "./validation";
export type {
  PublishValidationAccount,
  PublishValidationPost,
  PublishValidationVariant,
  PublishValidationOptions,
  PublishValidationResult,
} from "./validation";

export async function publishToPlatform(options: {
  platform: string;
  title?: string;
  caption: string;
  hashtags?: string;
  mediaUrls?: string[];
  mode?: "DEMO" | "LIVE";
  userId?: string;
  postId?: string;
  fetchImpl?: typeof fetch;
  account: {
    id: string;
    externalId?: string | null;
    accountHandle: string;
    authProvider?: string | null;
    isDemo: boolean;
    status: string;
    credential?: {
      accessToken: string;
      encrypted?: boolean;
      authProvider?: string | null;
    } | null;
  };
}): Promise<PublishResult> {
  const startTime = Date.now();
  const { platform, title, caption, mediaUrls = [], mode = "DEMO", fetchImpl = fetch } = options;
  // Decrypt stored credentials before use — tokens are stored encrypted at rest
  const account = {
    ...options.account,
    credential: options.account.credential
      ? {
        ...options.account.credential,
        accessToken: resolveAccessToken(options.account.credential) || options.account.credential.accessToken,
      }
      : options.account.credential,
  };

  // Validation step
  const validation = validatePostForPlatform(platform, caption, mediaUrls);
  if (!validation.isValid) {
    return {
      success: false,
      errorMessage: validation.errors.join("; "),
      latencyMs: Date.now() - startTime,
      isSimulated: mode === "DEMO" || account.isDemo,
      platform,
    };
  }

  // Account check
  if (account.status !== "CONNECTED" && !account.isDemo) {
    return {
      success: false,
      errorMessage:
        account.status === "EXPIRED"
          ? `Social account @${account.accountHandle} (${platform}) token has expired. Please reconnect in Social Accounts.`
          : `Social account @${account.accountHandle} (${platform}) is disconnected or token expired. Please reconnect in Social Accounts.`,
      latencyMs: Date.now() - startTime,
      isSimulated: false,
      platform,
      details: {
        retryable: false,
        isTokenExpired: account.status === "EXPIRED",
      },
    };
  }

  // STRICT SAFETY: If mode is LIVE, demo accounts are rejected.
  if (mode === "LIVE") {
    if (account.isDemo) {
      return {
        success: false,
        errorMessage: `Demo account @${account.accountHandle} cannot be used for live publishing.`,
        latencyMs: Date.now() - startTime,
        isSimulated: false,
        platform,
        details: { retryable: false },
      };
    }

    const normalizedPlatform = platform.toUpperCase();
    const resolvedAuthProvider = (account.authProvider || account.credential?.authProvider || undefined) as
      | InstagramAuthProvider
      | undefined;
    const isInstagramLogin = resolvedAuthProvider === "INSTAGRAM_LOGIN";
    const hasInstagramEnvCredentials =
      normalizedPlatform === "INSTAGRAM" &&
      !isInstagramLogin &&
      Boolean(process.env.INSTAGRAM_ACCESS_TOKEN && (account.externalId || process.env.INSTAGRAM_USER_ID));
    const hasTelegramConfig =
      normalizedPlatform === "TELEGRAM" &&
      (Boolean(account.credential?.accessToken) ||
        Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHANNEL_ID));
    const hasFacebookCredentials =
      normalizedPlatform === "FACEBOOK" &&
      Boolean(account.credential?.accessToken && account.externalId);
    const hasLinkedInCredentials =
      normalizedPlatform === "LINKEDIN" &&
      Boolean(account.credential?.accessToken && account.externalId);
    if (!account.credential?.accessToken && !hasInstagramEnvCredentials && !hasTelegramConfig && !hasFacebookCredentials && !hasLinkedInCredentials) {
      return {
        success: false,
        errorMessage: `Social account @${account.accountHandle} is missing an access token for live publishing.`,
        latencyMs: Date.now() - startTime,
        isSimulated: false,
        platform,
        details: { retryable: false },
      };
    }

    // Real Integration Handler when live OAuth tokens exist
    try {
      switch (normalizedPlatform) {
        case "X":
          if (mediaUrls.length > 0) {
            return {
              success: false,
              errorMessage: "Live X publishing currently supports text-only posts. Remove media or use a demo account.",
              latencyMs: Date.now() - startTime,
              isSimulated: false,
              platform,
              details: { retryable: false },
            };
          }
          return await publishToX({
            accessToken: account.credential?.accessToken || "",
            caption,
            mediaUrls,
            startTime,
          });

        case "LINKEDIN": {
          const { publishToLinkedIn } = await import("./linkedin");
          const publication = await publishToLinkedIn({
            accessToken: account.credential?.accessToken || "",
            authorUrn: account.externalId || "",
            caption: [caption, options.hashtags].filter(Boolean).join("\n\n"),
            title,
            mediaUrls,
          }, fetchImpl);
          return {
            success: true,
            externalId: publication.postId,
            latencyMs: Date.now() - startTime,
            isSimulated: false,
            platform,
            details: {
              authorUrn: publication.authorUrn,
              mediaCount: publication.mediaCount,
              authProvider: resolvedAuthProvider || "LINKEDIN_OAUTH",
            },
          };
        }

        case "FACEBOOK":
          return await publishToMeta({
            accessToken: account.credential?.accessToken || "",
            pageId: account.externalId || undefined,
            platform: normalizedPlatform,
            title,
            caption,
            mediaUrls,
            startTime,
            fetchImpl,
          });

        case "INSTAGRAM": {
          if (mediaUrls.length !== 1) {
            return {
              success: false,
              errorMessage: "Instagram live publishing currently supports one JPEG/PNG image or one MP4/MOV video per post.",
              latencyMs: Date.now() - startTime,
              isSimulated: false,
              platform,
              details: { retryable: false },
            };
          }
          const { publishInstagramImage, publishInstagramVideo } = await import("./instagram");
          const accessToken = isInstagramLogin
            ? account.credential?.accessToken
            : account.credential?.accessToken || process.env.INSTAGRAM_ACCESS_TOKEN;
          const instagramUserId = isInstagramLogin
            ? account.externalId
            : account.externalId || process.env.INSTAGRAM_USER_ID;

          let effectiveAuthProvider: InstagramAuthProvider | undefined =
            resolvedAuthProvider === "INSTAGRAM_LOGIN" || resolvedAuthProvider === "FACEBOOK_LOGIN"
              ? resolvedAuthProvider
              : undefined;
          if (!effectiveAuthProvider) {
            const envMethod = process.env.INSTAGRAM_AUTH_METHOD?.trim().toUpperCase();
            if (accessToken?.trim().startsWith("IGA")) {
              effectiveAuthProvider = "INSTAGRAM_LOGIN";
            } else if (!account.credential?.accessToken) {
              if (envMethod === "INSTAGRAM_LOGIN" || process.env.INSTAGRAM_GRAPH_API_HOST?.includes("graph.instagram.com")) {
                effectiveAuthProvider = "INSTAGRAM_LOGIN";
              } else if (envMethod === "FACEBOOK_LOGIN") {
                effectiveAuthProvider = "FACEBOOK_LOGIN";
              }
            }
          }

          const targetUrl = mediaUrls[0];
          const isVideo = isVideoMediaUrl(targetUrl);
          const igPayload = {
            accessToken: accessToken || "",
            instagramUserId: instagramUserId || "",
            caption: [caption, options.hashtags].filter(Boolean).join("\n\n"),
            mediaUrl: targetUrl,
            authProvider: effectiveAuthProvider,
          };
          const publication = isVideo
            ? await publishInstagramVideo(igPayload, fetchImpl)
            : await publishInstagramImage(igPayload, fetchImpl);
          return {
            success: true,
            externalId: publication.id,
            latencyMs: Date.now() - startTime,
            isSimulated: false,
            platform,
            details: {
              containerId: publication.containerId,
              authProvider: effectiveAuthProvider || "FACEBOOK_LOGIN",
              mediaType: isVideo ? "REELS" : "IMAGE",
            },
          };
        }

        case "TELEGRAM": {
          const { publishToTelegram } = await import("./telegram");
          const result = await publishToTelegram({
            caption,
            mediaUrls,
            userId: options.userId,
            postId: options.postId,
            fetchImpl,
          });
          return {
            ...result,
            latencyMs: Date.now() - startTime,
          };
        }

        default:
          return {
            success: false,
            errorMessage: `Live publisher adapter for ${platform} requires active registered app credentials.`,
            latencyMs: Date.now() - startTime,
            isSimulated: false,
            platform,
            details: { retryable: false },
          };
      }
    } catch (err: any) {
      const outcomeUnknown = Boolean(err?.outcomeUnknown);
      const isTokenExpired = Boolean(err?.isTokenExpired);
      const retryable =
        !outcomeUnknown &&
        !isTokenExpired &&
        (err?.retryable !== undefined
          ? err.retryable === true
          : err?.status === 429 || err?.status >= 500 || err?.name === "TypeError");
      return {
        success: false,
        errorMessage: err.message || "Unknown error occurred while contacting platform API.",
        latencyMs: Date.now() - startTime,
        isSimulated: false,
        platform,
        details:
          outcomeUnknown ||
            isTokenExpired ||
            err?.retryable !== undefined ||
            err?.status !== undefined ||
            err?.name === "TypeError" ||
            err?.containerId
            ? {
              outcomeUnknown,
              retryable,
              ...(isTokenExpired ? { isTokenExpired: true } : {}),
              ...(err?.containerId ? { containerId: err.containerId } : {}),
            }
            : undefined,
      };
    }
  }

  // DEMO Simulation Mode: Simulated publishing with explicit demo external ID
  // Guard: Demo simulation must never touch real platform APIs
  await new Promise((r) => setTimeout(r, 350));
  const randomSuffix = Math.floor(100000000 + Math.random() * 900000000);
  const mockExternalId = `${platform.toLowerCase()}_demo_${randomSuffix}`;

  return {
    success: true,
    externalId: mockExternalId,
    latencyMs: Date.now() - startTime,
    isSimulated: true,
    platform,
    details: {
      note: "Simulated publishing executed successfully in Demo Mode. Post state updated in database.",
      targetAccount: `@${account.accountHandle}`,
      deliveredMediaCount: mediaUrls.length,
    },
  };
}

async function publishToX(opts: {
  accessToken: string;
  caption: string;
  mediaUrls: string[];
  startTime: number;
}): Promise<PublishResult> {
  const res = await fetch("https://api.twitter.com/2/tweets", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.accessToken}`,
    },
    body: JSON.stringify({ text: opts.caption }),
  });

  const latencyMs = Date.now() - opts.startTime;
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    return {
      success: false,
      errorMessage: errorData.detail || errorData.title || `X API returned ${res.status}`,
      latencyMs,
      isSimulated: false,
      platform: "X",
      details: { retryable: res.status === 429 || res.status >= 500 },
    };
  }

  const data = await res.json();
  const externalId = data.data?.id;
  if (typeof externalId !== "string" || !externalId) {
    return {
      success: false,
      errorMessage: "X returned success without a post ID. Check the X developer app response before retrying.",
      latencyMs,
      isSimulated: false,
      platform: "X",
      details: { retryable: false, outcomeUnknown: true },
    };
  }
  return {
    success: true,
    externalId,
    latencyMs,
    isSimulated: false,
    platform: "X",
    details: data,
  };
}

async function publishToMeta(opts: {
  accessToken: string;
  pageId?: string;
  platform: string;
  title?: string;
  caption: string;
  mediaUrls: string[];
  startTime: number;
  fetchImpl?: typeof fetch;
}): Promise<PublishResult> {
  // Facebook Pages publishing via the real Graph API adapter
  try {
    const { publishToFacebookPage } = await import("./facebook");

    // Multi-media is not supported yet; reject cleanly
    if (opts.mediaUrls.length > 1) {
      return {
        success: false,
        errorMessage:
          "Facebook live publishing currently supports one image or video per post, or text-only. Select a single media file or remove attachments and retry.",
        latencyMs: Date.now() - opts.startTime,
        isSimulated: false,
        platform: opts.platform,
        details: { retryable: false },
      };
    }

    const singleMedia = opts.mediaUrls.length === 1 ? opts.mediaUrls[0] : undefined;
    const isVideo = singleMedia ? isVideoMediaUrl(singleMedia) : false;

    const result = await publishToFacebookPage({
      pageAccessToken: opts.accessToken,
      pageId: opts.pageId || "",
      message: opts.caption,
      imageUrl: singleMedia && !isVideo ? singleMedia : undefined,
      videoUrl: singleMedia && isVideo ? singleMedia : undefined,
      videoTitle: opts.title,
    }, opts.fetchImpl);

    return {
      success: true,
      externalId: result.postId,
      latencyMs: Date.now() - opts.startTime,
      isSimulated: false,
      platform: opts.platform,
      details: {
        ...(result.photoId ? { photoId: result.photoId } : {}),
        ...(result.videoId ? { videoId: result.videoId } : {}),
      },
    };
  } catch (err: any) {
    const outcomeUnknown = Boolean(err?.outcomeUnknown);
    const isTokenExpired = Boolean(err?.isTokenExpired);
    const retryable =
      !outcomeUnknown &&
      !isTokenExpired &&
      (err?.retryable !== undefined
        ? err.retryable === true
        : err?.status === 429 || err?.status >= 500 || err?.name === "TypeError");
    return {
      success: false,
      errorMessage: err.message || "Unknown error occurred while contacting the Facebook API.",
      latencyMs: Date.now() - opts.startTime,
      isSimulated: false,
      platform: opts.platform,
      details: {
        outcomeUnknown,
        retryable,
        ...(isTokenExpired ? { isTokenExpired: true } : {}),
      },
    };
  }
}
