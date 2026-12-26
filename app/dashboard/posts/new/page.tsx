"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Send,
  Calendar as CalendarIcon,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Save,
  X,
  Upload,
  FolderOpen,
  Link2,
  Loader2,
  UserCheck,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { validatePostForPlatform } from "@/lib/publishing/limits";
import { useDemoMode } from "@/components/demo-mode-context";

interface ConnectedAccount {
  id: string;
  platform: string;
  accountHandle: string;
  accountName: string;
  externalId?: string | null;
  authProvider?: string | null;
  status: string;
  isDemo: boolean;
}

interface MediaLibraryItem {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  storageUrl: string;
  storageProvider?: string;
  uploadStatus?: string;
}

interface AttachedMediaItem {
  localId: string;
  mediaAssetId?: string;
  url: string;
  previewUrl?: string;
  status: "UPLOADING" | "READY" | "FAILED";
  progress: number;
  error?: string;
  storageProvider?: string;
  mimeType?: string;
  file?: File;
}

interface VariantCustomization {
  caption: string;
  hashtags: string;
}

const CHANNEL_OPTIONS = [
  { id: "INSTAGRAM", name: "Instagram", color: "#E1306C" },
  { id: "FACEBOOK", name: "Facebook Pages", color: "#1877F2" },
  { id: "TELEGRAM", name: "Telegram", color: "#229ED9" },
  { id: "LINKEDIN", name: "LinkedIn", color: "#0A66C2" },
  { id: "X", name: "X (Twitter)", color: "#111827" },
  { id: "PINTEREST", name: "Pinterest", color: "#E60023" },
];

