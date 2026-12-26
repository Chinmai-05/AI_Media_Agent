import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentWorkspaceLite } from "@/lib/auth/session";

export async function GET(request: Request) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const start = searchParams.get("start");
    const end = searchParams.get("end");
    const platform = searchParams.get("platform");
    const status = searchParams.get("status");

    const where: any = {
      workspaceId: workspace.id,
    };

    if (start && end) {
      where.scheduledAt = {
        gte: new Date(start),
        lte: new Date(end),
      };
    } else {
      // Default: fetch all posts that have scheduledAt or publishedAt
      where.OR = [
        { scheduledAt: { not: null } },
        { publishedAt: { not: null } },
      ];
    }

    if (status && status !== "ALL") {
      where.status = status.toUpperCase();
    }

    const posts = await prisma.post.findMany({
      where,
      include: {
        variants: true,
        media: {
          include: { mediaAsset: true },
          orderBy: { position: "asc" },
        },
      },
      orderBy: { scheduledAt: "asc" },
    });

    const filtered = platform && platform !== "ALL"
      ? posts.filter((p) =>
          p.variants.some((v) => v.platform.toUpperCase() === platform.toUpperCase())
        )
      : posts;

    return NextResponse.json({ posts: filtered });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch calendar events" },
      { status: 500 }
    );
  }
}
