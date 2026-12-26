"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Wand2,
  Calendar,
  Layers,
  Clock,
  Share2,
  BarChart3,
  CheckCircle2,
  AlertCircle,
  FileText,
  PlusCircle,
  ArrowRight,
  TrendingUp,
  Image as ImageIcon,
  Sparkles,
  Zap,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

export default function DashboardOverviewPage() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalPosts: 0,
    publishedPosts: 0,
    scheduledPosts: 0,
    draftPosts: 0,
    failedPosts: 0,
    connectedAccounts: 0,
  });
  const [upcomingPosts, setUpcomingPosts] = useState<any[]>([]);
  const [timelineData, setTimelineData] = useState<any[]>([]);
  const [workspace, setWorkspace] = useState<any>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadDashboardData(controller.signal);
    return () => controller.abort();
  }, []);

  const loadDashboardData = async (signal?: AbortSignal) => {
    try {
      setLoading(true);
      // Fetch posts (bounded), accounts, analytics, and workspace info in parallel
      const [postsRes, accountsRes, analyticsRes, wsRes] = await Promise.all([
        fetch("/api/posts?limit=30", { signal }),
        fetch("/api/accounts", { signal }),
        fetch("/api/analytics?days=14", { signal }),
        fetch("/api/workspaces", { signal }),
      ]);

      if (postsRes.ok) {
        const postsData = await postsRes.json();
        const all = postsData.posts || [];
        setStats((prev) => ({
          ...prev,
          totalPosts: all.length,
          publishedPosts: all.filter((p: any) => p.status === "PUBLISHED" && p.mode === "LIVE" && !p.isDemo).length,
          scheduledPosts: all.filter((p: any) => p.status === "SCHEDULED").length,
          draftPosts: all.filter((p: any) => p.status === "DRAFT").length,
          failedPosts: all.filter((p: any) => p.status === "FAILED").length,
        }));

        // Filter upcoming scheduled posts
        const upcoming = all
          .filter((p: any) => p.status === "SCHEDULED" && p.scheduledAt)
          .sort((a: any, b: any) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())
          .slice(0, 3);
        setUpcomingPosts(upcoming);
      }

      if (accountsRes.ok) {
        const accData = await accountsRes.json();
        setStats((prev) => ({
          ...prev,
          connectedAccounts: (accData.accounts || []).filter((a: any) => a.status === "CONNECTED").length,
        }));
      }

      if (analyticsRes.ok) {
        const analData = await analyticsRes.json();
        setTimelineData(analData.timeline || []);
      }

      if (wsRes.ok) {
        const wsData = await wsRes.json();
        setWorkspace(wsData.workspace);
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        console.error("Dashboard overview load error:", e);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Workspace Hero Banner */}
      <div className="p-6 rounded-2xl border border-border bg-gradient-to-r from-card via-card to-primary/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Active Workspace: {workspace?.name || "My Workspace"}
          </div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            Social Media Command Center
          </h1>
          <p className="text-xs text-muted-foreground">
            {workspace?.businessProfile?.industry || "General"} • {workspace?.timezone || "Asia/Kolkata"}
          </p>
        </div>

        {/* Quick Actions Cluster */}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/ai-studio"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all shadow-sm"
          >
            <Wand2 className="w-3.5 h-3.5" />
            Generate Post
          </Link>
          <Link
            href="/dashboard/ai-studio/images"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-all"
          >
            <ImageIcon className="w-3.5 h-3.5 text-indigo-500" />
            Create Image
          </Link>
          <Link
            href="/dashboard/calendar"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-all"
          >
            <Calendar className="w-3.5 h-3.5 text-emerald-500" />
            Open Calendar
          </Link>
        </div>
      </div>

      {/* Primary KPI Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="p-4 rounded-xl border border-border bg-card space-y-1">
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Total Posts</span>
            <Layers className="w-3.5 h-3.5 text-muted-foreground" />
          </div>
          <div className="text-2xl font-black text-foreground">{stats.totalPosts}</div>
          <div className="text-[10px] text-muted-foreground">Across all channels</div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card space-y-1">
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Published</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-emerald-500">{stats.publishedPosts}</div>
          <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">100% delivered</div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card space-y-1">
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Scheduled</span>
            <Clock className="w-3.5 h-3.5 text-indigo-500" />
          </div>
          <div className="text-2xl font-black text-indigo-500">{stats.scheduledPosts}</div>
          <div className="text-[10px] text-muted-foreground">In publishing queue</div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card space-y-1">
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Drafts</span>
            <FileText className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-amber-500">{stats.draftPosts}</div>
          <div className="text-[10px] text-muted-foreground">Work in progress</div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card space-y-1">
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Failed</span>
            <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
          </div>
          <div className="text-2xl font-black text-rose-500">{stats.failedPosts}</div>
          <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
            {stats.failedPosts > 0 ? "Retry available" : "Zero errors"}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card space-y-1">
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Accounts</span>
            <Share2 className="w-3.5 h-3.5 text-pink-500" />
          </div>
          <div className="text-2xl font-black text-pink-500">{stats.connectedAccounts}</div>
          <div className="text-[10px] text-muted-foreground">Meta, X, LinkedIn</div>
        </div>
      </div>

      {/* Main Grid: Publishing Trend Chart + Upcoming Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* 2 Cols: Reach & Impressions Timeline Chart */}
        <div className="lg:col-span-2 p-6 rounded-2xl border border-border bg-card space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-primary" />
                Audience Impressions & Engagement Trend
              </h2>
              <p className="text-xs text-muted-foreground">
                Aggregated daily metrics across connected channels
              </p>
            </div>
            <Link
              href="/dashboard/analytics"
              className="text-xs text-primary font-semibold hover:underline flex items-center gap-1"
            >
              Full Analytics <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="h-64 w-full pt-4">
            {timelineData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timelineData}>
                  <defs>
                    <linearGradient id="colorImpressions" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="colorReach" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "rgba(24, 24, 27, 0.9)",
                      borderRadius: "0.75rem",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="impressions"
                    stroke="#6366f1"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorImpressions)"
                    name="Impressions"
                  />
                  <Area
                    type="monotone"
                    dataKey="reach"
                    stroke="#10b981"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorReach)"
                    name="Reach"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                Loading performance series...
              </div>
            )}
          </div>
        </div>

        {/* 1 Col: Upcoming Scheduled Posts Queue */}
        <div className="p-6 rounded-2xl border border-border bg-card space-y-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-500" />
                Upcoming Queue
              </h2>
              <Link
                href="/dashboard/queue"
                className="text-xs text-primary font-semibold hover:underline"
              >
                View all
              </Link>
            </div>

            <div className="space-y-3">
              {upcomingPosts.length === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-border text-center space-y-2">
                  <p className="text-xs text-muted-foreground">No posts scheduled yet.</p>
                  <Link
                    href="/dashboard/posts/new"
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Schedule your first post →
                  </Link>
                </div>
              ) : (
                upcomingPosts.map((post) => (
                  <div
                    key={post.id}
                    className="p-3.5 rounded-xl border border-border bg-muted/30 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground truncate max-w-[180px]">
                        {post.title || post.content.slice(0, 30)}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded font-semibold bg-indigo-500/10 text-indigo-500">
                        {new Date(post.scheduledAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="text-muted-foreground line-clamp-2 leading-relaxed">
                      {post.content}
                    </p>
                    <div className="flex items-center justify-between pt-1 border-t border-border/50 text-[10px] text-muted-foreground">
                      <span>{new Date(post.scheduledAt).toLocaleDateString()}</span>
                      <span className="font-medium text-foreground uppercase">
                        {post.targetPlatforms}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <Link
            href="/dashboard/calendar"
            className="w-full py-2.5 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-center block transition-colors"
          >
            Open Interactive Calendar
          </Link>
        </div>
      </div>
    </div>
  );
}
