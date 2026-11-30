"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Send,
  Calendar as CalendarIcon,
  Clock,
  Wand2,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Save,
  Layers,
  X,
  Upload,
} from "lucide-react";
import { validatePostForPlatform, PLATFORM_LIMITS } from "@/lib/publishing";

export default function PostComposerPage() {
  const router = useRouter();
  const [title, setTitle] = useState("Weekend Nitro Special");
  const [content, setContent] = useState(
    "Stop scrolling — your weekend caffeine upgrade has arrived! 🧊✨\n\nMeet our newest summer crush: Cascara Nitro Cold Brew. Infused with dried coffee cherry fruit and pulled fresh on nitrogen tap for that velvety microfoam.\n\nDrop by our Indiranagar roastery or tap the link in bio to explore our secret menu!\n\n#BrewHavenCafe #CascaraNitro #BengaluruCoffee #WeekendBrunch"
  );
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([
    "INSTAGRAM",
    "LINKEDIN",
    "X",
  ]);
  const [activePreviewPlatform, setActivePreviewPlatform] = useState<string>("INSTAGRAM");
  const [mediaUrls, setMediaUrls] = useState<string[]>([
    "https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?auto=format&fit=crop&w=1200&q=80",
  ]);
  const [scheduleDate, setScheduleDate] = useState<string>("");
  const [requiresApproval, setRequiresApproval] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [validationResult, setValidationResult] = useState<any>(null);
  const [telegramPublishing, setTelegramPublishing] = useState<boolean>(false);
  const [telegramStatus, setTelegramStatus] = useState<{
    success: boolean;
    message: string;
    messageId?: string;
  } | null>(null);

  useEffect(() => {
    // Check if prefilled from AI Studio
    const prefill = localStorage.getItem("social_ai_composer_prefill");
    if (prefill) {
      try {
        const parsed = JSON.parse(prefill);
        if (parsed.content) setContent(parsed.content);
        if (parsed.title) setTitle(parsed.title);
        if (parsed.platforms) setSelectedPlatforms(parsed.platforms);
        localStorage.removeItem("social_ai_composer_prefill");
      } catch (e) {}
    }

    const attached = localStorage.getItem("social_ai_composer_attached_image");
    if (attached) {
      try {
        const parsed = JSON.parse(attached);
        if (parsed.url) setMediaUrls([parsed.url]);
        localStorage.removeItem("social_ai_composer_attached_image");
      } catch (e) {}
    }

    // Default schedule: tomorrow at 10:30 AM
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setHours(10, 30, 0, 0);
    setScheduleDate(tomorrow.toISOString().slice(0, 16));
  }, []);

  // Recalculate validation whenever content or active preview platform changes
  useEffect(() => {
    const val = validatePostForPlatform(activePreviewPlatform, content, mediaUrls);
    setValidationResult(val);
  }, [content, activePreviewPlatform, mediaUrls]);

  const togglePlatform = (plat: string) => {
    setSelectedPlatforms((prev) => {
      const next = prev.includes(plat)
        ? prev.filter((p) => p !== plat)
        : [...prev, plat];
      if (!next.includes(activePreviewPlatform) && next.length > 0) {
        setActivePreviewPlatform(next[0]);
      }
      return next;
    });
  };

  const handlePublishToTelegram = async () => {
    if (!content.trim() && mediaUrls.length === 0) {
      alert("Please provide text or an attached image before publishing to Telegram.");
      return;
    }
    setTelegramPublishing(true);
    setTelegramStatus(null);

    try {
      const res = await fetch("/api/telegram/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caption: content,
          mediaUrl: mediaUrls[0] || undefined,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setTelegramStatus({
          success: true,
          message: `Successfully published to Telegram channel (${data.channelId || "configured channel"})!`,
          messageId: data.messageId,
        });
      } else {
        setTelegramStatus({
          success: false,
          message: data.error || data.errorMessage || "Failed to publish to Telegram channel",
        });
      }
    } catch (e: any) {
      setTelegramStatus({
        success: false,
        message: e.message || "Network error while contacting Telegram API",
      });
    } finally {
      setTelegramPublishing(false);
    }
  };

  const handlePostAction = async (action: "DRAFT" | "SCHEDULE" | "QUEUE" | "PUBLISH_NOW") => {
    if (!content.trim()) return;
    setLoading(true);

    try {
      const res = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          content,
          platforms: selectedPlatforms.length ? selectedPlatforms : ["INSTAGRAM"],
          action,
          scheduledAt: action === "SCHEDULE" ? scheduleDate : undefined,
          requiresApproval,
        }),
      });

      if (res.ok) {
        router.push(action === "SCHEDULE" ? "/dashboard/calendar" : "/dashboard/posts");
        router.refresh();
      } else {
        const err = await res.json();
        alert(err.error || "Post action failed");
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const addMediaUrl = (url: string) => {
    if (url && !mediaUrls.includes(url)) {
      setMediaUrls([...mediaUrls, url]);
    }
  };

  const removeMediaUrl = (index: number) => {
    setMediaUrls(mediaUrls.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            Multi-Platform Post Composer
          </h1>
          <p className="text-xs text-muted-foreground">
            Author once, validate platform nuances, preview authentic cards, and dispatch
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handlePostAction("DRAFT")}
            disabled={loading || telegramPublishing}
            className="px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 transition-colors"
          >
            <Save className="w-3.5 h-3.5" /> Save Draft
          </button>
          <button
            onClick={() => handlePostAction("QUEUE")}
            disabled={loading || telegramPublishing}
            className="px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 transition-colors"
          >
            <Clock className="w-3.5 h-3.5 text-indigo-500" /> Add to Queue
          </button>
          <button
            onClick={() => handlePostAction("SCHEDULE")}
            disabled={loading || telegramPublishing}
            className="px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 transition-colors"
          >
            <CalendarIcon className="w-3.5 h-3.5 text-emerald-500" /> Schedule Post
          </button>
          <button
            onClick={() => handlePostAction("PUBLISH_NOW")}
            disabled={loading || telegramPublishing}
            className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 flex items-center gap-1.5 shadow-md shadow-primary/20"
          >
            <Send className="w-3.5 h-3.5" /> Publish Now
          </button>
          <button
            onClick={handlePublishToTelegram}
            disabled={loading || telegramPublishing}
            className="px-3.5 py-2 rounded-xl border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-xs font-semibold text-sky-600 dark:text-sky-400 flex items-center gap-1.5 transition-colors disabled:opacity-50"
            title="Publish directly to configured Telegram Channel"
          >
            <Send className="w-3.5 h-3.5 text-sky-500" />
            {telegramPublishing ? "Publishing to Telegram..." : "Publish to Telegram"}
          </button>
        </div>
      </div>

      {/* Telegram Status Notification Banner */}
      {telegramStatus && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 transition-all ${
            telegramStatus.success
              ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300"
          }`}
        >
          <div className="flex items-start gap-2">
            {telegramStatus.success ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-semibold">{telegramStatus.message}</p>
              {telegramStatus.messageId && (
                <p className="text-[11px] opacity-80 mt-0.5 font-mono">
                  Telegram Message ID: #{telegramStatus.messageId}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTelegramStatus(null)}
            className="text-muted-foreground hover:text-foreground text-xs p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 3-Panel Responsive Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* PANEL 1: Left Settings & Platform Selection (3 cols) */}
        <div className="lg:col-span-3 p-5 rounded-2xl border border-border bg-card space-y-5">
          <div className="text-xs font-bold text-foreground uppercase tracking-wider">
            Target Channels
          </div>
          <div className="space-y-2">
            {[
              { id: "INSTAGRAM", name: "Instagram", color: "#E1306C" },
              { id: "FACEBOOK", name: "Facebook", color: "#1877F2" },
              { id: "LINKEDIN", name: "LinkedIn", color: "#0A66C2" },
              { id: "X", name: "X (Twitter)", color: "#111827" },
              { id: "PINTEREST", name: "Pinterest", color: "#E60023" },
              { id: "TELEGRAM", name: "Telegram Channel", color: "#229ED9" },
            ].map((p) => {
              const isSelected = selectedPlatforms.includes(p.id);
              return (
                <div
                  key={p.id}
                  onClick={() => togglePlatform(p.id)}
                  className={`p-2.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between text-xs font-semibold ${
                    isSelected
                      ? "border-primary bg-primary/5 text-foreground ring-1 ring-primary/20"
                      : "border-border text-muted-foreground hover:bg-muted/40"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: p.color }}
                    />
                    {p.name}
                  </span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded ${
                      isSelected ? "bg-primary/10 text-primary" : "text-muted-foreground"
                    }`}
                  >
                    {isSelected ? "Active" : "Off"}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-border space-y-3">
            <div className="text-xs font-bold text-foreground uppercase tracking-wider">
              Scheduling Time
            </div>
            <div>
              <input
                type="datetime-local"
                value={scheduleDate}
                onChange={(e) => setScheduleDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-mono focus:ring-2 focus:ring-primary focus:outline-none"
              />
              <span className="text-[10px] text-muted-foreground mt-1 block">
                Timezone: Asia/Kolkata (IST)
              </span>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-muted-foreground">Require Manager Approval</span>
              <input
                type="checkbox"
                checked={requiresApproval}
                onChange={(e) => setRequiresApproval(e.target.checked)}
                className="rounded text-primary focus:ring-primary"
              />
            </div>
          </div>
        </div>

        {/* PANEL 2: Center Content Editing Workspace (5 cols) */}
        <div className="lg:col-span-5 p-5 rounded-2xl border border-border bg-card space-y-4">
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-muted-foreground">
              Internal Campaign Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary"
              placeholder="e.g. Cascara Nitro Weekend Special"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
              <span>Post Caption & Copy</span>
              <span>{content.length} characters</span>
            </div>
            <textarea
              rows={9}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-border bg-background text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary font-sans"
              placeholder="Write or paste your post copy here..."
            />
          </div>

          {/* Media Attachments Strip */}
          <div className="space-y-2 pt-2 border-t border-border">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-foreground">Media Attachments</span>
              <span className="text-[11px] text-muted-foreground">
                {mediaUrls.length} file(s) attached
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {mediaUrls.map((url, i) => (
                <div
                  key={i}
                  className="relative w-16 h-16 rounded-lg overflow-hidden border border-border group"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="Attached" className="w-full h-full object-cover" />
                  <button
                    onClick={() => removeMediaUrl(i)}
                    className="absolute top-1 right-1 p-0.5 rounded-full bg-black/70 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}

              <button
                type="button"
                onClick={() =>
                  addMediaUrl(
                    "https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=1200&q=80"
                  )
                }
                className="w-16 h-16 rounded-lg border border-dashed border-border hover:border-primary/50 flex flex-col items-center justify-center text-muted-foreground hover:text-primary transition-colors text-[10px]"
              >
                <Upload className="w-4 h-4 mb-0.5" />
                Attach
              </button>
            </div>
          </div>
        </div>

        {/* PANEL 3: Right Live Platform Preview & Validation (4 cols) */}
        <div className="lg:col-span-4 p-5 rounded-2xl border border-border bg-card space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <span className="text-xs font-bold text-foreground">Platform Previews</span>
            <div className="flex items-center gap-1">
              {selectedPlatforms.map((p) => (
                <button
                  key={p}
                  onClick={() => setActivePreviewPlatform(p)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    activePreviewPlatform === p
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {p.slice(0, 2)}
                </button>
              ))}
            </div>
          </div>

          {/* Validation Banner */}
          {validationResult && (
            <div
              className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                validationResult.isValid
                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                  : "bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400"
              }`}
            >
              {validationResult.isValid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <div className="font-bold">
                  {validationResult.isValid
                    ? `Ready for ${activePreviewPlatform}`
                    : `Validation Issue (${activePreviewPlatform})`}
                </div>
                {!validationResult.isValid && (
                  <p className="text-[11px] leading-tight">
                    {validationResult.errors.join("; ")}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Live Mock Card Rendering */}
          <div className="rounded-xl border border-border/80 bg-background p-3.5 shadow-sm space-y-2.5 text-xs">
            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[10px] text-white ${
                    activePreviewPlatform === "TELEGRAM" ? "bg-[#229ED9]" : "bg-indigo-600"
                  }`}
                >
                  {activePreviewPlatform === "TELEGRAM" ? "TG" : "YB"}
                </div>
                <div>
                  <div className="font-bold text-foreground">
                    {activePreviewPlatform === "TELEGRAM" ? "Telegram Channel" : "Your Brand"}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    @{activePreviewPlatform.toLowerCase()} • Just now
                  </div>
                </div>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                {activePreviewPlatform}
              </span>
            </div>

            {/* Media Attachment */}
            {mediaUrls.length > 0 && (
              <div className="rounded-lg overflow-hidden border border-border/50 max-h-48">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={mediaUrls[0]}
                  alt="Post preview"
                  className="w-full h-full object-cover max-h-48"
                />
              </div>
            )}

            {/* Caption Text */}
            <p className="text-foreground leading-relaxed whitespace-pre-wrap font-sans text-xs">
              {content || "Your caption will appear here..."}
            </p>

            <div className="pt-2 border-t border-border/50 flex items-center justify-between text-[11px] text-muted-foreground">
              {activePreviewPlatform === "TELEGRAM" ? (
                <>
                  <span>👁️ 1.4k views</span>
                  <span>↗️ Forward</span>
                </>
              ) : (
                <>
                  <span>❤️ Like</span>
                  <span>💬 Comment</span>
                  <span>🔁 Share</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
