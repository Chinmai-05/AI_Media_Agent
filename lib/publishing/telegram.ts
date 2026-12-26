import {
  prepareTelegramMediaForPublishing,
  TelegramMediaError,
  type PreparedTelegramDelivery,
} from "./telegram-media";

export interface TelegramPublishOptions {
  caption?: string;
  mediaUrls?: string[];
  botToken?: string;
  channelId?: string;
  startTime?: number;
  userId?: string;
  postId?: string;
  fetchImpl?: typeof fetch;
}

export interface TelegramPublishResult {
  success: boolean;
  externalId?: string;
  errorMessage?: string;
  latencyMs: number;
  isSimulated: boolean;
  platform: string;
  details?: Record<string, any>;
}

export interface TelegramImageAttachment {
  blob: Blob;
  filename: string;
  mimeType: string;
}

/**
 * Normalizes channel usernames and numeric chat IDs.
 * - Public channels: "@my_channel"
 * - Private channels/supergroups: "-1001234567890"
 */
export function normalizeChannelId(rawChannelId: string): string {
  const trimmed = rawChannelId.trim();
  // If it's a numeric ID (e.g. -100xxxxxxxxxx or positive digits)
  if (/^-?\d+$/.test(trimmed)) {
    return trimmed;
  }
  // If it starts with @, keep it
  if (trimmed.startsWith("@")) {
    return trimmed;
  }
  // Otherwise, prefix with @ for username resolution
  return `@${trimmed}`;
}

/**
 * Maps Telegram API errors into clear, actionable messages.
 */
export function formatTelegramError(
  errorCode: number,
  description: string,
  channelId: string
): string {
  const desc = (description || "").toLowerCase();

  if (errorCode === 401 || desc.includes("unauthorized")) {
    return "Invalid Telegram bot token. Please check TELEGRAM_BOT_TOKEN in .env.local.";
  }

  if (desc.includes("chat not found")) {
    return `Telegram channel '${channelId}' was not found. Verify TELEGRAM_CHANNEL_ID in .env.local (e.g., @channel_username or numeric -100xxxxxxxxxx). For public channels, confirm the channel has a public @username set.`;
  }

  if (
    desc.includes("have no rights") ||
    desc.includes("not enough rights") ||
    desc.includes("bot is not a member") ||
    errorCode === 403
  ) {
    return `Telegram bot lacks permission to post in channel '${channelId}'. Please add the bot as an Administrator to your channel with the 'Post Messages' permission enabled.`;
  }

  if (desc.includes("message is too long") || desc.includes("caption is too long")) {
    return "Content exceeds Telegram's character limits (maximum 4096 characters for text messages, 1024 characters for photo captions).";
  }

  return `Telegram API returned error ${errorCode}: ${description || "Unknown error"}`;
}

/**
 * Resolves and prepares a local, data URI, or remote media URL into an in-memory Blob
 * (converting WebP/unsupported formats or >10 MB images into JPEG < 10 MB via sharp).
 */
