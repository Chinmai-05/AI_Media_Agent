import { NextResponse } from "next/server";
import { getCurrentWorkspaceLite } from "@/lib/auth/session";
import prisma from "@/lib/db/prisma";

export async function GET() {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ demoMode: workspace.demoMode, workspaceId: workspace.id });
  } catch (error) {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { demoMode } = body as { demoMode: boolean };

    if (typeof demoMode !== "boolean") {
      return NextResponse.json({ error: "Invalid demoMode value" }, { status: 400 });
    }

    const updated = await prisma.workspace.update({
      where: { id: workspace.id },
      data: { demoMode },
    });

    return NextResponse.json({ success: true, demoMode: updated.demoMode });
  } catch (error) {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
