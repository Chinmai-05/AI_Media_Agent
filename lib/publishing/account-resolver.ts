import prisma from "@/lib/db/prisma";
import { encrypt } from "@/lib/security/encryption";
import { resolveAccessToken } from "./credentials";
import { refreshInstagramLongLivedToken } from "./meta-oauth";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * ONE_DAY_MS;

export interface ResolvableSocialAccount {
  id: string;
  workspaceId: string;
  platform: string;
  accountHandle: string;
  accountName?: string;
  externalId?: string | null;
  authProvider?: string | null;
  linkedPageId?: string | null;
  status: string;
  isDemo: boolean;
  createdAt?: Date | string;
  credential?: {
    id?: string;
    accessToken: string;
    encrypted?: boolean;
    tokenExpiresAt?: Date | string | null;
    authProvider?: string | null;
    lastRefreshedAt?: Date | string | null;
  } | null;
}

export function resolveTargetAccountForVariant(params: {
  mode: "DEMO" | "LIVE";
  workspaceId: string;
  workspaceSlug: string;
  platform: string;
  socialAccountId?: string | null;
  targetAccountId?: string | null;
  socialAccounts: ResolvableSocialAccount[];
}): ResolvableSocialAccount {
  const { mode, workspaceId, workspaceSlug, platform, socialAccountId, targetAccountId, socialAccounts } = params;
  const normPlatform = platform.toUpperCase();
  const matchingByPlatform = socialAccounts.filter(
    (acc) => acc.workspaceId === workspaceId && acc.platform.toUpperCase() === normPlatform,
  );

  if (mode === "LIVE") {
    const requestedId = socialAccountId || targetAccountId;
    if (requestedId) {
      const explicit = socialAccounts.find((acc) => acc.id === requestedId);
      if (explicit) {
        return explicit;
      }
      return {
        id: "no-live-account",
        workspaceId,
        platform: normPlatform,
        accountHandle: `missing_${normPlatform.toLowerCase()}`,
        isDemo: false,
        status: "DISCONNECTED",
        credential: null,
      };
    }

    const connectedLive = matchingByPlatform.find((acc) => !acc.isDemo && acc.status === "CONNECTED");
    if (connectedLive) return connectedLive;

    const anyLive = matchingByPlatform.find((acc) => !acc.isDemo);
    if (anyLive) return anyLive;

    return {
      id: "no-live-account",
      workspaceId,
      platform: normPlatform,
      accountHandle: `unlinked_${normPlatform.toLowerCase()}`,
      isDemo: false,
      status: "DISCONNECTED",
      credential: null,
    };
  }

  // DEMO mode: never pick a real non-demo account; pick a demo account or synthesize one.
  if (socialAccountId) {
    const selectedDemo = matchingByPlatform.find((acc) => acc.id === socialAccountId && acc.isDemo);
    if (selectedDemo) return selectedDemo;
  }
  const existingDemo = matchingByPlatform.find((acc) => acc.isDemo);
  if (existingDemo) return existingDemo;

  return {
    id: "demo-account",
    workspaceId,
    platform: normPlatform,
    accountHandle: `${workspaceSlug}_${normPlatform.toLowerCase()}`,
    isDemo: true,
    status: "CONNECTED",
    credential: null,
  };
}

/**
 * Proactively refreshes an Instagram Login long-lived token when it expires
 * within 7 days and is at least 24 hours old (Meta requirement).
 */
