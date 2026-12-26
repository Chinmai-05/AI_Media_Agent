import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentUser, getCurrentWorkspaceLite } from "@/lib/auth/session";
import { schedulePostJob, calculateNextAvailableSlot, parseScheduleDateTime } from "@/lib/scheduling/queue";
import { PLATFORM_LIMITS } from "@/lib/publishing";
import { resolveTargetAccountForVariant } from "@/lib/publishing/account-resolver";
import { executePostVariants } from "@/lib/publishing/orchestrator";
import { promoteLocalMediaToSupabaseIfNeeded } from "@/lib/storage";

export async function GET(request: Request) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const platform = searchParams.get("platform");
    const search = searchParams.get("search");
    const mode = searchParams.get("mode"); // DEMO | LIVE | null (ALL)
    const rawLimit = Number(searchParams.get("limit") || 60);
    const take = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 60;

    const where: any = {
      workspaceId: workspace.id,
    };

    if (status && status !== "ALL") {
      where.status = status.toUpperCase();
    }

    // Filter by mode when explicitly requested (omit to return all)
    if (mode && mode.toUpperCase() !== "ALL") {
      where.mode = mode.toUpperCase();
    }

    if (search) {
      where.OR = [
        { title: { contains: search } },
        { content: { contains: search } },
      ];
    }

    const posts = await prisma.post.findMany({
      where,
      include: {
        variants: {
          include: {
            socialAccount: {
              select: {
                id: true,
                platform: true,
                accountHandle: true,
                accountName: true,
                externalId: true,
                authProvider: true,
                status: true,
                isDemo: true,
              },
            },
          },
        },
        media: {
          include: {
            mediaAsset: {
              select: {
                id: true,
                filename: true,
                originalName: true,
                mimeType: true,
                storageUrl: true,
                storageProvider: true,
                uploadStatus: true,
              },
            },
          },
          orderBy: { position: "asc" },
        },
        attempts: {
          orderBy: { createdAt: "desc" },
          take: 5,
          select: {
            id: true,
            platform: true,
            status: true,
            externalId: true,
            errorMessage: true,
            latencyMs: true,
            isSimulated: true,
            createdAt: true,
          },
        },
        scheduledJobs: {
          take: 1,
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
      take,
    });

    // If platform filter is set, filter posts whose variants match
    const filtered =
      platform && platform !== "ALL"
        ? posts.filter((p) =>
            p.variants.some(
              (v) => v.platform.toUpperCase() === platform.toUpperCase()
            )
          )
        : posts;

    return NextResponse.json({ posts: filtered });
  } catch (err: any) {
    console.error("Fetch posts error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to fetch posts" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const [user, workspace] = await Promise.all([
      getCurrentUser(),
      getCurrentWorkspaceLite(),
    ]);
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const data = await request.json();
    const {
      title,
      content,
      platforms = ["INSTAGRAM"],
      variants = [],
      accountSelections = {},
      mediaIds = [],
      mediaUrls: rawMediaUrls = [],
      action = "DRAFT", // "DRAFT" | "SCHEDULE" | "QUEUE" | "PUBLISH_NOW"
      scheduledAt,
      requiresApproval = false,
    } = data;

    if (!content) {
      return NextResponse.json({ error: "Content is required" }, { status: 400 });
    }
    if (!Array.isArray(platforms) || platforms.length === 0 || platforms.some((item) => typeof item !== "string")) {
      return NextResponse.json({ error: "Select at least one valid target platform." }, { status: 400 });
    }
    const normalizedPlatforms = Array.from(new Set((platforms as string[]).map((item) => item.trim().toUpperCase())));
    if (normalizedPlatforms.some((item) => !Object.prototype.hasOwnProperty.call(PLATFORM_LIMITS, item))) {
      return NextResponse.json({ error: "One or more target platforms are not supported." }, { status: 400 });
    }
    if (!Array.isArray(mediaIds) || mediaIds.some((id: unknown) => typeof id !== "string")) {
      return NextResponse.json({ error: "mediaIds must be an array of media asset IDs." }, { status: 400 });
    }
    if (!Array.isArray(rawMediaUrls) || rawMediaUrls.some((u: unknown) => typeof u !== "string")) {
      return NextResponse.json({ error: "mediaUrls must be an array of URLs." }, { status: 400 });
    }
    if (!["DRAFT", "SCHEDULE", "QUEUE", "PUBLISH_NOW"].includes(action)) {
      return NextResponse.json({ error: "Unsupported post action." }, { status: 400 });
    }

    const uniqueMediaIds = Array.from(new Set((mediaIds as string[]).filter(Boolean)));

    // Fetch owned media & workspace social accounts in parallel
    const [ownedMedia, workspaceAccounts] = await Promise.all([
      uniqueMediaIds.length > 0
        ? prisma.mediaAsset.findMany({
            where: { id: { in: uniqueMediaIds }, workspaceId: workspace.id },
          })
        : Promise.resolve([]),
      prisma.socialAccount.findMany({
        where: { workspaceId: workspace.id },
        include: { credential: true },
      }),
    ]);

    if (ownedMedia.length !== uniqueMediaIds.length) {
      return NextResponse.json(
        { error: "One or more attached media assets do not belong to this workspace." },
        { status: 403 },
      );
    }

    const unreadyAsset = ownedMedia.find((m) => m.uploadStatus && m.uploadStatus !== "READY");
    if (unreadyAsset) {
      return NextResponse.json(
        {
          error:
            unreadyAsset.uploadStatus === "FAILED"
              ? `Attached media "${unreadyAsset.originalName}" failed to upload: ${unreadyAsset.uploadError || "Please re-upload."}`
              : `Attached media "${unreadyAsset.originalName}" is still uploading or processing. Wait until it is ready before publishing.`,
          code: "MEDIA_NOT_READY",
        },
        { status: 409 },
      );
    }

    // Derive post mode from workspace demoMode flag (defaults to demo-safe)
    const isDemoWorkspace = workspace.demoMode ?? true;
    const postMode = isDemoWorkspace ? "DEMO" : "LIVE";

    // In LIVE mode, promote any locally stored `/uploads/...` MediaAsset to Supabase Storage before saving
    if (postMode === "LIVE" && ownedMedia.length > 0) {
      await Promise.all(
        ownedMedia.map(async (asset) => {
          if (asset.storageUrl.startsWith("/uploads/")) {
            const promoted = await promoteLocalMediaToSupabaseIfNeeded({
              storageUrl: asset.storageUrl,
              storageKey: asset.storageKey,
              mimeType: asset.mimeType,
              originalName: asset.originalName,
              userId: user.id,
            }).catch(() => null);
            if (promoted?.url) {
              await prisma.mediaAsset.update({
                where: { id: asset.id },
                data: {
                  storageUrl: promoted.url,
                  storageKey: promoted.storageKey,
                  storageProvider: promoted.storageProvider,
                  storageBucket: promoted.storageBucket,
                  uploadStatus: "READY",
                  checksum: promoted.checksum,
                },
              });
              asset.storageUrl = promoted.url;
            }
          }
        }),
      );
    }

    const selectedAccountIdsByPlatform = new Map<string, string>();
    for (const plat of normalizedPlatforms) {
      const customVariant = Array.isArray(variants)
        ? variants.find((v: any) => v?.platform?.toUpperCase() === plat)
        : undefined;
      const requestedAccId =
        (typeof customVariant?.socialAccountId === "string" && customVariant.socialAccountId) ||
        (typeof accountSelections?.[plat] === "string" && accountSelections[plat]) ||
        null;

      if (requestedAccId && requestedAccId !== "demo-account") {
        const matched = workspaceAccounts.find((a) => a.id === requestedAccId);
        if (!matched) {
          return NextResponse.json(
            { error: `Selected ${plat} account does not belong to this workspace.` },
            { status: 403 },
          );
        }
        if (matched.platform.toUpperCase() !== plat) {
          return NextResponse.json(
            { error: `Selected account ${matched.accountName} is for ${matched.platform}, not ${plat}.` },
            { status: 400 },
          );
        }
        if (postMode === "LIVE" && matched.isDemo) {
          return NextResponse.json(
            { error: `Demo account @${matched.accountHandle} cannot be selected in Live Mode.` },
            { status: 400 },
          );
        }
        selectedAccountIdsByPlatform.set(plat, matched.id);
      } else {
        const autoAccount = resolveTargetAccountForVariant({
          mode: postMode as "DEMO" | "LIVE",
          workspaceId: workspace.id,
          workspaceSlug: workspace.slug,
          platform: plat,
          socialAccounts: workspaceAccounts,
        });
        if (autoAccount.id !== "demo-account" && autoAccount.id !== "no-live-account") {
          selectedAccountIdsByPlatform.set(plat, autoAccount.id);
        }
      }
    }

    let finalStatus = "DRAFT";
    let targetScheduledAt: Date | null = null;

    if (action === "SCHEDULE") {
      if (typeof scheduledAt !== "string" || !scheduledAt) {
        return NextResponse.json(
          { error: "scheduledAt is required when scheduling a post" },
          { status: 400 }
        );
      }
      targetScheduledAt = parseScheduleDateTime(scheduledAt, workspace.timezone);
      if (!targetScheduledAt || targetScheduledAt <= new Date()) {
        return NextResponse.json(
          { error: "Scheduled time must be in the future" },
          { status: 400 }
        );
      }
      finalStatus = requiresApproval ? "PENDING_APPROVAL" : "SCHEDULED";
    } else if (action === "QUEUE") {
      targetScheduledAt = await calculateNextAvailableSlot(workspace.id);
      finalStatus = requiresApproval ? "PENDING_APPROVAL" : "SCHEDULED";
    } else if (action === "PUBLISH_NOW") {
      finalStatus = "PUBLISHING";
    }

    const baseMediaUrlList = Array.from(
      new Set([
        ...ownedMedia.map((m) => m.storageUrl).filter(Boolean),
        ...(rawMediaUrls as string[]).map((u) => u.trim()).filter(Boolean),
      ]),
    );

    const variantCreates = normalizedPlatforms.map((plat) => {
      const customVariant = Array.isArray(variants)
        ? variants.find((v: any) => v.platform?.toUpperCase() === plat)
        : undefined;

      const caption = customVariant?.caption || content;
      const hashtags = Array.isArray(customVariant?.hashtags)
        ? customVariant.hashtags.join(" ")
        : customVariant?.hashtags || null;
      const variantMediaList =
        Array.isArray(customVariant?.mediaUrls) && customVariant.mediaUrls.length > 0
          ? customVariant.mediaUrls.map((u: string) => u.trim()).filter(Boolean)
          : typeof customVariant?.mediaUrls === "string" && customVariant.mediaUrls.trim()
          ? customVariant.mediaUrls.split(",").map((u: string) => u.trim()).filter(Boolean)
          : baseMediaUrlList;

      return {
        platform: plat,
        socialAccountId: selectedAccountIdsByPlatform.get(plat) || null,
        caption,
        hashtags,
        mediaUrls: variantMediaList.join(","),
        status: finalStatus === "PUBLISHING" ? "DRAFT" : finalStatus,
        isDemo: isDemoWorkspace,
      };
    });

    // Create post, media associations, and platform variants in a single database write
    const post = await prisma.post.create({
      data: {
        workspaceId: workspace.id,
        createdById: user.id,
        title: title || content.slice(0, 50),
        content,
        status: finalStatus,
        targetPlatforms: normalizedPlatforms.join(","),
        requiresApproval,
        scheduledAt: targetScheduledAt,
        isDemo: isDemoWorkspace,
        mode: postMode,
        media: {
          create: uniqueMediaIds.map((id: string, index: number) => ({
            mediaAssetId: id,
            position: index,
          })),
        },
        variants: {
          create: variantCreates,
        },
      },
      include: {
        variants: true,
        media: { include: { mediaAsset: true } },
      },
    });

    // Increment usage count on attached media assets without blocking response unnecessarily
    const postSideEffects: Promise<any>[] = [];
    if (uniqueMediaIds.length > 0) {
      postSideEffects.push(
        prisma.mediaAsset
          .updateMany({
            where: { id: { in: uniqueMediaIds }, workspaceId: workspace.id },
            data: { usageCount: { increment: 1 } },
          })
          .catch(() => {}),
      );
    }

    // If scheduling or queueing, create background job
    if (
      targetScheduledAt &&
      (finalStatus === "SCHEDULED" || finalStatus === "PENDING_APPROVAL")
    ) {
      const primaryTargetAccountId =
        normalizedPlatforms.length === 1 ? selectedAccountIdsByPlatform.get(normalizedPlatforms[0]) || null : null;
      postSideEffects.push(
        schedulePostJob(
          post.id,
          targetScheduledAt,
          postMode,
          workspace.timezone,
          normalizedPlatforms.join(","),
          primaryTargetAccountId,
        ),
      );
    }

    let publishResults: any[] | undefined = undefined;
    let publishStatus: string | undefined = undefined;

    // If Publish Now was clicked, execute publishing immediately without re-querying DB
    if (action === "PUBLISH_NOW") {
      const execution = await executePostVariants({
        post: {
          ...post,
          workspace: {
            ...workspace,
            socialAccounts: workspaceAccounts,
          },
        },
        mode: postMode as "DEMO" | "LIVE",
        isPublishNow: true,
        userId: user.id,
      });

      publishResults = execution.variantResults;
      publishStatus = execution.finalPostStatus;
      finalStatus = execution.finalPostStatus;

      postSideEffects.push(
        prisma.notification.create({
          data: {
            workspaceId: workspace.id,
            userId: user.id,
            type: execution.allSucceeded ? "PUBLISH_SUCCESS" : "PUBLISH_FAILED",
            title: execution.allSucceeded
              ? execution.anySimulated
                ? "Post Published (Demo Mode)"
                : "Post Published Successfully"
              : execution.finalPostStatus === "PARTIALLY_PUBLISHED"
              ? "Post Partially Published"
              : "Post Publishing Failed",
            message: execution.allSucceeded
              ? `Delivered to ${post.targetPlatforms}.`
              : execution.finalPostStatus === "PARTIALLY_PUBLISHED"
              ? "Some selected destinations succeeded while others failed. Inspect publishing history for details."
              : "One or more platform publishing attempts encountered an issue.",
            link: `/dashboard/posts/${post.id}`,
          },
        }),
      );
    }

    postSideEffects.push(
      prisma.activityLog.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
          action: action === "PUBLISH_NOW" ? "POST_PUBLISHED" : "POST_CREATED",
          objectType: "Post",
          objectId: post.id,
          description: `Created post "${post.title}" [Status: ${finalStatus}] [Mode: ${postMode}]`,
        },
      }),
    );

    await Promise.all(postSideEffects);

    const finalPost = await prisma.post.findUnique({
      where: { id: post.id },
      include: { variants: true, attempts: true, scheduledJobs: true },
    });

    return NextResponse.json({
      success: action === "PUBLISH_NOW" ? publishStatus === "PUBLISHED" : true,
      status: publishStatus || finalStatus,
      results: publishResults,
      post: finalPost || post,
    });
  } catch (err: any) {
    console.error("Create post error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to create post" },
      { status: 500 }
    );
  }
}
