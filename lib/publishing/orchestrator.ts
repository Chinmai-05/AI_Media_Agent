import prisma from "@/lib/db/prisma";
import { publishToPlatform, validatePublishRequest, type PublishResult } from "./index";
import {
  computeAggregatePostStatus,
  markAccountExpiredAndNotify,
  refreshInstagramTokenIfDue,
  resolveEnvInstagramAccountFallback,
  resolveTargetAccountForVariant,
} from "./account-resolver";
import { isVideoMediaUrl, validateRemoteMediaAccessibility } from "./media";
import { prepareInstagramMediaForPublishing } from "./instagram-media";
import { promoteLocalMediaToSupabaseIfNeeded } from "@/lib/storage";

export interface VariantExecutionOutcome {
  variantId: string;
  platform: string;
  socialAccountId: string | null;
  status: "PUBLISHED" | "FAILED" | "UNKNOWN";
  externalId?: string;
  errorMessage?: string;
  isSimulated: boolean;
  outcomeUnknown?: boolean;
  retryable?: boolean;
}

export async function executePostVariants(params: {
  post: any;
  mode: "DEMO" | "LIVE";
  isPublishNow: boolean;
  userId?: string;
  variantStatusesToProcess?: string[];
  fetchImpl?: typeof fetch;
}): Promise<{
  allSucceeded: boolean;
  anySimulated: boolean;
  finalPostStatus: "PUBLISHED" | "PARTIALLY_PUBLISHED" | "FAILED";
  variantResults: VariantExecutionOutcome[];
}> {
  const { post, mode, isPublishNow, userId, variantStatusesToProcess, fetchImpl = fetch } = params;
  const fallbackMediaUrls = (post.media || [])
    .map((m: any) => m.mediaAsset?.storageUrl)
    .filter(Boolean);

  const variantResults: VariantExecutionOutcome[] = [];
  const finalVariantStatuses: string[] = [];
  let anySimulated = false;

  for (const variant of post.variants || []) {
    if (variant.status === "PUBLISHED") {
      finalVariantStatuses.push("PUBLISHED");
      variantResults.push({
        variantId: variant.id,
        platform: variant.platform,
        socialAccountId: variant.socialAccountId || null,
        status: "PUBLISHED",
        externalId: variant.externalPostId || undefined,
        isSimulated: Boolean(variant.isDemo),
      });
      continue;
    }

    if (variantStatusesToProcess && !variantStatusesToProcess.includes(variant.status)) {
      finalVariantStatuses.push(variant.status);
      continue;
    }

    const variantMediaUrls = variant.mediaUrls
      ? String(variant.mediaUrls)
          .split(",")
          .map((u) => u.trim())
          .filter(Boolean)
      : fallbackMediaUrls;

    let account = resolveTargetAccountForVariant({
      mode,
      workspaceId: post.workspaceId,
      workspaceSlug: post.workspace?.slug || "workspace",
      platform: variant.platform,
      socialAccountId: variant.socialAccountId,
      socialAccounts: post.workspace?.socialAccounts || [],
    });

    if (
      mode === "LIVE" &&
      account.id === "no-live-account" &&
      !variant.socialAccountId &&
      variant.platform.toUpperCase() === "INSTAGRAM"
    ) {
      const envFallback = resolveEnvInstagramAccountFallback(post.workspaceId);
      if (envFallback) {
        account = envFallback;
      }
    }

    if (mode === "LIVE") {
      account = await refreshInstagramTokenIfDue(account, fetchImpl);
    }

    // In LIVE mode, automatically promote any local `/uploads/...` URL to Supabase Storage if configured
    const normPlat = variant.platform.toUpperCase();
    if (mode === "LIVE" && (normPlat === "INSTAGRAM" || normPlat === "FACEBOOK" || normPlat === "LINKEDIN") && variantMediaUrls.length > 0) {
      for (let idx = 0; idx < variantMediaUrls.length; idx++) {
        const rawUrl = variantMediaUrls[idx];
        if (rawUrl.startsWith("/uploads/")) {
          const promoted = await promoteLocalMediaToSupabaseIfNeeded({
            storageUrl: rawUrl,
            userId: userId || post.createdById,
            postId: post.id,
          }).catch(() => null);
          if (promoted?.url) {
            variantMediaUrls[idx] = promoted.url;
            await prisma.postVariant
              .update({ where: { id: variant.id }, data: { mediaUrls: variantMediaUrls.join(",") } })
              .catch(() => {});
          }
        }
      }
    }

    const validation = await validatePublishRequest({
      workspaceId: post.workspaceId,
      post,
      variant: { ...variant, mediaUrls: variantMediaUrls.join(",") },
      account,
      isPublishNow,
      isLiveExecution: mode === "LIVE",
    });

    if (!validation.isValid) {
      if (validation.code === "ACCOUNT_EXPIRED") {
        await markAccountExpiredAndNotify({
          accountId: account.id,
          workspaceId: post.workspaceId,
          userId: userId || post.createdById,
          platform: variant.platform,
          accountName: account.accountName || `@${account.accountHandle}`,
          reason: validation.error || "Access token expired.",
        });
      }

      await prisma.publishingAttempt.create({
        data: {
          postId: post.id,
          platform: variant.platform,
          socialAccountId:
            account.id !== "demo-account" && account.id !== "no-live-account" && account.id !== "env-instagram"
              ? account.id
              : null,
          status: "FAILED",
          errorMessage: `[SAFETY CHECK FAILED] ${validation.error}`,
          latencyMs: 0,
          isSimulated: mode === "DEMO",
        },
      });

      const preserveStatus =
        validation.code === "PUBLISH_OUTCOME_UNKNOWN" || validation.code === "PUBLISH_IN_PROGRESS";
      if (!preserveStatus) {
        await prisma.postVariant.update({
          where: { id: variant.id },
          data: { status: "FAILED", errorMessage: validation.error },
        });
      }

      const resultingStatus = variant.status === "UNKNOWN" ? "UNKNOWN" : "FAILED";
      finalVariantStatuses.push(resultingStatus);
      variantResults.push({
        variantId: variant.id,
        platform: variant.platform,
        socialAccountId:
          account.id !== "demo-account" && account.id !== "no-live-account" && account.id !== "env-instagram"
            ? account.id
            : null,
        status: resultingStatus,
        errorMessage: validation.error,
        isSimulated: mode === "DEMO",
        retryable: false,
      });
      continue;
    }

    // Live media accessibility preflight & automatic Instagram image format conversion
    let effectiveMediaUrls = [...variantMediaUrls];
    if (mode === "LIVE" && (normPlat === "INSTAGRAM" || normPlat === "FACEBOOK" || normPlat === "LINKEDIN") && variantMediaUrls.length > 0) {
      const targetUrl = variantMediaUrls[0];
      const expectedKind = isVideoMediaUrl(targetUrl) ? "video" : "image";

      if (normPlat === "INSTAGRAM" && expectedKind === "image") {
        try {
          const prepared = await prepareInstagramMediaForPublishing(
            {
              rawUrl: targetUrl,
              userId: userId || post.createdById,
              postId: post.id,
            },
            { fetchImpl },
          );
          effectiveMediaUrls = [prepared.deliveryUrl, ...variantMediaUrls.slice(1)];
        } catch (prepErr: any) {
          const errorMessage = prepErr?.message || "Instagram media preparation failed.";
          const retryable = Boolean(prepErr?.retryable);
          await prisma.publishingAttempt.create({
            data: {
              postId: post.id,
              platform: variant.platform,
              socialAccountId:
                account.id !== "demo-account" && account.id !== "no-live-account" && account.id !== "env-instagram"
                  ? account.id
                  : null,
              status: "FAILED",
              requestPayload: JSON.stringify({ mediaUrls: variantMediaUrls }),
              errorMessage: `[MEDIA CHECK FAILED] ${errorMessage}`,
              latencyMs: 0,
              isSimulated: false,
            },
          });
          await prisma.postVariant.update({
            where: { id: variant.id },
            data: { status: "FAILED", errorMessage },
          });
          finalVariantStatuses.push("FAILED");
          variantResults.push({
            variantId: variant.id,
            platform: variant.platform,
            socialAccountId: account.id,
            status: "FAILED",
            errorMessage,
            isSimulated: false,
            retryable,
          });
          continue;
        }
      } else {
        const accessibility = await validateRemoteMediaAccessibility(
          targetUrl,
          { platform: normPlat as "INSTAGRAM" | "FACEBOOK" | "LINKEDIN", expectedKind },
          fetchImpl,
        );
        if (!accessibility.accessible) {
          await prisma.publishingAttempt.create({
            data: {
              postId: post.id,
              platform: variant.platform,
              socialAccountId:
                account.id !== "demo-account" && account.id !== "no-live-account" && account.id !== "env-instagram"
                  ? account.id
                  : null,
              status: "FAILED",
              requestPayload: JSON.stringify({ mediaUrls: variantMediaUrls }),
              errorMessage: `[MEDIA CHECK FAILED] ${accessibility.error}`,
              latencyMs: 0,
              isSimulated: false,
            },
          });
          await prisma.postVariant.update({
            where: { id: variant.id },
            data: { status: "FAILED", errorMessage: accessibility.error },
          });
          finalVariantStatuses.push("FAILED");
          variantResults.push({
            variantId: variant.id,
            platform: variant.platform,
            socialAccountId: account.id,
            status: "FAILED",
            errorMessage: accessibility.error,
            isSimulated: false,
            retryable: false,
          });
          continue;
        }
      }
    }

    // Atomic claim for LIVE execution to prevent concurrent duplicate submissions
    if (mode === "LIVE") {
      const claim = await prisma.postVariant.updateMany({
        where: { id: variant.id, status: variant.status },
        data: { status: "PUBLISHING", errorMessage: null },
      });
      if (claim.count !== 1) {
        finalVariantStatuses.push("FAILED");
        variantResults.push({
          variantId: variant.id,
          platform: variant.platform,
          socialAccountId: account.id,
          status: "FAILED",
          errorMessage: "This destination is already being published. Refresh to view the current status.",
          isSimulated: false,
          retryable: false,
        });
        continue;
      }
    }

    const result: PublishResult = await publishToPlatform({
      platform: variant.platform,
      title: post.title || undefined,
      caption: variant.caption,
      hashtags: variant.hashtags || undefined,
      mediaUrls: effectiveMediaUrls,
      account,
      mode,
      userId: userId || post.createdById,
      postId: post.id,
      fetchImpl,
    });

    if (result.isSimulated) anySimulated = true;

    const attemptStatus = result.success
      ? result.isSimulated
        ? "SIMULATED"
        : "SUCCESS"
      : result.details?.outcomeUnknown
      ? "UNKNOWN"
      : "FAILED";

    const persistableAccountId =
      account.id !== "demo-account" && account.id !== "no-live-account" && account.id !== "env-instagram"
        ? account.id
        : null;

    await prisma.publishingAttempt.create({
      data: {
        postId: post.id,
        platform: variant.platform,
        socialAccountId: persistableAccountId,
        status: attemptStatus,
        requestPayload: JSON.stringify({
          caption: variant.caption,
          mediaUrls: variantMediaUrls,
          accountHandle: account.accountHandle,
        }),
        responsePayload: JSON.stringify(result.details || {}),
        externalId: result.externalId || null,
        errorMessage: result.errorMessage || null,
        latencyMs: result.latencyMs,
        isSimulated: result.isSimulated,
      },
    });

    if (result.success) {
      await prisma.postVariant.update({
        where: { id: variant.id },
        data: {
          status: "PUBLISHED",
          publishedAt: new Date(),
          externalPostId: result.externalId,
          socialAccountId: persistableAccountId || variant.socialAccountId,
          errorMessage: null,
        },
      });
      finalVariantStatuses.push("PUBLISHED");
      variantResults.push({
        variantId: variant.id,
        platform: variant.platform,
        socialAccountId: persistableAccountId,
        status: "PUBLISHED",
        externalId: result.externalId,
        isSimulated: result.isSimulated,
      });
    } else {
      if (result.details?.isTokenExpired) {
        await markAccountExpiredAndNotify({
          accountId: account.id,
          workspaceId: post.workspaceId,
          userId: userId || post.createdById,
          platform: variant.platform,
          accountName: account.accountName || `@${account.accountHandle}`,
          reason: result.errorMessage || "Access token expired or revoked.",
        });
      }

      const nextVariantStatus = result.details?.outcomeUnknown ? "UNKNOWN" : "FAILED";
      await prisma.postVariant.update({
        where: { id: variant.id },
        data: {
          status: nextVariantStatus,
          errorMessage: result.errorMessage,
        },
      });
      finalVariantStatuses.push(nextVariantStatus);
      variantResults.push({
        variantId: variant.id,
        platform: variant.platform,
        socialAccountId: persistableAccountId,
        status: nextVariantStatus,
        errorMessage: result.errorMessage,
        isSimulated: result.isSimulated,
        outcomeUnknown: Boolean(result.details?.outcomeUnknown),
        retryable: result.details?.retryable,
      });
    }
  }

  const finalPostStatus = computeAggregatePostStatus(finalVariantStatuses);
  const allSucceeded = finalPostStatus === "PUBLISHED";

  await prisma.post.update({
    where: { id: post.id },
    data: {
      status: finalPostStatus,
      publishedAt: allSucceeded ? new Date() : undefined,
    },
  });

  return {
    allSucceeded,
    anySimulated,
    finalPostStatus,
    variantResults,
  };
}
