import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import { schedulePostJob, calculateNextAvailableSlot } from "@/lib/scheduling/queue";
import { publishToPlatform, validatePublishRequest } from "@/lib/publishing";

export async function GET(request: Request) {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const platform = searchParams.get("platform");
    const search = searchParams.get("search");
    const mode = searchParams.get("mode"); // DEMO | LIVE | null (ALL)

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
        variants: true,
        media: {
          include: {
            mediaAsset: true,
          },
          orderBy: { position: "asc" },
        },
        attempts: {
          orderBy: { createdAt: "desc" },
          take: 5,
        },
        scheduledJobs: {
          take: 1,
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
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
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const data = await request.json();
    const {
      title,
      content,
      platforms = ["INSTAGRAM"],
      variants = [],
      mediaIds = [],
      action = "DRAFT", // "DRAFT" | "SCHEDULE" | "QUEUE" | "PUBLISH_NOW"
      scheduledAt,
      requiresApproval = false,
    } = data;

    if (!content) {
      return NextResponse.json({ error: "Content is required" }, { status: 400 });
    }

    // Derive post mode from workspace demoMode flag (defaults to demo-safe)
    const isDemoWorkspace = workspace.demoMode ?? true;
    const postMode = isDemoWorkspace ? "DEMO" : "LIVE";

    let finalStatus = "DRAFT";
    let targetScheduledAt: Date | null = null;

    if (action === "SCHEDULE") {
      if (!scheduledAt) {
        return NextResponse.json(
          { error: "scheduledAt is required when scheduling a post" },
          { status: 400 }
        );
      }
      targetScheduledAt = new Date(scheduledAt);
      if (targetScheduledAt <= new Date()) {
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

    // Create post record
    const post = await prisma.post.create({
      data: {
        workspaceId: workspace.id,
        createdById: user.id,
        title: title || content.slice(0, 50),
        content,
        status: finalStatus,
        targetPlatforms: platforms.join(","),
        requiresApproval,
        scheduledAt: targetScheduledAt,
        isDemo: isDemoWorkspace,
        mode: postMode,
        media: {
          create: mediaIds.map((id: string, index: number) => ({
            mediaAssetId: id,
            position: index,
          })),
        },
      },
      include: {
        media: { include: { mediaAsset: true } },
      },
    });

    // Create platform variants
    for (const plat of platforms) {
      const customVariant = variants.find(
        (v: any) => v.platform?.toUpperCase() === plat.toUpperCase()
      );

      const caption = customVariant?.caption || content;
      const hashtags = customVariant?.hashtags || null;
      const mediaUrls = post.media.map((m) => m.mediaAsset.storageUrl).join(",");

      // Find matching social account if available
      const matchingAccount = workspace.socialAccounts?.find(
        (acc: any) => acc.platform.toUpperCase() === plat.toUpperCase()
      );

      await prisma.postVariant.create({
        data: {
          postId: post.id,
          platform: plat.toUpperCase(),
          socialAccountId: matchingAccount?.id || null,
          caption,
          hashtags,
          mediaUrls,
          status: finalStatus === "PUBLISHING" ? "DRAFT" : finalStatus,
          isDemo: isDemoWorkspace,
        },
      });
    }

    // If scheduling or queueing, create background job
    if (
      targetScheduledAt &&
      (finalStatus === "SCHEDULED" || finalStatus === "PENDING_APPROVAL")
    ) {
      await schedulePostJob(post.id, targetScheduledAt, postMode);
    }

    // If Publish Now was clicked, execute publishing immediately
    if (action === "PUBLISH_NOW") {
      const refreshedPost = await prisma.post.findUnique({
        where: { id: post.id },
        include: {
          variants: true,
          media: { include: { mediaAsset: true } },
          workspace: { include: { socialAccounts: { include: { credential: true } } } },
        },
      });

      if (refreshedPost) {
        let allSucceeded = true;
        let anySimulated = false;
        const mediaUrls = refreshedPost.media.map((m) => m.mediaAsset.storageUrl);

        for (const variant of refreshedPost.variants) {
          const account = refreshedPost.workspace.socialAccounts.find(
            (a) => a.platform.toUpperCase() === variant.platform.toUpperCase()
          ) || {
            id: "demo-account",
            workspaceId: workspace.id,
            platform: variant.platform,
            accountHandle: `${workspace.slug}_${variant.platform.toLowerCase()}`,
            isDemo: true,
            status: "CONNECTED",
            credential: null,
          };

          const validation = await validatePublishRequest({
            workspaceId: workspace.id,
            post: refreshedPost,
            variant,
            account,
            isPublishNow: true,
            isLiveExecution: postMode === "LIVE",
          });

          if (!validation.isValid) {
            allSucceeded = false;
            await prisma.publishingAttempt.create({
              data: {
                postId: post.id,
                platform: variant.platform,
                status: "FAILED",
                errorMessage: `[SAFETY CHECK FAILED] ${validation.error}`,
                latencyMs: 0,
                isSimulated: postMode === "DEMO",
              },
            });
            await prisma.postVariant.update({
              where: { id: variant.id },
              data: {
                status: "FAILED",
                errorMessage: validation.error,
              },
            });
            continue;
          }

          const result = await publishToPlatform({
            platform: variant.platform,
            caption: variant.caption,
            hashtags: variant.hashtags || undefined,
            mediaUrls,
            account,
            mode: postMode as "DEMO" | "LIVE",
          });

          if (result.isSimulated) anySimulated = true;

          await prisma.publishingAttempt.create({
            data: {
              postId: post.id,
              platform: variant.platform,
              status: result.success
                ? result.isSimulated
                  ? "SIMULATED"
                  : "SUCCESS"
                : "FAILED",
              requestPayload: JSON.stringify({ caption: variant.caption, mediaUrls }),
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
              },
            });
          } else {
            allSucceeded = false;
            await prisma.postVariant.update({
              where: { id: variant.id },
              data: {
                status: "FAILED",
                errorMessage: result.errorMessage,
              },
            });
          }
        }

        const finalPostStatus = allSucceeded ? "PUBLISHED" : "FAILED";
        await prisma.post.update({
          where: { id: post.id },
          data: {
            status: finalPostStatus,
            publishedAt: allSucceeded ? new Date() : null,
          },
        });

        await prisma.notification.create({
          data: {
            workspaceId: workspace.id,
            userId: user.id,
            type: allSucceeded ? "PUBLISH_SUCCESS" : "PUBLISH_FAILED",
            title: allSucceeded
              ? anySimulated
                ? "Post Published (Demo Mode)"
                : "Post Published Successfully"
              : "Post Publishing Failed",
            message: allSucceeded
              ? `Delivered to ${post.targetPlatforms}.`
              : "One or more platform publishing attempts encountered an issue.",
            link: `/dashboard/posts/${post.id}`,
          },
        });
      }
    }

    // Log Activity
    await prisma.activityLog.create({
      data: {
        workspaceId: workspace.id,
        userId: user.id,
        action: action === "PUBLISH_NOW" ? "POST_PUBLISHED" : "POST_CREATED",
        objectType: "Post",
        objectId: post.id,
        description: `Created post "${post.title}" [Status: ${finalStatus}] [Mode: ${postMode}]`,
      },
    });

    return NextResponse.json({ success: true, post });
  } catch (err: any) {
    console.error("Create post error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to create post" },
      { status: 500 }
    );
  }
}
