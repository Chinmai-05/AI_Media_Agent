import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentWorkspaceLite } from "@/lib/auth/session";
import { cancelPostJob } from "@/lib/scheduling/queue";

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const post = await prisma.post.findFirst({
      where: {
        id: params.id,
        workspaceId: workspace.id,
      },
      include: {
        variants: {
          include: { socialAccount: true },
        },
        media: {
          include: { mediaAsset: true },
          orderBy: { position: "asc" },
        },
        attempts: {
          orderBy: { createdAt: "desc" },
        },
        scheduledJobs: {
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    return NextResponse.json({ post });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch post" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const data = await request.json();
    const { title, content, status } = data;

    const existing = await prisma.post.findFirst({
      where: { id: params.id, workspaceId: workspace.id },
      include: { variants: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    const variantOps: Promise<any>[] = [];
    if (Array.isArray(data.variants)) {
      for (const v of data.variants) {
        const platform = v.platform?.toUpperCase();
        if (!platform) continue;
        const existingVariant = existing.variants.find((ev) => ev.platform.toUpperCase() === platform);
        const formattedHashtags = v.hashtags
          ? Array.isArray(v.hashtags)
            ? v.hashtags.join(" ")
            : v.hashtags
          : existingVariant?.hashtags ?? null;
        if (existingVariant) {
          variantOps.push(
            prisma.postVariant.update({
              where: { id: existingVariant.id },
              data: {
                caption: v.caption !== undefined ? v.caption : existingVariant.caption,
                hashtags: formattedHashtags,
              },
            }),
          );
        } else {
          variantOps.push(
            prisma.postVariant.create({
              data: {
                postId: params.id,
                platform,
                caption: v.caption || content || existing.content,
                hashtags: formattedHashtags,
                status: existing.status,
                isDemo: existing.isDemo,
              },
            }),
          );
        }
      }
    }

    const [updated] = await Promise.all([
      prisma.post.update({
        where: { id: params.id },
        data: {
          title: title !== undefined ? title : undefined,
          content: content !== undefined ? content : undefined,
          status: status !== undefined ? status : undefined,
        },
      }),
      ...variantOps,
    ]);

    return NextResponse.json({ success: true, post: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update post" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const post = await prisma.post.findFirst({
      where: { id: params.id, workspaceId: workspace.id },
    });

    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    // Cancel any queued jobs
    await cancelPostJob(params.id);

    // Delete post and cascades
    await prisma.post.delete({
      where: { id: params.id },
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to delete post" },
      { status: 500 }
    );
  }
}
