import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentWorkspace, getCurrentUser } from "@/lib/auth/session";

export async function GET() {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const fullWorkspace = await prisma.workspace.findUnique({
      where: { id: workspace.id },
      include: {
        businessProfile: true,
        brandKit: true,
        members: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                avatarUrl: true,
              },
            },
          },
        },
      },
    });

    return NextResponse.json({ workspace: fullWorkspace });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch workspace" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspace();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { name, timezone, currency, requireApproval, demoMode } = body;

    const updated = await prisma.workspace.update({
      where: { id: workspace.id },
      data: {
        name: name !== undefined ? name : undefined,
        timezone: timezone !== undefined ? timezone : undefined,
        currency: currency !== undefined ? currency : undefined,
        requireApproval: requireApproval !== undefined ? requireApproval : undefined,
        demoMode: demoMode !== undefined ? demoMode : undefined,
      },
    });

    return NextResponse.json({ success: true, workspace: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update workspace" },
      { status: 500 }
    );
  }
}
