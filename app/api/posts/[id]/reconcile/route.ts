import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import { resolveAccessToken } from "@/lib/publishing/credentials";
import {
  computeAggregatePostStatus,
  resolveTargetAccountForVariant,
} from "@/lib/publishing/account-resolver";
import { reconcileInstagramPublication, type InstagramAuthProvider } from "@/lib/publishing/instagram";
import { reconcileFacebookPagePublication } from "@/lib/publishing/facebook";

/**
 * POST /api/posts/[id]/reconcile
 * Reconciles variants in UNKNOWN state by querying the real Meta Graph API
 * instead of blindly retrying and risking duplicate posts.
 */
export async function POST(
  _request: Request,
  { params }: { params: { id: string } },
) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const post = await prisma.post.findFirst({
      where: { id: params.id, workspaceId: workspace.id },
      include: {
        variants: true,
        attempts: { orderBy: { createdAt: "desc" } },
        workspace: { include: { socialAccounts: { include: { credential: true } } } },
      },
    });

    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    const unknownVariants = post.variants.filter((v) => v.status === "UNKNOWN");
    if (unknownVariants.length === 0) {
      return NextResponse.json(
        { error: "This post has no destinations with an unknown publishing outcome." },
        { status: 400 },
      );
    }

    const reconciledResults: Array<{
      variantId: string;
      platform: string;
      outcome: "PUBLISHED" | "FAILED" | "UNKNOWN";
      externalId?: string;
      reason?: string;
    }> = [];

    for (const variant of unknownVariants) {
      const account = resolveTargetAccountForVariant({
        mode: "LIVE",
        workspaceId: post.workspaceId,
        workspaceSlug: post.workspace.slug,
        platform: variant.platform,
        socialAccountId: variant.socialAccountId,
        socialAccounts: post.workspace.socialAccounts,
      });

      const token = resolveAccessToken(account.credential);
      if (!token || !account.externalId) {
        reconciledResults.push({
          variantId: variant.id,
          platform: variant.platform,
          outcome: "UNKNOWN",
          reason: `Cannot reconcile ${variant.platform} automatically because account credentials or ID are missing.`,
        });
        continue;
      }

      const lastAttempt = post.attempts.find((a) => a.platform.toUpperCase() === variant.platform.toUpperCase());
      let containerId: string | undefined;
      if (lastAttempt?.responsePayload) {
        try {
          const parsed = JSON.parse(lastAttempt.responsePayload);
          if (typeof parsed?.containerId === "string") containerId = parsed.containerId;
        } catch {}
      }

      const normPlat = variant.platform.toUpperCase();
      if (normPlat === "INSTAGRAM") {
        const expectedCaption = [variant.caption, variant.hashtags].filter(Boolean).join("\n\n");
        const rec = await reconcileInstagramPublication({
          accessToken: token,
          instagramUserId: account.externalId,
          expectedCaption,
          containerId,
          sinceTimestampMs: lastAttempt ? new Date(lastAttempt.createdAt).getTime() : undefined,
          authProvider: (account.authProvider || account.credential?.authProvider || undefined) as
            | InstagramAuthProvider
            | undefined,
        });

        if (rec.outcome === "PUBLISHED") {
          await prisma.postVariant.update({
            where: { id: variant.id },
            data: {
              status: "PUBLISHED",
              externalPostId: rec.externalId,
              publishedAt: new Date(),
              errorMessage: null,
            },
          });
          await prisma.publishingAttempt.create({
            data: {
              postId: post.id,
              platform: variant.platform,
              socialAccountId: account.id,
              status: "SUCCESS",
              externalId: rec.externalId,
              responsePayload: JSON.stringify({ reconciled: true, permalink: rec.permalink }),
              latencyMs: 0,
              isSimulated: false,
            },
          });
        } else if (rec.outcome === "FAILED") {
          await prisma.postVariant.update({
            where: { id: variant.id },
            data: {
              status: "FAILED",
              errorMessage: rec.reason,
            },
          });
        }
        reconciledResults.push({
          variantId: variant.id,
          platform: variant.platform,
          ...rec,
        });
      } else if (normPlat === "FACEBOOK") {
        const rec = await reconcileFacebookPagePublication({
          pageAccessToken: token,
          pageId: account.externalId,
          expectedMessage: variant.caption,
          sinceTimestampMs: lastAttempt ? new Date(lastAttempt.createdAt).getTime() : undefined,
        });

        if (rec.outcome === "PUBLISHED") {
          await prisma.postVariant.update({
            where: { id: variant.id },
            data: {
              status: "PUBLISHED",
              externalPostId: rec.externalId,
              publishedAt: new Date(),
              errorMessage: null,
            },
          });
          await prisma.publishingAttempt.create({
            data: {
              postId: post.id,
              platform: variant.platform,
              socialAccountId: account.id,
              status: "SUCCESS",
              externalId: rec.externalId,
              responsePayload: JSON.stringify({ reconciled: true, permalink: rec.permalink }),
              latencyMs: 0,
              isSimulated: false,
            },
          });
        } else if (rec.outcome === "FAILED") {
          await prisma.postVariant.update({
            where: { id: variant.id },
            data: {
              status: "FAILED",
              errorMessage: rec.reason,
            },
          });
        }
        reconciledResults.push({
          variantId: variant.id,
          platform: variant.platform,
          ...rec,
        });
      } else {
        reconciledResults.push({
          variantId: variant.id,
          platform: variant.platform,
          outcome: "UNKNOWN",
          reason: `Automatic reconciliation is not supported for ${normPlat}.`,
        });
      }
    }

    const refreshedVariants = await prisma.postVariant.findMany({ where: { postId: post.id } });
    const nextPostStatus = computeAggregatePostStatus(refreshedVariants.map((v) => v.status));
    await prisma.post.update({
      where: { id: post.id },
      data: {
        status: nextPostStatus,
        publishedAt: nextPostStatus === "PUBLISHED" ? new Date() : undefined,
      },
    });

    if (nextPostStatus === "PUBLISHED") {
      await prisma.scheduledJob.updateMany({
        where: { postId: post.id, status: { in: ["FAILED", "RETRYING", "QUEUED"] } },
        data: { status: "COMPLETED", lockedAt: null, lastError: null },
      });
    }

    return NextResponse.json({
      success: true,
      postStatus: nextPostStatus,
      results: reconciledResults,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to reconcile publishing outcome" },
      { status: 500 },
    );
  }
}

