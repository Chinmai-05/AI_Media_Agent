import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { schedulePostJob, parseScheduleDateTime } from "@/lib/scheduling/queue";

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { scheduledAt } = await request.json();
    if (!scheduledAt) {
      return NextResponse.json({ error: "scheduledAt is required" }, { status: 400 });
    }

    const newDate = typeof scheduledAt === "string"
      ? parseScheduleDateTime(scheduledAt, workspace.timezone)
      : null;
    if (!newDate || newDate <= new Date()) {
      return NextResponse.json(
        { error: "New schedule time must be in the future" },
        { status: 400 }
      );
    }

    const post = await prisma.post.findFirst({
      where: { id: params.id, workspaceId: workspace.id },
    });

    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    // Update post record
    const updatedPost = await prisma.post.update({
      where: { id: params.id },
      data: {
        scheduledAt: newDate,
        status: post.requiresApproval ? "PENDING_APPROVAL" : "SCHEDULED",
      },
    });

    // Update variants
    await prisma.postVariant.updateMany({
      where: { postId: params.id },
      data: { status: "SCHEDULED" },
    });

    // Update background job
    await schedulePostJob(params.id, newDate, post.mode, workspace.timezone);

    // Activity log
    await prisma.activityLog.create({
      data: {
        workspaceId: workspace.id,
        action: "POST_SCHEDULED",
        objectType: "Post",
        objectId: post.id,
        description: `Rescheduled post "${post.title}" to ${newDate.toISOString()}`,
      },
    });

    return NextResponse.json({ success: true, post: updatedPost });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to reschedule post" },
      { status: 500 }
    );
  }
}
