import prisma from "@/lib/db/prisma";
import { validatePostForPlatform } from "./index";

export interface PublishValidationAccount {
  id: string;
  workspaceId: string;
  platform?: string;
  externalId?: string | null;
  accountHandle: string;
  authProvider?: string | null;
  status: string;
  isDemo: boolean;
  credential?: {
    accessToken?: string | null;
    tokenExpiresAt?: Date | string | null;
    authProvider?: string | null;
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

  if (variant.status === "PUBLISHING") {
    return {
      isValid: false,
      error: `Post variant for ${variant.platform} is already being published. Check its status before retrying.`,
      isSimulated: !targetLive,
      code: "PUBLISH_IN_PROGRESS",
    };
  }

  if (variant.status === "UNKNOWN") {
    return {
      isValid: false,
      error: `Meta may have published this ${variant.platform} post, but Social.ai did not receive confirmation. Verify the post in Instagram before retrying.`,
      isSimulated: false,
      code: "PUBLISH_OUTCOME_UNKNOWN",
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

    // Account must exist (not a missing-account sentinel) and not be demo
    if (account.id === "no-live-account") {
      return {
        isValid: false,
        error: `No live ${variant.platform} account is connected for this workspace. Connect one in Social Accounts.`,
        isSimulated: false,
        code: "ACCOUNT_NOT_CONNECTED",
      };
    }

    if (account.isDemo) {
      return {
        isValid: false,
        error: "Demo social accounts cannot be used for live publishing.",
        isSimulated: false,
        code: "DEMO_ACCOUNT_BLOCKED",
      };
    }

    // Account status must be CONNECTED
    if (account.status !== "CONNECTED") {
      if (account.status === "EXPIRED") {
        return {
          isValid: false,
          error: `Social account @${account.accountHandle} (${variant.platform}) token has expired. Reconnect it in Social Accounts.`,
          isSimulated: false,
          code: "ACCOUNT_EXPIRED",
        };
      }
      return {
        isValid: false,
        error: `Social account @${account.accountHandle} (${variant.platform}) is not CONNECTED (status: ${account.status}).`,
        isSimulated: false,
        code: "ACCOUNT_NOT_CONNECTED",
      };
    }

    // Check stored token expiration when present
    if (account.credential?.tokenExpiresAt) {
      const expiresAtMs = new Date(account.credential.tokenExpiresAt).getTime();
      if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
        return {
          isValid: false,
          error: `Access token for @${account.accountHandle} (${variant.platform}) has expired. Reconnect it in Social Accounts.`,
          isSimulated: false,
          code: "ACCOUNT_EXPIRED",
        };
      }
    }

    // Must have valid credentials
    const platform = variant.platform.toUpperCase();
    const authProvider = account.authProvider || account.credential?.authProvider;
    const isInstagramLogin = authProvider === "INSTAGRAM_LOGIN";
    const hasInstagramEnvCredentials =
      platform === "INSTAGRAM" &&
      !isInstagramLogin &&
      Boolean(process.env.INSTAGRAM_ACCESS_TOKEN && (account.externalId || process.env.INSTAGRAM_USER_ID));
    const hasTelegramEnvCredentials =
      platform === "TELEGRAM" &&
      Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHANNEL_ID);
    const hasFacebookCredentials =
      platform === "FACEBOOK" &&
      Boolean(account.credential?.accessToken && account.externalId);
    const hasLinkedInCredentials =
      platform === "LINKEDIN" &&
      Boolean(account.credential?.accessToken && account.externalId);

    const hasCredentials =
      Boolean(account.credential?.accessToken) ||
      hasInstagramEnvCredentials ||
      hasTelegramEnvCredentials ||
      hasFacebookCredentials ||
      hasLinkedInCredentials;

    if (!hasCredentials) {
      let hint = `Social account @${account.accountHandle} (${platform}) is missing valid access tokens.`;
      if (platform === "FACEBOOK") {
        hint = `Facebook Page '${account.accountHandle}' is missing a Page access token or Page ID. Reconnect via Meta OAuth.`;
      } else if (platform === "LINKEDIN") {
        hint = `LinkedIn account '${account.accountHandle}' is missing an access token or author URN. Reconnect via LinkedIn OAuth.`;
      } else if (platform === "TELEGRAM") {
        hint = `Telegram channel '${account.accountHandle}' has no stored credential. Verify the channel via Settings > Social Accounts.`;
      } else if (platform === "INSTAGRAM") {
        hint = `Instagram account @${account.accountHandle} has no access token. Reconnect via Meta OAuth.`;
      }
      return {
        isValid: false,
        error: hint,
        isSimulated: false,
        code: "CREDENTIAL_MISSING",
      };
    }

    // Facebook requires externalId (numeric Page ID) in addition to the token
    if (platform === "FACEBOOK" && !account.externalId) {
      return {
        isValid: false,
        error: `Facebook Page '${account.accountHandle}' is missing its Page ID. Reconnect via Meta OAuth to fix this.`,
        isSimulated: false,
        code: "CREDENTIAL_MISSING",
      };
    }

    // LinkedIn requires externalId (author URN) in addition to the token
    if (platform === "LINKEDIN" && !account.externalId) {
      return {
        isValid: false,
        error: `LinkedIn account '${account.accountHandle}' is missing its author URN. Reconnect via LinkedIn OAuth.`,
        isSimulated: false,
        code: "CREDENTIAL_MISSING",
      };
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
