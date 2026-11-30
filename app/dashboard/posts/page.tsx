"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useDemoMode } from "@/components/demo-mode-context";
import {
  Layers,
  PlusCircle,
  Search,
  Filter,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  MoreVertical,
  Trash2,
  RefreshCw,
  Send,
  Eye,
  FileText,
} from "lucide-react";

export default function PostsManagementPage() {
  const { isDemoMode } = useDemoMode();
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [platformFilter, setPlatformFilter] = useState("ALL");
  const [publishConfirm, setPublishConfirm] = useState<{
    postId: string;
    platforms: string[];
    captionPreview: string;
    accountHandles: string[];
  } | null>(null);

  useEffect(() => {
    fetchPosts();
  }, [activeTab, platformFilter]);

  const fetchPosts = async () => {
    setLoading(true);
    try {
      let url = `/api/posts?status=${activeTab}&platform=${platformFilter}`;
      if (searchQuery) url += `&search=${encodeURIComponent(searchQuery)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setPosts(data.posts || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    fetchPosts();
  };

  const handlePublishNow = async (id: string) => {
    try {
      const res = await fetch(`/api/posts/${id}/publish`, { method: "POST" });
      if (res.ok) {
        fetchPosts();
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleRetry = async (id: string) => {
    try {
      const res = await fetch(`/api/posts/${id}/retry`, { method: "POST" });
      if (res.ok) {
        fetchPosts();
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this post?")) return;
    try {
      const res = await fetch(`/api/posts/${id}`, { method: "DELETE" });
      if (res.ok) {
        setPosts((prev) => prev.filter((p) => p.id !== id));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PUBLISHED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" /> Published
          </span>
        );
      case "SCHEDULED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-500">
            <Clock className="w-3.5 h-3.5" /> Scheduled
          </span>
        );
      case "PENDING_APPROVAL":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-500">
            Awaiting Approval
          </span>
        );
      case "FAILED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-500">
            <AlertCircle className="w-3.5 h-3.5" /> Failed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-muted text-muted-foreground">
            <FileText className="w-3.5 h-3.5" /> Draft
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            Posts & Pipeline Management
          </h1>
          <p className="text-xs text-muted-foreground">
            Monitor, inspect, retry, and reschedule content across your active workspace
          </p>
        </div>

        <Link
          href="/dashboard/posts/new"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all shadow-md shadow-primary/20"
        >
          <PlusCircle className="w-4 h-4" />
          Create New Post
        </Link>
      </div>

      {/* Tabs and Filters Strip */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 border-b border-border pb-3">
        {/* Status Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {["ALL", "DRAFT", "SCHEDULED", "PUBLISHED", "FAILED"].map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === tab
                  ? "bg-primary text-primary-foreground shadow"
                  : "bg-muted/50 text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.charAt(0) + tab.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        {/* Search & Platform Filter */}
        <div className="flex items-center gap-3">
          <form onSubmit={handleSearch} className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by keyword..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-border bg-background text-xs w-48 focus:ring-2 focus:ring-primary focus:outline-none"
            />
          </form>

          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-medium focus:ring-2 focus:ring-primary focus:outline-none"
          >
            <option value="ALL">All Platforms</option>
            <option value="INSTAGRAM">Instagram</option>
            <option value="FACEBOOK">Facebook</option>
            <option value="LINKEDIN">LinkedIn</option>
            <option value="X">X (Twitter)</option>
          </select>
        </div>
      </div>

      {/* Posts List / Grid */}
      {loading ? (
        <div className="p-12 text-center text-xs text-muted-foreground">
          Loading posts...
        </div>
      ) : posts.length === 0 ? (
        <div className="p-12 rounded-2xl border border-dashed border-border text-center space-y-3">
          <Layers className="w-8 h-8 text-muted-foreground mx-auto" />
          <h3 className="font-bold text-foreground text-sm">No posts found</h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            No posts match the current filter criteria. Create a post or switch tabs.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <div
              key={post.id}
              className="p-5 rounded-2xl border border-border bg-card hover:border-border/80 transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
            >
              {/* Media Thumbnail & Content */}
              <div className="flex items-start gap-4 max-w-2xl">
                {post.media?.length > 0 ? (
                  <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 border border-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={post.media[0].mediaAsset?.storageUrl}
                      alt="Thumbnail"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-muted/60 flex items-center justify-center shrink-0 border border-border text-muted-foreground">
                    <FileText className="w-6 h-6" />
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-foreground">
                      {post.title || post.content.slice(0, 40)}
                    </h3>
                    {getStatusBadge(post.status)}
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                    {post.content}
                  </p>
                  <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                    <span>Target: <strong>{post.targetPlatforms}</strong></span>
                    {post.scheduledAt && (
                      <span>
                        Scheduled: {new Date(post.scheduledAt).toLocaleString()}
                      </span>
                    )}
                    {post.publishedAt && (
                      <span className="text-emerald-500">
                        Published: {new Date(post.publishedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 self-end md:self-center shrink-0">
                {post.status === "FAILED" && (
                  <button
                    onClick={() => handleRetry(post.id)}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-500/20 flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Retry
                  </button>
                )}

                {(post.status === "DRAFT" || post.status === "SCHEDULED") && (
                  <button
                    onClick={() => handlePublishNow(post.id)}
                    className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5 text-primary" /> Publish Now
                  </button>
                )}

                <button
                  onClick={() => handleDelete(post.id)}
                  className="p-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                  title="Delete post"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