export async function resolveImageForTelegram(
  urlOrPath?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TelegramImageAttachment | null> {
  if (!urlOrPath || typeof urlOrPath !== "string" || !urlOrPath.trim()) {
    return null;
  }
  try {
    const prepared = await prepareTelegramMediaForPublishing(
      { rawUrlOrPath: urlOrPath },
      { fetchImpl, uploadFileImpl: undefined },
    );
    if (prepared.mode === "blob") {
      return {
        blob: prepared.blob,
        filename: prepared.filename,
        mimeType: prepared.mimeType,
      };
    }
    const res = await fetchImpl(prepared.publicUrl, { method: "GET" });
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    return {
      blob: new Blob([buffer], { type: prepared.mimeType }),
      filename: prepared.filename,
      mimeType: prepared.mimeType,
    };
  } catch {
    return null;
  }
}

/**
 * Returns configuration status without exposing credentials to the client.
 */
export function getTelegramConfigStatus(): {
  isConfigured: boolean;
  channelId: string | null;
} {
  const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const channel = (process.env.TELEGRAM_CHANNEL_ID || "").trim();

  const isConfigured =
    token.length > 0 &&
    token !== "your_telegram_bot_token" &&
    channel.length > 0 &&
    channel !== "@your_channel_username";

  return {
    isConfigured,
    channelId: isConfigured ? normalizeChannelId(channel) : null,
  };
}

/**
 * Publishes a post to a Telegram Channel using the official Telegram Bot API.
 * - If an image is present, uses `sendPhoto` with multipart/form-data upload.
 * - If text-only, uses `sendMessage`.
 */
export async function publishToTelegram(
  opts: TelegramPublishOptions
): Promise<TelegramPublishResult> {
  const startTime = opts.startTime || Date.now();
  const token = (opts.botToken || process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const rawChannel = (opts.channelId || process.env.TELEGRAM_CHANNEL_ID || "").trim();

  // Validate bot token
  if (!token || token === "your_telegram_bot_token") {
    return {
      success: false,
      errorMessage:
        "TELEGRAM_BOT_TOKEN is not configured. Please set your bot token from @BotFather in .env.local.",
      latencyMs: Date.now() - startTime,
      isSimulated: false,
      platform: "TELEGRAM",
    };
  }

  // Validate channel ID
  if (!rawChannel || rawChannel === "@your_channel_username") {
    return {
      success: false,
      errorMessage:
        "TELEGRAM_CHANNEL_ID is not configured. Please set your channel username (e.g. @channel_username) or numeric ID in .env.local.",
      latencyMs: Date.now() - startTime,
      isSimulated: false,
      platform: "TELEGRAM",
    };
  }

  const channelId = normalizeChannelId(rawChannel);
  const caption = (opts.caption || "").trim();
  const firstMediaUrl = opts.mediaUrls && opts.mediaUrls.length > 0 ? opts.mediaUrls[0] : undefined;
  let requestDispatched = false;

  if (firstMediaUrl && opts.mediaUrls && opts.mediaUrls.length > 1) {
    return { success: false, errorMessage: "Telegram publishing currently supports one image per post.", latencyMs: Date.now() - startTime, isSimulated: false, platform: "TELEGRAM" };
  }
  if (caption.length > (firstMediaUrl ? 1024 : 4096)) {
    return { success: false, errorMessage: firstMediaUrl ? "Telegram photo captions cannot exceed 1,024 characters." : "Telegram messages cannot exceed 4,096 characters.", latencyMs: Date.now() - startTime, isSimulated: false, platform: "TELEGRAM" };
  }

  const fetchFn = opts.fetchImpl || fetch;

  try {
    let preparedDelivery: PreparedTelegramDelivery | null = null;
    if (firstMediaUrl) {
      try {
        preparedDelivery = await prepareTelegramMediaForPublishing(
          {
            rawUrlOrPath: firstMediaUrl,
            userId: opts.userId,
            postId: opts.postId,
          },
          { fetchImpl: fetchFn },
        );
      } catch (mediaErr: any) {
        return {
          success: false,
          errorMessage:
            mediaErr?.message ||
            "Telegram could not prepare the attached image for publishing.",
          latencyMs: Date.now() - startTime,
          isSimulated: false,
          platform: "TELEGRAM",
          details: {
            retryable: Boolean(mediaErr instanceof TelegramMediaError && mediaErr.retryable),
            code: mediaErr instanceof TelegramMediaError ? mediaErr.code : "TELEGRAM_MEDIA_ERROR",
          },
        };
      }
    }

    let res: Response;

    if (preparedDelivery) {
      // ----------------------------------------------------------------------
      // Method: sendPhoto (Public Supabase URL when hosted, else Multipart FormData)
      // ----------------------------------------------------------------------
      requestDispatched = true;
      if (preparedDelivery.mode === "public_url") {
        res = await fetchFn(`https://api.telegram.org/bot${token}/sendPhoto`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: channelId,
            photo: preparedDelivery.publicUrl,
            ...(caption ? { caption } : {}),
          }),
        });
      } else {
        const formData = new FormData();
        formData.append("chat_id", channelId);
        formData.append("photo", preparedDelivery.blob, preparedDelivery.filename);
        if (caption) {
          formData.append("caption", caption);
        }
        res = await fetchFn(`https://api.telegram.org/bot${token}/sendPhoto`, {
          method: "POST",
          body: formData,
        });
      }
    } else {
      // ----------------------------------------------------------------------
      // Method: sendMessage (JSON payload)
      // ----------------------------------------------------------------------
      if (!caption) {
        return {
          success: false,
          errorMessage: "Cannot send an empty message to Telegram. Please provide text or an image.",
          latencyMs: Date.now() - startTime,
          isSimulated: false,
          platform: "TELEGRAM",
        };
      }

      // Telegram text message maximum is 4096 characters
      requestDispatched = true;
      res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: channelId,
          text: caption,
        }),
      });
    }

    const latencyMs = Date.now() - startTime;
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.ok) {
      const errorCode = data.error_code || res.status;
      const description = data.description || res.statusText || "Publishing failed";
      const friendlyError = formatTelegramError(errorCode, description, channelId);

      return {
        success: false,
        errorMessage: friendlyError,
        latencyMs,
        isSimulated: false,
        platform: "TELEGRAM",
        details: {
          errorCode,
          description,
          channelId,
          outcomeUnknown: res.status >= 500,
          retryable: res.status === 429,
        },
      };
    }

    const messageId = data.result?.message_id ? String(data.result.message_id) : undefined;

    return {
      success: true,
      externalId: messageId,
      latencyMs,
      isSimulated: false,
      platform: "TELEGRAM",
      details: {
        messageId: data.result?.message_id,
        chat: data.result?.chat,
        date: data.result?.date,
        channelId,
        deliveredMediaCount: preparedDelivery ? 1 : 0,
        ...(preparedDelivery
          ? {
              deliveryMethod: preparedDelivery.mode,
              mimeType: preparedDelivery.mimeType,
              convertedToJpeg: preparedDelivery.converted,
              ...(preparedDelivery.mode === "public_url"
                ? { deliveredMediaUrl: preparedDelivery.publicUrl }
                : {}),
            }
          : {}),
      },
    };
  } catch (err: any) {
    return {
      success: false,
      errorMessage: err.message || "Network error while connecting to Telegram Bot API.",
      latencyMs: Date.now() - startTime,
      isSimulated: false,
      platform: "TELEGRAM",
      details: requestDispatched
        ? { outcomeUnknown: true, retryable: false }
        : undefined,
    };
  }
}
