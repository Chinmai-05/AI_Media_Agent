import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentUser, getCurrentWorkspace } from "@/lib/auth/session";
import { executePostVariants } from "@/lib/publishing/orchestrator";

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
        media: { include: { mediaAsset: true } },
        workspace: { include: { socialAccounts: { include: { credential: true } } } },
      },
    });

    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    const uncertainVariant = post.variants.find(
      (variant) => variant.status === "UNKNOWN" || variant.status === "PUBLISHING",
    );
    if (uncertainVariant) {
      return NextResponse.json(
        {
          error: `The ${uncertainVariant.platform} publishing outcome is in progress or unknown. Reconcile or verify it on ${uncertainVariant.platform} before retrying.`,
        },
        { status: 409 },
      );
    }

    const failedVariants = post.variants.filter((v) => v.status === "FAILED");
    if (failedVariants.length === 0) {
      return NextResponse.json(
        { error: "There are no failed variants eligible for retry." },
        { status: 409 },
      );
    }

    const mode = (post.mode === "LIVE" ? "LIVE" : "DEMO") as "DEMO" | "LIVE";
    const execution = await executePostVariants({
      post,
      mode,
      isPublishNow: true,
      userId: user.id,
      variantStatusesToProcess: ["FAILED"],
    });

    if (execution.allSucceeded) {
      await prisma.scheduledJob.updateMany({
        where: { postId: post.id, status: { in: ["QUEUED", "RETRYING", "FAILED"] } },
        data: { status: "COMPLETED", lockedAt: null, lastError: null },
      });
    }

    return NextResponse.json({
      success: execution.allSucceeded,
      status: execution.finalPostStatus,
      results: execution.variantResults,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Retry failed" },
      { status: 500 },
    );
  }
}