export default function PostComposerPage() {
  const router = useRouter();
  const { isDemoMode } = useDemoMode();

  const [title, setTitle] = useState("Weekend Nitro Special");
  const [content, setContent] = useState(
    "Stop scrolling — your weekend caffeine upgrade has arrived! 🧊✨\n\nMeet our newest summer crush: Cascara Nitro Cold Brew. Infused with dried coffee cherry fruit and pulled fresh on nitrogen tap for that velvety microfoam.\n\nDrop by our Indiranagar roastery or tap the link in bio to explore our secret menu!\n\n#BrewHavenCafe #CascaraNitro #BengaluruCoffee #WeekendBrunch",
  );
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([
    "INSTAGRAM",
    "FACEBOOK",
  ]);
  const [activePreviewPlatform, setActivePreviewPlatform] = useState<string>("INSTAGRAM");

  // Per-platform adapted captions & hashtags
  const [adaptPerPlatform, setAdaptPerPlatform] = useState<boolean>(false);
  const [variantOverrides, setVariantOverrides] = useState<Record<string, VariantCustomization>>({});

  // Media attachments (supports immediate local preview + Supabase upload progress + MediaAsset IDs)
  const [attachedMedia, setAttachedMedia] = useState<AttachedMediaItem[]>([
    {
      localId: "default-demo-preview",
      url: "https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?auto=format&fit=crop&w=1200&q=80",
      status: "READY",
      progress: 100,
      storageProvider: "EXTERNAL_URL",
    },
  ]);
  const mediaUrls = useMemo(
    () => attachedMedia.filter((m) => m.status === "READY" && m.url).map((m) => m.url),
    [attachedMedia],
  );
  const mediaIds = useMemo(
    () => attachedMedia.filter((m) => m.status === "READY" && m.mediaAssetId).map((m) => m.mediaAssetId!),
    [attachedMedia],
  );
  const hasUploadingMedia = useMemo(
    () => attachedMedia.some((m) => m.status === "UPLOADING"),
    [attachedMedia],
  );
  const hasFailedMedia = useMemo(
    () => attachedMedia.some((m) => m.status === "FAILED"),
    [attachedMedia],
  );

  const [externalUrlInput, setExternalUrlInput] = useState("");
  const [urlValidationState, setUrlValidationState] = useState<{
    checking: boolean;
    message?: string;
    valid?: boolean;
  }>({ checking: false });
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [mediaLibrary, setMediaLibrary] = useState<MediaLibraryItem[]>([]);
  const [mediaLibraryLoaded, setMediaLibraryLoaded] = useState(false);
  const [mediaLibraryLoading, setMediaLibraryLoading] = useState(false);
  const submitInFlightRef = useRef(false);

  // Connected accounts
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [accountSelections, setAccountSelections] = useState<Record<string, string>>({});

  const [scheduleDate, setScheduleDate] = useState<string>("");
  const [scheduleTimezone, setScheduleTimezone] = useState("UTC");
  const [requiresApproval, setRequiresApproval] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [validationResult, setValidationResult] = useState<any>(null);

  useEffect(() => {
    // Load AI Studio prefill (including per-platform variants)
    const prefill = localStorage.getItem("social_ai_composer_prefill");
    if (prefill) {
      try {
        const parsed = JSON.parse(prefill);
        if (parsed.content) setContent(parsed.content);
        if (parsed.title) setTitle(parsed.title);
        if (Array.isArray(parsed.platforms) && parsed.platforms.length > 0) {
          setSelectedPlatforms(parsed.platforms);
          setActivePreviewPlatform(parsed.platforms[0]);
        }
        if (Array.isArray(parsed.variants) && parsed.variants.length > 0) {
          const map: Record<string, VariantCustomization> = {};
          for (const v of parsed.variants) {
            if (v?.platform) {
              map[String(v.platform).toUpperCase()] = {
                caption: v.caption || parsed.content || "",
                hashtags: Array.isArray(v.hashtags) ? v.hashtags.join(" ") : v.hashtags || "",
              };
            }
          }
          setVariantOverrides(map);
          setAdaptPerPlatform(true);
        }
        localStorage.removeItem("social_ai_composer_prefill");
      } catch {}
    }

    // Load attached image from AI Image Studio or Media Library
    const attached = localStorage.getItem("social_ai_composer_attached_image");
    if (attached) {
      try {
        const parsed = JSON.parse(attached);
        if (parsed.url) {
          setAttachedMedia([
            {
              localId: `attached-${Date.now()}`,
              mediaAssetId: parsed.mediaAssetId || undefined,
              url: parsed.url,
              status: "READY",
              progress: 100,
              storageProvider: parsed.storageProvider,
              mimeType: parsed.mimeType,
            },
          ]);
        }
        localStorage.removeItem("social_ai_composer_attached_image");
      } catch {}
    }

    const formatForTimezone = (value: string, timezone: string) => {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date(value));
      const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
      return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}`;
    };

    const controller = new AbortController();

    Promise.all([
      fetch("/api/queue", { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : Promise.reject()))
        .then((queue) => {
          const timezone = queue.timezone || "UTC";
          setScheduleTimezone(timezone);
          if (queue.nextAvailableSlot) setScheduleDate(formatForTimezone(queue.nextAvailableSlot, timezone));
        })
        .catch(() => {
          const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
          setScheduleDate(formatForTimezone(tomorrow.toISOString(), "UTC"));
        }),
      fetch("/api/accounts", { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : { accounts: [] }))
        .then((data) => setAccounts(data.accounts || []))
        .catch(() => {}),
    ]);

    return () => controller.abort();
  }, []);

  // Lazy-load media library only when the picker modal is opened
  useEffect(() => {
    if (!mediaPickerOpen || mediaLibraryLoaded) return;
    const controller = new AbortController();
    setMediaLibraryLoading(true);
    fetch("/api/media?status=READY&limit=60", { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : { media: [] }))
      .then((data) => {
        setMediaLibrary(data.media || []);
        setMediaLibraryLoaded(true);
      })
      .catch(() => {})
      .finally(() => setMediaLibraryLoading(false));
    return () => controller.abort();
  }, [mediaPickerOpen, mediaLibraryLoaded]);

  // Auto-select appropriate account when accounts or demo/live mode changes
  useEffect(() => {
    setAccountSelections((prev) => {
      const next = { ...prev };
      for (const plat of selectedPlatforms) {
        const eligible = accounts.filter(
          (a) => a.platform.toUpperCase() === plat && (isDemoMode ? a.isDemo : !a.isDemo),
        );
        const currentIsValid = eligible.some((a) => a.id === next[plat]);
        if (!currentIsValid) {
          const preferred = eligible.find((a) => a.status === "CONNECTED") || eligible[0];
          if (preferred) {
            next[plat] = preferred.id;
          } else {
            delete next[plat];
          }
        }
      }
      return next;
    });
  }, [accounts, selectedPlatforms, isDemoMode]);

  const activeCaption = useMemo(() => {
    if (adaptPerPlatform && variantOverrides[activePreviewPlatform]) {
      return variantOverrides[activePreviewPlatform].caption;
    }
    return content;
  }, [adaptPerPlatform, variantOverrides, activePreviewPlatform, content]);

  const activeHashtags = useMemo(() => {
    if (adaptPerPlatform && variantOverrides[activePreviewPlatform]) {
      return variantOverrides[activePreviewPlatform].hashtags;
    }
    return "";
  }, [adaptPerPlatform, variantOverrides, activePreviewPlatform]);

  // Recalculate validation whenever content or active preview platform changes
  useEffect(() => {
    const combinedCaption = [activeCaption, activeHashtags].filter(Boolean).join("\n\n");
    const val = validatePostForPlatform(activePreviewPlatform, combinedCaption, mediaUrls);
    setValidationResult(val);
  }, [activeCaption, activeHashtags, activePreviewPlatform, mediaUrls]);

  const togglePlatform = (plat: string) => {
    setSelectedPlatforms((prev) => {
      const next = prev.includes(plat) ? prev.filter((p) => p !== plat) : [...prev, plat];
      if (!next.includes(activePreviewPlatform) && next.length > 0) {
        setActivePreviewPlatform(next[0]);
      }
      return next;
    });
  };

  const updatePlatformOverride = (platform: string, patch: Partial<VariantCustomization>) => {
    setVariantOverrides((prev) => {
      const existing = prev[platform] || { caption: content, hashtags: "" };
      return {
        ...prev,
        [platform]: { ...existing, ...patch },
      };
    });
  };

  const handlePostAction = async (action: "DRAFT" | "SCHEDULE" | "QUEUE" | "PUBLISH_NOW") => {
    if (!content.trim() || submitInFlightRef.current || loading) return;
    if (hasUploadingMedia) {
      setActionError("Please wait for media uploads to finish before submitting.");
      return;
    }
    if (hasFailedMedia) {
      setActionError("One or more media uploads failed. Retry or remove failed media before publishing.");
      return;
    }
    setActionError(null);

    if (
      action === "PUBLISH_NOW" &&
      !isDemoMode &&
      !confirm("Publish this post LIVE to the selected social media account(s) now?")
    ) {
      return;
    }

    submitInFlightRef.current = true;
    setLoading(true);
    try {
      const targetPlatforms = selectedPlatforms.length ? selectedPlatforms : ["INSTAGRAM"];
      const variantsPayload = targetPlatforms.map((plat) => {
        const override = adaptPerPlatform ? variantOverrides[plat] : undefined;
        return {
          platform: plat,
          caption: override?.caption?.trim() ? override.caption : content,
          hashtags: override?.hashtags?.trim() || undefined,
          socialAccountId: accountSelections[plat] || undefined,
          mediaUrls,
        };
      });

      const res = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          content,
          platforms: targetPlatforms,
          variants: variantsPayload,
          accountSelections,
          mediaIds,
          mediaUrls,
          action,
          scheduledAt: action === "SCHEDULE" ? scheduleDate : undefined,
          requiresApproval,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || "Post action failed.");
        return;
      }

      if (action === "PUBLISH_NOW" && data.post?.id) {
        router.push(`/dashboard/posts/${data.post.id}`);
      } else {
        router.push(action === "SCHEDULE" ? "/dashboard/calendar" : "/dashboard/posts");
      }
      router.refresh();
    } catch (e: any) {
      setActionError(e?.message || "Network error submitting post.");
    } finally {
      submitInFlightRef.current = false;
      setLoading(false);
    }
  };

  const uploadMediaFile = (item: AttachedMediaItem) => {
    const file = item.file;
    if (!file) return;
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/media");
    xhr.timeout = 95_000;

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        setAttachedMedia((prev) =>
          prev.map((m) => (m.localId === item.localId ? { ...m, progress: pct } : m)),
        );
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300 && data.asset?.storageUrl) {
          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
          setAttachedMedia((prev) =>
            prev.map((m) =>
              m.localId === item.localId
                ? {
                    ...m,
                    mediaAssetId: data.asset.id,
                    url: data.asset.storageUrl,
                    previewUrl: undefined,
                    status: "READY",
                    progress: 100,
                    error: undefined,
                    storageProvider: data.asset.storageProvider,
                    mimeType: data.asset.mimeType,
                  }
                : m,
            ),
          );
          setMediaLibrary((prev) => {
            const withoutDup = prev.filter((a) => a.id !== data.asset.id);
            return [data.asset, ...withoutDup];
          });
        } else {
          const msg = data.error || `Media upload failed (HTTP ${xhr.status}).`;
          setActionError(msg);
          setAttachedMedia((prev) =>
            prev.map((m) =>
              m.localId === item.localId ? { ...m, status: "FAILED", error: msg } : m,
            ),
          );
        }
      } catch {
        const msg = `Upload failed with invalid server response (HTTP ${xhr.status}).`;
        setActionError(msg);
        setAttachedMedia((prev) =>
          prev.map((m) => (m.localId === item.localId ? { ...m, status: "FAILED", error: msg } : m)),
        );
      }
    };

    xhr.onerror = () => {
      const msg = "Network error while uploading media.";
      setActionError(msg);
      setAttachedMedia((prev) =>
        prev.map((m) => (m.localId === item.localId ? { ...m, status: "FAILED", error: msg } : m)),
      );
    };

    xhr.ontimeout = () => {
      const msg = "Media upload timed out. Try a smaller file or check your connection.";
      setActionError(msg);
      setAttachedMedia((prev) =>
        prev.map((m) => (m.localId === item.localId ? { ...m, status: "FAILED", error: msg } : m)),
      );
    };

    const formData = new FormData();
    formData.append("file", file);
    formData.append("tags", "Composer Upload");
    xhr.send(formData);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setActionError(null);
    const allowed = [
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
      "image/gif",
      "video/mp4",
      "video/quicktime",
    ];
    if (!allowed.includes(file.type)) {
      setActionError(`Unsupported file type (${file.type || "unknown"}). Use JPG, PNG, WEBP, GIF, MP4, or MOV.`);
      return;
    }
    const isVideo = file.type.startsWith("video/");
    const maxBytes = isVideo ? 50 * 1024 * 1024 : 15 * 1024 * 1024;
    if (file.size > maxBytes) {
      setActionError(`File exceeds maximum size of ${isVideo ? "50MB" : "15MB"}.`);
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    const newItem: AttachedMediaItem = {
      localId: `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      url: "",
      previewUrl,
      status: "UPLOADING",
      progress: 5,
      mimeType: file.type,
      file,
    };

    // Replace initial Unsplash demo placeholder if it's still the only item and unmodified
    setAttachedMedia((prev) => {
      const cleaned = prev.filter((m) => m.localId !== "default-demo-preview");
      return [...cleaned, newItem];
    });
    uploadMediaFile(newItem);
  };

  const handleAddExternalUrl = async () => {
    const trimmed = externalUrlInput.trim();
    if (!trimmed) return;
    setUrlValidationState({ checking: true });
    try {
      const checkPlat =
        activePreviewPlatform === "FACEBOOK" || activePreviewPlatform === "INSTAGRAM"
          ? activePreviewPlatform
          : "INSTAGRAM";
      const res = await fetch("/api/media/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed, platform: checkPlat }),
      });
      const data = await res.json();
      if (!res.ok || !data.accessible) {
        setUrlValidationState({
          checking: false,
          valid: false,
          message: data.error || "URL failed accessibility check.",
        });
      } else {
        setUrlValidationState({
          checking: false,
          valid: true,
          message: `Verified reachable (${data.contentType || "media"})`,
        });
      }
    } catch {
      setUrlValidationState({ checking: false });
    }

    setAttachedMedia((prev) => {
      if (prev.some((m) => m.url === trimmed)) return prev;
      return [
        ...prev,
        {
          localId: `ext-${Date.now()}`,
          url: trimmed,
          status: "READY",
          progress: 100,
          storageProvider: "EXTERNAL_URL",
        },
      ];
    });
    setExternalUrlInput("");
  };

  const removeAttachedMedia = (localId: string) => {
    setAttachedMedia((prev) => {
      const target = prev.find((m) => m.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((m) => m.localId !== localId);
    });
  };

  const activeAccount = useMemo(() => {
    const selectedId = accountSelections[activePreviewPlatform];
    if (selectedId) {
      const found = accounts.find((a) => a.id === selectedId);
      if (found) return found;
    }
    return accounts.find(
      (a) => a.platform.toUpperCase() === activePreviewPlatform && (isDemoMode ? a.isDemo : !a.isDemo),
    );
  }, [accounts, accountSelections, activePreviewPlatform, isDemoMode]);

  const isVideoUrl = (url: string) => /\.(mp4|mov|m4v|avi|mkv|webm)(\?|$)/i.test(url);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            Multi-Platform Post Composer
          </h1>
          <p className="text-xs text-muted-foreground">
            Adapt content per platform, select connected accounts, preview, and publish live or schedule
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handlePostAction("DRAFT")}
            disabled={loading || hasUploadingMedia}
            className="px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Draft
          </button>
          <button
            onClick={() => handlePostAction("QUEUE")}
            disabled={loading || hasUploadingMedia || hasFailedMedia}
            className="px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Clock className="w-3.5 h-3.5 text-indigo-500" /> Add to Queue
          </button>
          <button
            onClick={() => handlePostAction("SCHEDULE")}
            disabled={loading || hasUploadingMedia || hasFailedMedia}
            className="px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <CalendarIcon className="w-3.5 h-3.5 text-emerald-500" /> Schedule Post
          </button>
          <button
            onClick={() => handlePostAction("PUBLISH_NOW")}
            disabled={loading || hasUploadingMedia || hasFailedMedia}
            className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 flex items-center gap-1.5 shadow-md shadow-primary/20 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {hasUploadingMedia
              ? "Uploading Media..."
              : isDemoMode
              ? "Publish (Demo)"
              : "Publish Live Now"}
          </button>
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* 3-Panel Responsive Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* PANEL 1: Left Settings, Platform & Connected Account Selection (3 cols) */}
        <div className="lg:col-span-3 p-5 rounded-2xl border border-border bg-card space-y-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground uppercase tracking-wider">
              Target Channels
            </span>
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                isDemoMode
                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {isDemoMode ? "Demo Mode" : "Live Mode"}
            </span>
          </div>

          <div className="space-y-2.5">
            {CHANNEL_OPTIONS.map((p) => {
              const isSelected = selectedPlatforms.includes(p.id);
              const eligibleAccounts = accounts.filter(
                (a) => a.platform.toUpperCase() === p.id && (isDemoMode ? a.isDemo : !a.isDemo),
              );

              return (
                <div key={p.id} className="space-y-1.5">
                  <div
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

                  {/* Connected Account Selector for active platform */}
                  {isSelected && (
                    <div className="pl-2 pr-1">
                      {eligibleAccounts.length > 0 ? (
                        <select
                          aria-label={`Select ${p.name} account`}
                          value={accountSelections[p.id] || ""}
                          onChange={(e) =>
                            setAccountSelections((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-[11px] font-medium focus:ring-2 focus:ring-primary focus:outline-none"
                        >
                          {eligibleAccounts.map((acc) => {
                            const via =
                              acc.authProvider === "INSTAGRAM_LOGIN"
                                ? "IG Login"
                                : acc.authProvider === "FACEBOOK_LOGIN"
                                ? "FB Login"
                                : acc.isDemo
                                ? "Demo"
                                : "Live";
                            return (
                              <option key={acc.id} value={acc.id}>
                                {acc.accountName || `@${acc.accountHandle}`} ({via} · {acc.status})
                              </option>
                            );
                          })}
                        </select>
                      ) : !isDemoMode ? (
                        <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
                          <span>No live {p.name} connected</span>
                          <Link href="/dashboard/accounts" className="font-bold underline shrink-0">
                            Connect
                          </Link>
                        </div>
                      ) : (
                        <div className="text-[10px] text-muted-foreground px-1">
                          Using workspace demo simulation account
                        </div>
                      )}
                    </div>
                  )}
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
                Timezone: {scheduleTimezone}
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

        {/* PANEL 2: Center Content Editing & Media Workspace (5 cols) */}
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

          {/* Per-platform adaptation toggle */}
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-muted/30 border border-border/70 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              Adapt caption per platform
            </span>
            <input
              type="checkbox"
              checked={adaptPerPlatform}
              onChange={(e) => setAdaptPerPlatform(e.target.checked)}
              className="rounded text-primary focus:ring-primary"
            />
          </div>

          {adaptPerPlatform && selectedPlatforms.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {selectedPlatforms.map((plat) => (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => setActivePreviewPlatform(plat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      activePreviewPlatform === plat
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {plat}
                  </button>
                ))}
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                  <span>{activePreviewPlatform} Caption</span>
                  <span>{activeCaption.length} characters</span>
                </div>
                <textarea
                  rows={7}
                  value={activeCaption}
                  onChange={(e) =>
                    updatePlatformOverride(activePreviewPlatform, { caption: e.target.value })
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-border bg-background text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary font-sans"
                  placeholder={`Write adapted copy for ${activePreviewPlatform}...`}
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-muted-foreground">
                  {activePreviewPlatform} Hashtags (optional)
                </label>
                <input
                  type="text"
                  value={activeHashtags}
                  onChange={(e) =>
                    updatePlatformOverride(activePreviewPlatform, { hashtags: e.target.value })
                  }
                  placeholder="#BrewHavenCafe #SpecialtyCoffee"
                  className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>Post Caption &amp; Copy</span>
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
          )}

          {/* Media Attachments Strip */}
          <div className="space-y-3 pt-2 border-t border-border">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-foreground">Media Attachments</span>
              <span className="text-[11px] text-muted-foreground">
                {mediaUrls.length} ready {hasUploadingMedia ? "· uploading..." : ""}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {attachedMedia.map((item) => {
                const displaySrc = item.previewUrl || item.url;
                const videoItem = item.mimeType?.startsWith("video/") || isVideoUrl(displaySrc);
                return (
                  <div
                    key={item.localId}
                    className={`relative w-20 h-20 rounded-lg overflow-hidden border group bg-muted ${
                      item.status === "FAILED"
                        ? "border-rose-500"
                        : item.status === "UPLOADING"
                        ? "border-primary"
                        : "border-border"
                    }`}
                  >
                    {videoItem ? (
                      <video src={displaySrc} className="w-full h-full object-cover" muted />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={displaySrc} alt="Attached" className="w-full h-full object-cover" />
                    )}

                    {item.status === "UPLOADING" && (
                      <div className="absolute inset-0 bg-black/65 flex flex-col items-center justify-center text-white p-1">
                        <Loader2 className="w-3.5 h-3.5 animate-spin mb-0.5" />
                        <span className="text-[9px] font-bold">{item.progress}%</span>
                      </div>
                    )}

                    {item.status === "FAILED" && (
                      <div className="absolute inset-0 bg-rose-950/80 flex flex-col items-center justify-center text-white p-1 text-center gap-1">
                        <span className="text-[9px] font-bold text-rose-200">Failed</span>
                        {item.file && (
                          <button
                            type="button"
                            onClick={() => {
                              setAttachedMedia((prev) =>
                                prev.map((m) =>
                                  m.localId === item.localId
                                    ? { ...m, status: "UPLOADING", progress: 5, error: undefined }
                                    : m,
                                ),
                              );
                              uploadMediaFile(item);
                            }}
                            className="text-[9px] underline text-white"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    )}

                    {item.status === "READY" && item.storageProvider === "SUPABASE" && (
                      <span className="absolute bottom-1 left-1 px-1 py-0.2 rounded bg-emerald-600/90 text-white text-[8px] font-bold">
                        Cloud
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => removeAttachedMedia(item.localId)}
                      className="absolute top-1 right-1 p-0.5 rounded-full bg-black/70 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}

              <label className="w-20 h-20 rounded-lg border border-dashed border-border hover:border-primary/50 flex flex-col items-center justify-center text-muted-foreground hover:text-primary transition-colors text-[10px] cursor-pointer">
                {hasUploadingMedia ? (
                  <Loader2 className="w-4 h-4 animate-spin mb-0.5" />
                ) : (
                  <Upload className="w-4 h-4 mb-0.5" />
                )}
                Upload
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => setMediaPickerOpen(true)}
                className="w-20 h-20 rounded-lg border border-dashed border-border hover:border-primary/50 flex flex-col items-center justify-center text-muted-foreground hover:text-primary transition-colors text-[10px]"
              >
                <FolderOpen className="w-4 h-4 mb-0.5" />
                Library
              </button>
            </div>

            {/* Public HTTPS URL Input for Meta APIs */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                <input
                  type="url"
                  value={externalUrlInput}
                  onChange={(e) => setExternalUrlInput(e.target.value)}
                  placeholder="https://cdn.example.com/image.jpg (public HTTPS for live Meta)"
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-border bg-background text-[11px] focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <button
                type="button"
                onClick={handleAddExternalUrl}
                disabled={urlValidationState.checking}
                className="px-3 py-1.5 rounded-lg border border-border hover:bg-muted text-[11px] font-semibold shrink-0"
              >
                {urlValidationState.checking ? "Checking..." : "Add URL"}
              </button>
            </div>
            {urlValidationState.message && (
              <p
                className={`text-[11px] ${
                  urlValidationState.valid ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"
                }`}
              >
                {urlValidationState.message}
              </p>
            )}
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

          {/* Connected account status banner for active preview */}
          {!isDemoMode && (
            <div
              className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                activeAccount && activeAccount.status === "CONNECTED"
                  ? "bg-emerald-500/5 border-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-500/10 border-amber-500/20 text-amber-700 dark:text-amber-300"
              }`}
            >
              {activeAccount && activeAccount.status === "CONNECTED" ? (
                <>
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span>
                    Publishing as <strong>{activeAccount.accountName}</strong> (@{activeAccount.accountHandle})
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    {activeAccount
                      ? `Selected account @${activeAccount.accountHandle} is ${activeAccount.status}. Reconnect in Social Accounts.`
                      : `No live ${activePreviewPlatform} account connected. Connect in Social Accounts before Live publishing.`}
                  </span>
                </>
              )}
            </div>
          )}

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
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center font-bold text-[10px] text-white">
                  {(activeAccount?.accountName || "YB").slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="font-bold text-foreground">
                    {activeAccount?.accountName || "Your Brand"}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    @{activeAccount?.accountHandle || activePreviewPlatform.toLowerCase()} •{" "}
                    {isDemoMode ? "Demo Preview" : "Live Target"}
                  </div>
                </div>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                {activePreviewPlatform}
              </span>
            </div>

            {mediaUrls.length > 0 && (
              <div className="rounded-lg overflow-hidden border border-border/50 max-h-48 bg-black/5">
                {isVideoUrl(mediaUrls[0]) ? (
                  <video src={mediaUrls[0]} controls className="w-full max-h-48" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={mediaUrls[0]}
                    alt="Post preview"
                    className="w-full h-full object-cover max-h-48"
                  />
                )}
              </div>
            )}

            <p className="text-foreground leading-relaxed whitespace-pre-wrap font-sans text-xs">
              {[activeCaption, activeHashtags].filter(Boolean).join("\n\n") ||
                "Your caption will appear here..."}
            </p>

            <div className="pt-2 border-t border-border/50 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Like</span>
              <span>Comment</span>
              <span>Share</span>
            </div>
          </div>
        </div>
      </div>

      {/* Media Library Picker Modal */}
      {mediaPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-2xl w-full max-w-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="font-bold text-foreground text-sm">Select Media from Library</h3>
              <button onClick={() => setMediaPickerOpen(false)}>
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 max-h-80 overflow-y-auto">
              {mediaLibraryLoading ? (
                <div className="col-span-full flex items-center justify-center gap-2 text-xs text-muted-foreground py-8">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading media library...
                </div>
              ) : mediaLibrary.length === 0 ? (
                <p className="col-span-full text-center text-xs text-muted-foreground py-8">
                  No media assets in library yet. Upload a file or generate one in AI Image Studio.
                </p>
              ) : (
                mediaLibrary.map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => {
                      setAttachedMedia((prev) => {
                        const cleaned = prev.filter((m) => m.localId !== "default-demo-preview");
                        if (cleaned.some((m) => m.url === asset.storageUrl)) return cleaned;
                        return [
                          ...cleaned,
                          {
                            localId: `lib-${asset.id}`,
                            mediaAssetId: asset.id,
                            url: asset.storageUrl,
                            status: "READY",
                            progress: 100,
                            storageProvider: asset.storageProvider,
                            mimeType: asset.mimeType,
                          },
                        ];
                      });
                      setMediaPickerOpen(false);
                    }}
                    className="rounded-xl border border-border hover:border-primary overflow-hidden text-left bg-background transition-all"
                  >
                    <div className="h-24 bg-muted flex items-center justify-center overflow-hidden">
                      {asset.mimeType?.startsWith("video/") ? (
                        <video src={asset.storageUrl} className="w-full h-full object-cover" muted />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={asset.storageUrl}
                          alt={asset.originalName}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-1.5 text-[10px] font-medium truncate text-foreground">
                      {asset.originalName || asset.filename}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
