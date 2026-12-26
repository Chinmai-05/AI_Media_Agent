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
    const days = parseInt(searchParams.get("days") || "14", 10);
    const platform = searchParams.get("platform") || "ALL";

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    // Run independent queries in parallel to eliminate waterfall latency
    const [snapshots, totalPosts, publishedPosts, scheduledPosts, failedPosts, topPosts] = await Promise.all([
      prisma.analyticsSnapshot.findMany({
        where: {
          workspaceId: workspace.id,
          date: { gte: startDate },
          platform: platform.toUpperCase(),
        },
        orderBy: { date: "asc" },
      }),
      prisma.post.count({ where: { workspaceId: workspace.id } }),
      prisma.post.count({ where: { workspaceId: workspace.id, status: "PUBLISHED" } }),
      prisma.post.count({ where: { workspaceId: workspace.id, status: "SCHEDULED" } }),
      prisma.post.count({ where: { workspaceId: workspace.id, status: "FAILED" } }),
      prisma.post.findMany({
        where: { workspaceId: workspace.id, status: "PUBLISHED" },
        include: {
          variants: true,
          media: { include: { mediaAsset: true } },
        },
        take: 4,
        orderBy: { createdAt: "desc" },
      }),
    ]);

    // Aggregate summary numbers
    const totalImpressions = snapshots.reduce((acc, s) => acc + s.impressions, 0);
    const totalReach = snapshots.reduce((acc, s) => acc + s.reach, 0);
    const totalEngagements = snapshots.reduce((acc, s) => acc + s.engagements, 0);
    const totalLikes = snapshots.reduce((acc, s) => acc + s.likes, 0);
    const totalComments = snapshots.reduce((acc, s) => acc + s.comments, 0);
    const totalShares = snapshots.reduce((acc, s) => acc + s.shares, 0);
    const totalClicks = snapshots.reduce((acc, s) => acc + s.clicks, 0);

    const engagementRate = totalReach > 0 ? ((totalEngagements / totalReach) * 100).toFixed(2) : "0.00";

    // Format chart timeline
    const timeline = snapshots.map((s) => ({
      date: new Date(s.date).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      impressions: s.impressions,
      reach: s.reach,
      engagements: s.engagements,
      likes: s.likes,
      comments: s.comments,
      clicks: s.clicks,
    }));

    // Platform distribution
    const platformBreakdown = [
      { name: "Instagram", value: 45, color: "#E1306C" },
      { name: "Facebook", value: 25, color: "#1877F2" },
      { name: "LinkedIn", value: 18, color: "#0A66C2" },
      { name: "X (Twitter)", value: 12, color: "#000000" },
    ];

    return NextResponse.json({
      summary: {
        totalImpressions,
        totalReach,
        totalEngagements,
        engagementRate: `${engagementRate}%`,
        totalLikes,
        totalComments,
        totalShares,
        totalClicks,
        totalPosts,
        publishedPosts,
        scheduledPosts,
        failedPosts,
        publishingSuccessRate:
          publishedPosts + failedPosts > 0
            ? `${Math.round((publishedPosts / (publishedPosts + failedPosts)) * 100)}%`
            : "100%",
      },
      timeline,
      platformBreakdown,
      topPosts,
      isDemo: true,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch analytics" },
      { status: 500 }
    );
  }
}
