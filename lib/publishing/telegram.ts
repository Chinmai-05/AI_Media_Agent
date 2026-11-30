export interface TelegramPublishOptions {
  caption?: string;
  mediaUrls?: string[];
  botToken?: string;
  channelId?: string;
  startTime?: number;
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
 * Resolves a local or remote media URL into an in-memory Blob for Telegram multipart upload.
 * Solves the issue where Telegram cannot fetch images from localhost or 127.0.0.1.
 */
export async function resolveImageForTelegram(
  urlOrPath?: string
): Promise<TelegramImageAttachment | null> {
  if (!urlOrPath || typeof urlOrPath !== "string") {
    return null;
  }

  const trimmed = urlOrPath.trim();
  if (!trimmed) return null;

  // 1. Data URI (e.g. data:image/png;base64,...)
  if (trimmed.startsWith("data:")) {
    const match = trimmed.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      const mimeType = match[1];
      const buffer = Buffer.from(match[2], "base64");
      const ext = mimeType.split("/")[1] || "png";
      const filename = `telegram-upload-${Date.now()}.${ext}`;
      return {
        blob: new Blob([buffer], { type: mimeType }),
        filename,
        mimeType,
      };
    }
  }

  // 2. Local uploads directory (e.g. /uploads/123.jpg or uploads/123.jpg)
  const isLocalUpload =
    trimmed.startsWith("/uploads/") ||
    trimmed.startsWith("uploads/") ||
    (!trimmed.startsWith("http://") && !trimmed.startsWith("https://") && trimmed.includes("/uploads/"));

  if (isLocalUpload && typeof window === "undefined") {
    try {
      const fs = await import("fs/promises");
      const path = await import("path");
      const cleanPath = trimmed.replace(/^\//, "");
      const fullPath = path.join(process.cwd(), "public", cleanPath);
      const buffer = await fs.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      const mimeType =
        ext === ".jpg" || ext === ".jpeg"
          ? "image/jpeg"
          : ext === ".webp"
          ? "image/webp"
          : ext === ".gif"
          ? "image/gif"
          : "image/png";

      return {
        blob: new Blob([buffer], { type: mimeType }),
        filename: path.basename(fullPath),
        mimeType,
      };
    } catch {
      // If direct read fails, fall through to fetch attempts
    }
  }

  // 3. Localhost or 127.0.0.1 URL (e.g. http://localhost:3000/uploads/... or http://127.0.0.1:7861/...)
  const isLocalHostUrl =
    trimmed.includes("localhost") ||
    trimmed.includes("127.0.0.1") ||
    trimmed.startsWith("http://[::1]");

  if (isLocalHostUrl) {
    // If it points to /uploads/, check disk first on server
    const uploadsMatch = trimmed.match(/\/uploads\/[^?#]+/);
    if (uploadsMatch && typeof window === "undefined") {
      try {
        const fs = await import("fs/promises");
        const path = await import("path");
        const localRel = uploadsMatch[0].replace(/^\//, "");
        const localFull = path.join(process.cwd(), "public", localRel);
        const buffer = await fs.readFile(localFull);
        const ext = path.extname(localFull).toLowerCase();
        const mimeType =
          ext === ".jpg" || ext === ".jpeg"
            ? "image/jpeg"
            : ext === ".webp"
            ? "image/webp"
            : ext === ".gif"
            ? "image/gif"
            : "image/png";

        return {
          blob: new Blob([buffer], { type: mimeType }),
          filename: path.basename(localFull),
          mimeType,
        };
      } catch {
        // Fall back to server fetch
      }
    }

    // Fetch from local HTTP endpoint on the server (which CAN reach localhost)
    try {
      const res = await fetch(trimmed);
      if (res.ok) {
        const arrayBuf = await res.arrayBuffer();
        const mimeType = res.headers.get("content-type") || "image/jpeg";
        const ext = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "jpg";
        return {
          blob: new Blob([arrayBuf], { type: mimeType }),
          filename: `telegram-local-${Date.now()}.${ext}`,
          mimeType,
        };
      }
    } catch {
      // Fall through to null
    }
  }

  // 4. Remote HTTPS URL (e.g. Unsplash, S3, or CDN)
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(trimmed, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.ok) {
        const arrayBuf = await res.arrayBuffer();
        const mimeType = res.headers.get("content-type") || "image/jpeg";
        const ext = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "jpg";
        return {
          blob: new Blob([arrayBuf], { type: mimeType }),
          filename: `telegram-image-${Date.now()}.${ext}`,
          mimeType,
        };
      }
    } catch {
      // If fetching fails, return null
    }
  }

  return null;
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

  try {
    // Attempt to resolve attached image
    const imageAttachment = firstMediaUrl
      ? await resolveImageForTelegram(firstMediaUrl)
      : null;

    let res: Response;

    if (imageAttachment) {
      // ----------------------------------------------------------------------
      // Method: sendPhoto (Multipart form-data)
      // ----------------------------------------------------------------------
      const formData = new FormData();
      formData.append("chat_id", channelId);
      formData.append("photo", imageAttachment.blob, imageAttachment.filename);

      if (caption) {
        // Telegram photo caption maximum is 1024 characters
        const safeCaption =
          caption.length > 1024 ? caption.slice(0, 1021) + "..." : caption;
        formData.append("caption", safeCaption);
      }

      res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST",
        body: formData,
      });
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
      const safeText =
        caption.length > 4096 ? caption.slice(0, 4093) + "..." : caption;

      res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: channelId,
          text: safeText,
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
        deliveredMediaCount: imageAttachment ? 1 : 0,
      },
    };
  } catch (err: any) {
    return {
      success: false,
      errorMessage: err.message || "Network error while connecting to Telegram Bot API.",
      latencyMs: Date.now() - startTime,
      isSimulated: false,
      platform: "TELEGRAM",
    };
  }
}
