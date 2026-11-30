"use client";

import React, { useState, useEffect } from "react";
import {
  BarChart3,
  TrendingUp,
  Share2,
  Calendar,
  Eye,
  Heart,
  MessageCircle,
  Repeat,
  MousePointer,
  CheckCircle2,
  Filter,
} from "lucide-react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

export default function AnalyticsPage() {
  const [days, setDays] = useState(14);
  const [platform, setPlatform] = useState("ALL");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAnalytics();
  }, [days, platform]);

  const fetchAnalytics = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/analytics?days=${days}&platform=${platform}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const summary = data?.summary || {};
  const timeline = data?.timeline || [];
  const platformBreakdown = data?.platformBreakdown || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-semibold mb-1">
            <BarChart3 className="w-3.5 h-3.5" />
            Performance Analytics Suite
          </div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            Audience Engagement & Reach Intelligence
          </h1>
          <p className="text-xs text-muted-foreground">
            Monitor real and simulated social reach, click conversions, and publishing reliability
          </p>
        </div>

        {/* Filter Controls */}
        <div className="flex items-center gap-3">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold focus:ring-2 focus:ring-primary focus:outline-none"
          >
            <option value={7}>Last 7 Days</option>
            <option value={14}>Last 14 Days</option>
            <option value={30}>Last 30 Days</option>
          </select>

          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold focus:ring-2 focus:ring-primary focus:outline-none"
          >
            <option value="ALL">All Platforms</option>
            <option value="INSTAGRAM">Instagram</option>
            <option value="FACEBOOK">Facebook</option>
            <option value="LINKEDIN">LinkedIn</option>
            <option value="X">X (Twitter)</option>
          </select>
        </div>
      </div>

      {/* Demo Mode Notice */}
      <div className="p-3.5 rounded-xl border border-primary/20 bg-primary/5 text-xs text-muted-foreground flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500" />
          <span>
            Demonstration Mode Active: Analytics are computed from seeded historical snapshots and local delivery events.
          </span>
        </div>
        <span className="font-semibold text-primary">Workspace: Demo Data</span>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl border border-border bg-card space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Total Impressions</span>
            <Eye className="w-4 h-4 text-primary" />
          </div>
          <div className="text-2xl font-black text-foreground">
            {summary.totalImpressions?.toLocaleString() || "0"}
          </div>
          <div className="text-[10px] text-emerald-500 font-semibold flex items-center gap-1">
            <TrendingUp className="w-3 h-3" /> +12.4% vs previous period
          </div>
        </div>

        <div className="p-5 rounded-2xl border border-border bg-card space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Unique Reach</span>
            <Share2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-foreground">
            {summary.totalReach?.toLocaleString() || "0"}
          </div>
          <div className="text-[10px] text-muted-foreground">Accounts reached</div>
        </div>

        <div className="p-5 rounded-2xl border border-border bg-card space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Engagement Rate</span>
            <Heart className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-black text-rose-500">
            {summary.engagementRate || "0%"}
          </div>
          <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
            Likes, comments & shares
          </div>
        </div>

        <div className="p-5 rounded-2xl border border-border bg-card space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Success Rate</span>
            <CheckCircle2 className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-black text-indigo-500">
            {summary.publishingSuccessRate || "100%"}
          </div>
          <div className="text-[10px] text-muted-foreground">
            {summary.publishedPosts || 0} published, {summary.failedPosts || 0} failed
          </div>
        </div>
      </div>

      {/* Main Charts: Engagement Trend & Platform Share */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Engagement Trend (2 Cols) */}
        <div className="lg:col-span-2 p-6 rounded-2xl border border-border bg-card space-y-4">
          <h2 className="text-sm font-bold text-foreground">
            Impressions & Engagement Timeline
          </h2>
          <div className="h-72 w-full">
            {timeline.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timeline}>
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
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="impressions"
                    stroke="#6366f1"
                    fill="#6366f1"
                    fillOpacity={0.2}
                    name="Impressions"
                  />
                  <Area
                    type="monotone"
                    dataKey="engagements"
                    stroke="#10b981"
                    fill="#10b981"
                    fillOpacity={0.2}
                    name="Engagements"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                No timeline data available.
              </div>
            )}
          </div>
        </div>

        {/* Platform Share (1 Col) */}
        <div className="p-6 rounded-2xl border border-border bg-card space-y-4 flex flex-col justify-between">
          <h2 className="text-sm font-bold text-foreground">Audience Share by Platform</h2>
          <div className="h-56 w-full flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={platformBreakdown}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  outerRadius={75}
                  innerRadius={45}
                  paddingAngle={4}
                >
                  {platformBreakdown.map((entry: any, index: number) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {platformBreakdown.map((item: any) => (
              <div key={item.name} className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                <span className="text-muted-foreground">{item.name}</span>
                <span className="font-bold text-foreground ml-auto">{item.value}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top Performing Posts Table */}
      <div className="p-6 rounded-2xl border border-border bg-card space-y-4">
        <h2 className="text-sm font-bold text-foreground">Top Performing Published Posts</h2>
        <div className="space-y-3">
          {data?.topPosts?.map((post: any) => (
            <div
              key={post.id}
              className="p-4 rounded-xl border border-border/80 bg-background flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs"
            >
              <div className="space-y-1 max-w-xl">
                <div className="font-bold text-foreground">
                  {post.title || post.content.slice(0, 40)}
                </div>
                <p className="text-muted-foreground line-clamp-1">{post.content}</p>
                <div className="text-[11px] text-muted-foreground">
                  Channels: <strong>{post.targetPlatforms}</strong> • Published:{" "}
                  {new Date(post.publishedAt || post.createdAt).toLocaleDateString()}
                </div>
              </div>

              <div className="flex items-center gap-6 shrink-0 text-muted-foreground">
                <div className="text-center">
                  <div className="font-bold text-foreground">1,240</div>
                  <div className="text-[10px]">Impressions</div>
                </div>
                <div className="text-center">
                  <div className="font-bold text-emerald-500">9.2%</div>
                  <div className="text-[10px]">Engagement</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
