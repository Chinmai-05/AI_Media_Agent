"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  Clock,
  Send,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  FileText,
  Share2,
} from "lucide-react";

export default function PostDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const router = useRouter();
  const [post, setPost] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchPost();
  }, [params.id]);

  const fetchPost = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/posts/${params.id}`);
      if (res.ok) {
        const data = await res.json();
        setPost(data.post);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handlePublishNow = async () => {
    setActionLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/posts/${params.id}/publish`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && data.error) {
        setActionMessage(data.error);
      }
      fetchPost();
    } catch (e) {
      console.error(e);
    } finally {
      setActionLoading(false);
    }
  };

  const handleRetry = async () => {
    setActionLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/posts/${params.id}/retry`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && data.error) {
        setActionMessage(data.error);
      }
      fetchPost();
    } catch (e) {
      console.error(e);
    } finally {
      setActionLoading(false);
    }
  };

  const handleReconcile = async () => {
    setActionLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/posts/${params.id}/reconcile`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMessage(data.error || "Reconciliation check failed.");
      } else {
        setActionMessage(`Reconciliation complete. Post status: ${data.postStatus}.`);
      }
      fetchPost();
    } catch (e) {
      console.error(e);
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm("Are you sure you want to delete this post?")) return;
    try {
      const res = await fetch(`/api/posts/${params.id}`, { method: "DELETE" });
      if (res.ok) {
        router.push("/dashboard/posts");
      }
    } catch (e) {
      console.error(e);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-xs text-muted-foreground">
        Loading post details...
      </div>
    );
  }

  if (!post) {
    return (
      <div className="py-16 text-center space-y-3">
        <h2 className="text-base font-bold text-foreground">Post Not Found</h2>
        <Link
          href="/dashboard/posts"
          className="text-xs text-primary font-semibold hover:underline"
        >
          Return to posts
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <Link
          href="/dashboard/posts"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Posts
        </Link>

        <div className="flex items-center gap-2">
          {post.variants?.some((v: any) => v.status === "UNKNOWN") && (
            <button
              onClick={handleReconcile}
              disabled={actionLoading}
              className="px-3.5 py-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-semibold hover:bg-amber-500/20 flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Reconcile with Meta
            </button>
          )}

          {(post.status === "FAILED" || post.status === "PARTIALLY_PUBLISHED") &&
            post.variants?.some((v: any) => v.status === "FAILED") && (
              <button
                onClick={handleRetry}
                disabled={actionLoading}
                className="px-3.5 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-500/20 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry Failed
              </button>
            )}

          {(post.status === "DRAFT" || post.status === "SCHEDULED") && (
            <button
              onClick={handlePublishNow}
              disabled={actionLoading}
              className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 flex items-center gap-1.5 shadow-sm"
            >
              <Send className="w-3.5 h-3.5" /> Publish Now
            </button>
          )}

          <button
            onClick={handleDelete}
            className="p-1.5 rounded-lg border border-border text-muted-foreground hover:text-destructive hover:bg-destructive/10"
            title="Delete post"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {actionMessage && (
        <div className="p-3 rounded-xl border border-primary/20 bg-primary/5 text-xs text-foreground">
          {actionMessage}
        </div>
      )}

      <div className="p-6 rounded-2xl border border-border bg-card space-y-5 text-xs">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="space-y-0.5">
            <h1 className="text-lg font-bold text-foreground">{post.title || "Untitled Post"}</h1>
            <span className="text-[11px] text-muted-foreground">
              Created {new Date(post.createdAt).toLocaleString()}
            </span>
          </div>

          <span className="px-3 py-1 rounded-full font-bold uppercase text-[10px] bg-primary/10 text-primary">
            {post.status === "PUBLISHED" && (post.isDemo || post.mode === "DEMO") ? "PUBLISHED (SIMULATED)" : post.status}
          </span>
        </div>

        <div className="space-y-3">
          <div className="p-4 rounded-xl bg-muted/40 border border-border text-sm leading-relaxed whitespace-pre-wrap">
            {post.content}
          </div>

          {post.media?.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {post.media.map((m: any, i: number) => {
                const url = m.mediaAsset?.storageUrl;
                const isVideo =
                  m.mediaAsset?.mimeType?.startsWith("video/") ||
                  /\.(mp4|mov|m4v|avi|mkv|webm)(\?|$)/i.test(url || "");
                return (
                  <div key={i} className="w-32 h-32 rounded-xl overflow-hidden border border-border relative bg-muted">
                    {isVideo ? (
                      <video src={url} controls preload="metadata" className="w-full h-full object-cover" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={url}
                        alt={m.mediaAsset?.originalName || "Media"}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    )}
                    {m.mediaAsset?.storageProvider === "SUPABASE" && (
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-emerald-600/90 text-white text-[9px] font-semibold">
                        Supabase
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Platform Variants */}
        <div className="pt-4 border-t border-border space-y-3">
          <h2 className="font-bold text-foreground uppercase tracking-wider text-[11px]">
            Platform Delivery Variants
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {post.variants?.map((v: any) => (
              <div
                key={v.id}
                className="p-3.5 rounded-xl border border-border bg-background space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-foreground">{v.platform}</span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                      v.status === "PUBLISHED"
                        ? "bg-emerald-500/10 text-emerald-500"
                        : v.status === "FAILED"
                        ? "bg-rose-500/10 text-rose-500"
                        : v.status === "UNKNOWN"
                        ? "bg-amber-500/10 text-amber-500"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {v.status === "PUBLISHED" && v.isDemo ? "SIMULATED" : v.status}
                  </span>
                </div>
                {v.socialAccount && (
                  <div className="text-[11px] text-muted-foreground">
                    Account: <strong>{v.socialAccount.accountName}</strong> (@{v.socialAccount.accountHandle})
                  </div>
                )}
                {v.externalPostId && (
                  <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                    Platform ID: {v.externalPostId}
                  </div>
                )}
                {v.publishedAt && (
                  <div className="text-[10px] text-muted-foreground">
                    Published: {new Date(v.publishedAt).toLocaleString()}
                  </div>
                )}
                {v.errorMessage && (
                  <div className="text-[10px] text-rose-500">{v.errorMessage}</div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Publishing Audit Attempts */}
        {post.attempts?.length > 0 && (
          <div className="pt-4 border-t border-border space-y-3">
            <h2 className="font-bold text-foreground uppercase tracking-wider text-[11px]">
              Publishing Audit Log & Latency
            </h2>
            <div className="space-y-2">
              {post.attempts.map((att: any) => (
                <div
                  key={att.id}
                  className="p-3 rounded-lg border border-border bg-muted/20 space-y-1 text-[11px]"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          att.status === "SUCCESS" || att.status === "SIMULATED"
                            ? "bg-emerald-500"
                            : att.status === "UNKNOWN"
                            ? "bg-amber-500"
                            : "bg-rose-500"
                        }`}
                      />
                      <span className="font-bold text-foreground">{att.platform}</span>
                      <span className="text-muted-foreground">
                        Status: {att.status} {att.isSimulated && "(Simulated)"}
                      </span>
                      {att.externalId && (
                        <span className="font-mono text-emerald-600 dark:text-emerald-400">
                          ID: {att.externalId}
                        </span>
                      )}
                    </div>
                    <div className="text-muted-foreground">
                      Latency: {att.latencyMs}ms • {new Date(att.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {att.errorMessage && (
                    <div className="text-rose-500 pl-4">{att.errorMessage}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
