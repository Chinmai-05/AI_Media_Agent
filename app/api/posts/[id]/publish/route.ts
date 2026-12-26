import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentWorkspaceLite, getCurrentUser } from "@/lib/auth/session";
import { executePostVariants } from "@/lib/publishing/orchestrator";

export async function POST(
  _request: Request,
  { params }: { params: { id: string } },
) {
  try {
    const [user, workspace] = await Promise.all([
      getCurrentUser(),
      getCurrentWorkspaceLite(),
    ]);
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

    const isWorkspaceDemoMode = post.workspace?.demoMode ?? workspace.demoMode ?? true;
    const effectiveMode = (post.mode || (isWorkspaceDemoMode ? "DEMO" : "LIVE")) as "DEMO" | "LIVE";

    const execution = await executePostVariants({
      post,
      mode: effectiveMode,
      isPublishNow: true,
      userId: user.id,
    });

    if (execution.allSucceeded) {
      await prisma.scheduledJob.updateMany({
        where: { postId: post.id, status: { in: ["QUEUED", "RETRYING", "FAILED"] } },
        data: { status: "COMPLETED", lockedAt: null, lastError: null },
      });
    }

    return NextResponse.json({
      success: execution.allSucceeded,
      isSimulated: execution.anySimulated,
      status: execution.finalPostStatus,
      mode: effectiveMode,
      results: execution.variantResults,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Publishing operation failed" },
      { status: 500 },
    );
  }
}