export async function refreshInstagramTokenIfDue(
  account: ResolvableSocialAccount,
  fetchImpl: typeof fetch = fetch,
): Promise<ResolvableSocialAccount> {
  if (
    account.isDemo ||
    account.platform.toUpperCase() !== "INSTAGRAM" ||
    account.status !== "CONNECTED" ||
    !account.credential?.accessToken
  ) {
    return account;
  }

  const authProvider = account.authProvider || account.credential.authProvider;
  if (authProvider !== "INSTAGRAM_LOGIN") {
    return account;
  }

  const expiresAtMs = account.credential.tokenExpiresAt
    ? new Date(account.credential.tokenExpiresAt).getTime()
    : null;
  if (!expiresAtMs || !Number.isFinite(expiresAtMs)) {
    return account;
  }

  const now = Date.now();
  // Already expired — cannot refresh via ig_refresh_token
  if (expiresAtMs <= now) {
    return account;
  }

  // Only refresh within 7 days of expiry
  if (expiresAtMs - now > SEVEN_DAYS_MS) {
    return account;
  }

  // Meta requires tokens to be at least 24 hours old before refreshing
  const baselineTime = account.credential.lastRefreshedAt || account.createdAt;
  if (baselineTime && now - new Date(baselineTime).getTime() < ONE_DAY_MS) {
    return account;
  }

  const plainToken = resolveAccessToken(account.credential);
  if (!plainToken) return account;

  try {
    const refreshed = await refreshInstagramLongLivedToken({
      accessToken: plainToken,
      fetchImpl,
    });
    const newExpiresAt = new Date(now + refreshed.expiresIn * 1000);
    const encryptedToken = encrypt(refreshed.accessToken);
    const refreshedAt = new Date();

    if (typeof (prisma as any).socialAccountCredential?.update === "function") {
      await prisma.socialAccountCredential.update({
        where: { socialAccountId: account.id },
        data: {
          accessToken: encryptedToken,
          tokenExpiresAt: newExpiresAt,
          lastRefreshedAt: refreshedAt,
          encrypted: true,
        },
      });
    }
    if (typeof (prisma as any).socialAccount?.update === "function") {
      await prisma.socialAccount.update({
        where: { id: account.id },
        data: { lastSyncedAt: refreshedAt, lastError: null },
      });
    }

    return {
      ...account,
      credential: {
        ...account.credential,
        accessToken: encryptedToken,
        encrypted: true,
        tokenExpiresAt: newExpiresAt,
        lastRefreshedAt: refreshedAt,
      },
    };
  } catch (err: any) {
    if (err?.isTokenExpired && typeof (prisma as any).socialAccount?.update === "function") {
      await markAccountExpiredAndNotify({
        accountId: account.id,
        workspaceId: account.workspaceId,
        platform: account.platform,
        accountName: account.accountName || `@${account.accountHandle}`,
        reason: err.message || "Instagram Login access token expired or was revoked.",
      });
      return { ...account, status: "EXPIRED" };
    }
    return account;
  }
}

export async function markAccountExpiredAndNotify(params: {
  accountId: string;
  workspaceId: string;
  userId?: string;
  platform: string;
  accountName: string;
  reason: string;
}): Promise<void> {
  if (!params.accountId || params.accountId === "no-live-account" || params.accountId === "demo-account") {
    return;
  }

  try {
    if (
      params.accountId !== "env-instagram" &&
      typeof (prisma as any).socialAccount?.update === "function"
    ) {
      await prisma.socialAccount.update({
        where: { id: params.accountId },
        data: {
          status: "EXPIRED",
          lastError: params.reason,
        },
      });
    }

    const title = `Reconnect ${params.platform} Account`;
    const recentUnread =
      typeof (prisma as any).notification?.findFirst === "function"
        ? await prisma.notification.findFirst({
            where: {
              workspaceId: params.workspaceId,
              type: "ACCOUNT_EXPIRED",
              title,
              read: false,
            },
          })
        : null;

    if (!recentUnread && typeof (prisma as any).notification?.create === "function") {
      await prisma.notification.create({
        data: {
          workspaceId: params.workspaceId,
          userId: params.userId,
          type: "ACCOUNT_EXPIRED",
          title,
          message: `Your ${params.platform} connection (${params.accountName}) expired or lost authorization: ${params.reason}`,
          link: "/dashboard/accounts",
        },
      });
    }
  } catch (err) {
    console.warn("[AccountResolver] Failed to mark account expired:", err instanceof Error ? err.message : err);
  }
}

export function computeAggregatePostStatus(statuses: string[]): "PUBLISHED" | "PARTIALLY_PUBLISHED" | "FAILED" {
  if (statuses.length === 0) return "FAILED";
  const publishedCount = statuses.filter((s) => s === "PUBLISHED").length;
  if (publishedCount === statuses.length) return "PUBLISHED";
  if (publishedCount > 0) return "PARTIALLY_PUBLISHED";
  return "FAILED";
}

/**
 * Resolves a fallback Instagram account configured via server environment variables
 * (INSTAGRAM_ACCESS_TOKEN starting with IGA... + INSTAGRAM_USER_ID) when no
 * live Instagram OAuth account is connected in the database.
 */
export function resolveEnvInstagramAccountFallback(workspaceId: string): ResolvableSocialAccount | null {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN?.trim();
  const userId = process.env.INSTAGRAM_USER_ID?.trim();
  if (!token || !userId) return null;

  return {
    id: "env-instagram",
    workspaceId,
    platform: "INSTAGRAM",
    accountHandle: process.env.INSTAGRAM_USERNAME?.trim() || `ig_${userId}`,
    accountName: "Instagram (Configured Token)",
    externalId: userId,
    authProvider: "ENV_LEGACY",
    status: "CONNECTED",
    isDemo: false,
    credential: null,
  };
}
