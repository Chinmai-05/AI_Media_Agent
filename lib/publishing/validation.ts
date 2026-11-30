import prisma from "@/lib/db/prisma";
import { validatePostForPlatform } from "./index";

export interface PublishValidationAccount {
  id: string;
  workspaceId: string;
  platform?: string;
  accountHandle: string;
  status: string;
  isDemo: boolean;
  credential?: {
    accessToken?: string | null;
  } | null;
}

export interface PublishValidationPost {
  id: string;
  workspaceId: string;
  mode: string;
  status: string;
  requiresApproval: boolean;
  approvedAt: Date | null;
  scheduledAt?: Date | null;
  media?: Array<{
    mediaAsset?: {
      storageUrl?: string | null;
    } | null;
  }>;
}

export interface PublishValidationVariant {
  id: string;
  platform: string;
  caption: string;
  status: string;
  mediaUrls?: string | null;
}

export interface PublishValidationOptions {
  workspaceId: string;
  post: PublishValidationPost;
  variant: PublishValidationVariant;
  account: PublishValidationAccount;
  isPublishNow?: boolean;
  isLiveExecution?: boolean;
}

export interface PublishValidationResult {
  isValid: boolean;
  error?: string;
  isSimulated: boolean;
  code?: string;
}

/**
 * Centralized publishing safety validator.
 * Validates every publishing request prior to execution.
 */
export async function validatePublishRequest(
  options: PublishValidationOptions
): Promise<PublishValidationResult> {
  const { workspaceId, post, variant, account, isPublishNow = false, isLiveExecution } = options;

  // 1. Authenticated workspace authorization
  if (post.workspaceId !== workspaceId) {
    return {
      isValid: false,
      error: "Post does not belong to the authenticated workspace.",
      isSimulated: false,
      code: "WORKSPACE_MISMATCH",
    };
  }

  // 2. Account workspace authorization
  if (account.workspaceId && account.workspaceId !== workspaceId) {
    return {
      isValid: false,
      error: "Social account does not belong to the authenticated workspace.",
      isSimulated: false,
      code: "ACCOUNT_WORKSPACE_MISMATCH",
    };
  }

  // 3. Approval workflow check
  if (post.requiresApproval && !post.approvedAt) {
    return {
      isValid: false,
      error: "Post requires approval before it can be published.",
      isSimulated: false,
      code: "APPROVAL_REQUIRED",
    };
  }

  // 4. Determine execution mode
  // If explicitly specified, use isLiveExecution; otherwise check post.mode
  const isPostLive = post.mode === "LIVE";
  const targetLive = isLiveExecution !== undefined ? isLiveExecution : isPostLive;

  // 5. Scheduled timing check (unless Publish Now is explicitly chosen)
  if (!isPublishNow && post.scheduledAt) {
    const scheduledTime = new Date(post.scheduledAt).getTime();
    const now = Date.now();
    // Allow small 5-second clock skew
    if (scheduledTime > now + 5000) {
      return {
        isValid: false,
        error: "Post is scheduled for a future time and is not yet due.",
        isSimulated: !targetLive,
        code: "NOT_DUE",
      };
    }
  }

  // 6. Platform content & media validation
  const mediaUrls: string[] = [];
  if (variant.mediaUrls) {
    mediaUrls.push(...variant.mediaUrls.split(",").filter(Boolean));
  } else if (post.media && post.media.length > 0) {
    for (const m of post.media) {
      if (m.mediaAsset?.storageUrl) {
        mediaUrls.push(m.mediaAsset.storageUrl);
      }
    }
  }

  const contentValidation = validatePostForPlatform(variant.platform, variant.caption, mediaUrls);
  if (!contentValidation.isValid) {
    return {
      isValid: false,
      error: contentValidation.errors.join("; "),
      isSimulated: !targetLive,
      code: "CONTENT_INVALID",
    };
  }

  // 7. Duplicate publishing checks
  if (variant.status === "PUBLISHED") {
    return {
      isValid: false,
      error: `Post variant for ${variant.platform} has already been published.`,
      isSimulated: !targetLive,
      code: "ALREADY_PUBLISHED",
    };
  }

  // Check if a successful non-simulated attempt already exists
  if (targetLive) {
    const existingSuccess = await prisma.publishingAttempt.findFirst({
      where: {
        postId: post.id,
        platform: variant.platform,
        status: "SUCCESS",
        isSimulated: false,
      },
    });

    if (existingSuccess) {
      return {
        isValid: false,
        error: `Post has already been successfully published to ${variant.platform}.`,
        isSimulated: false,
        code: "DUPLICATE_PUBLISH",
      };
    }
  }

  // 8. Strict LIVE checks
  if (targetLive) {
    // Mode must be explicitly LIVE
    if (post.mode !== "LIVE") {
      return {
        isValid: false,
        error: "Cannot perform live publishing on a post marked as DEMO.",
        isSimulated: false,
        code: "POST_MODE_NOT_LIVE",
      };
    }

    // Account must not be demo
    if (account.isDemo && variant.platform.toUpperCase() !== "TELEGRAM") {
      return {
        isValid: false,
        error: "Demo social accounts cannot be used for live publishing.",
        isSimulated: false,
        code: "DEMO_ACCOUNT_BLOCKED",
      };
    }

    // Account status must be CONNECTED
    if (account.status !== "CONNECTED" && variant.platform.toUpperCase() !== "TELEGRAM") {
      return {
        isValid: false,
        error: `Social account @${account.accountHandle} (${variant.platform}) is not CONNECTED (status: ${account.status}).`,
        isSimulated: false,
        code: "ACCOUNT_NOT_CONNECTED",
      };
    }

    // Must have valid credentials
    if (!account.credential?.accessToken && variant.platform.toUpperCase() !== "TELEGRAM") {
      return {
        isValid: false,
        error: `Social account @${account.accountHandle} (${variant.platform}) is missing valid access tokens.`,
        isSimulated: false,
        code: "CREDENTIAL_MISSING",
      };
    }

    // Telegram-specific configuration check for LIVE mode
    if (variant.platform.toUpperCase() === "TELEGRAM") {
      const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
      const channel = (process.env.TELEGRAM_CHANNEL_ID || "").trim();
      if (!token || token === "your_telegram_bot_token") {
        return {
          isValid: false,
          error: "TELEGRAM_BOT_TOKEN is not configured in .env.local. Set your bot token from @BotFather.",
          isSimulated: false,
          code: "TELEGRAM_TOKEN_MISSING",
        };
      }
      if (!channel || channel === "@your_channel_username") {
        return {
          isValid: false,
          error: "TELEGRAM_CHANNEL_ID is not configured in .env.local. Set your channel username or numeric ID.",
          isSimulated: false,
          code: "TELEGRAM_CHANNEL_MISSING",
        };
      }
    }

    return {
      isValid: true,
      isSimulated: false,
    };
  }

  // 9. Strict DEMO checks
  // In demo mode or demo post, if a real account is passed, block it to protect real accounts!
  if (!account.isDemo && account.id !== "demo-account") {
    return {
      isValid: false,
      error: "Publishing to real accounts is blocked in Demo Mode. Switch to Live Mode to publish.",
      isSimulated: true,
      code: "DEMO_MODE_REAL_ACCOUNT_BLOCKED",
    };
  }

  return {
    isValid: true,
    isSimulated: true,
  };
}
