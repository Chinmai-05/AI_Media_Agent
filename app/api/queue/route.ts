import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentWorkspaceLite } from "@/lib/auth/session";
import { calculateNextAvailableSlot } from "@/lib/scheduling/queue";

export async function GET() {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const [queuedJobs, nextSlot] = await Promise.all([
      prisma.scheduledJob.findMany({
        where: {
          status: { in: ["QUEUED", "PROCESSING", "RETRYING"] },
          post: { workspaceId: workspace.id },
        },
        include: {
          post: {
            include: {
              variants: true,
              media: { include: { mediaAsset: true } },
            },
          },
        },
        orderBy: { runAt: "asc" },
      }),
      calculateNextAvailableSlot(workspace.id),
    ]);

    return NextResponse.json({
      queuePaused: workspace.queuePaused,
      preferredDays: workspace.preferredDays.split(","),
      preferredTimeSlots: workspace.preferredTimeSlots.split(","),
      maxPostsPerDay: workspace.maxPostsPerDay,
      timezone: workspace.timezone,
      nextAvailableSlot: nextSlot,
      queuedJobs,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch queue data" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { queuePaused, preferredDays, preferredTimeSlots, maxPostsPerDay } =
      await request.json();

    const updated = await prisma.workspace.update({
      where: { id: workspace.id },
      data: {
        queuePaused: queuePaused !== undefined ? queuePaused : undefined,
        preferredDays: preferredDays ? preferredDays.join(",") : undefined,
        preferredTimeSlots: preferredTimeSlots
          ? preferredTimeSlots.join(",")
          : undefined,
        maxPostsPerDay: maxPostsPerDay !== undefined ? maxPostsPerDay : undefined,
      },
    });

    return NextResponse.json({ success: true, workspace: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update queue settings" },
      { status: 500 }
    );
  }
}
