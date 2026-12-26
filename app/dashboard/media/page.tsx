"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  FolderOpen,
  Upload,
  Search,
  Trash2,
  Video,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Cloud,
  X,
} from "lucide-react";

interface PendingUpload {
  tempId: string;
  file: File;
  previewUrl: string;
  isVideo: boolean;
  progress: number;
  status: "UPLOADING" | "FAILED";
  error?: string;
}

const ALLOWED_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
];

function uploadFileWithProgress(
  file: File,
  tags: string,
  onProgress: (pct: number) => void,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/media");
    xhr.timeout = 95_000;

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300 && data.asset) {
          onProgress(100);
          resolve(data);
        } else {
          reject(new Error(data.error || `Upload failed (HTTP ${xhr.status}).`));
        }
      } catch {
        reject(new Error(`Upload failed with invalid server response (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error("Network error while uploading media."));
    xhr.ontimeout = () => reject(new Error("Media upload timed out. Try a smaller file or check your connection."));

    const formData = new FormData();
    formData.append("file", file);
    formData.append("tags", tags);
    xhr.send(formData);
  });
}

export default function MediaLibraryPage() {
  const router = useRouter();
  const [media, setMedia] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [pendingUploads, setPendingUploads] = useState<PendingUpload[]>([]);
  const [uploadBannerError, setUploadBannerError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchMedia = useCallback(async (typeVal: string, queryVal: string) => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      let url = `/api/media?type=${typeVal}`;
      if (queryVal.trim()) url += `&search=${encodeURIComponent(queryVal.trim())}`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const data = await res.json();
        setMedia(data.media || []);
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        console.error(e);
      }
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchMedia(filterType, searchQuery);
    }, searchQuery ? 250 : 0);
    return () => clearTimeout(timer);
  }, [filterType, searchQuery, fetchMedia]);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const processSingleUpload = async (pending: PendingUpload) => {
    try {
      const data = await uploadFileWithProgress(
        pending.file,
        "Uploaded via Dashboard",
        (pct) => {
          setPendingUploads((prev) =>
            prev.map((item) => (item.tempId === pending.tempId ? { ...item, progress: pct } : item)),
          );
        },
      );

      // Clean up optimistic preview & prepend returned asset without forcing a full reload
      URL.revokeObjectURL(pending.previewUrl);
      setPendingUploads((prev) => prev.filter((item) => item.tempId !== pending.tempId));
      setMedia((prev) => {
        const withoutDup = prev.filter((m) => m.id !== data.asset.id);
        return [data.asset, ...withoutDup];
      });
    } catch (err: any) {
      const message = err?.message || "Upload failed.";
      setPendingUploads((prev) =>
        prev.map((item) =>
          item.tempId === pending.tempId
            ? { ...item, status: "FAILED", error: message }
            : item,
        ),
      );
      setUploadBannerError(message);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    setUploadBannerError(null);

    const newPendings: PendingUpload[] = [];
    for (const file of files) {
      if (!ALLOWED_TYPES.includes(file.type)) {
        setUploadBannerError(
          `Unsupported file "${file.name}" (${file.type || "unknown"}). Use JPG, PNG, WEBP, GIF, MP4, or MOV.`,
        );
        continue;
      }
      const isVideo = file.type.startsWith("video/");
      const maxBytes = isVideo ? 50 * 1024 * 1024 : 15 * 1024 * 1024;
      if (file.size > maxBytes) {
        setUploadBannerError(
          `"${file.name}" exceeds the ${isVideo ? "50MB video" : "15MB image"} upload limit.`,
        );
        continue;
      }

      // Avoid duplicate in-flight upload of identical name+size
      const alreadyUploading = pendingUploads.some(
        (p) => p.status === "UPLOADING" && p.file.name === file.name && p.file.size === file.size,
      );
      if (alreadyUploading) continue;

      const previewUrl = URL.createObjectURL(file);
      newPendings.push({
        tempId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl,
        isVideo,
        progress: 5,
        status: "UPLOADING",
      });
    }

    if (newPendings.length === 0) return;
    setPendingUploads((prev) => [...newPendings, ...prev]);

    // Upload files concurrently
    await Promise.all(newPendings.map((p) => processSingleUpload(p)));
  };

  const handleRetryPending = (pending: PendingUpload) => {
    setUploadBannerError(null);
    const resetItem: PendingUpload = { ...pending, status: "UPLOADING", progress: 5, error: undefined };
    setPendingUploads((prev) =>
      prev.map((item) => (item.tempId === pending.tempId ? resetItem : item)),
    );
    processSingleUpload(resetItem);
  };

  const handleDismissPending = (tempId: string) => {
    setPendingUploads((prev) => {
      const target = prev.find((p) => p.tempId === tempId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.tempId !== tempId);
    });
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this media asset?")) return;
    const snapshot = media;
    setMedia((prev) => prev.filter((m) => m.id !== id));
    try {
      const res = await fetch("/api/media", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        setMedia(snapshot);
        const err = await res.json().catch(() => ({}));
        setUploadBannerError(err.error || "Failed to delete media asset.");
      }
    } catch (e: any) {
      setMedia(snapshot);
      setUploadBannerError(e?.message || "Network error deleting asset.");
    }
  };

  const handleUseInPost = (asset: any) => {
    localStorage.setItem(
      "social_ai_composer_attached_image",
      JSON.stringify({
        url: asset.storageUrl,
        mediaAssetId: asset.id,
        storageProvider: asset.storageProvider,
        mimeType: asset.mimeType,
      }),
    );
    router.push("/dashboard/posts/new");
  };

  const uploadingCount = pendingUploads.filter((p) => p.status === "UPLOADING").length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight flex items-center gap-2">
            <FolderOpen className="w-6 h-6 text-primary" />
            Media &amp; Asset Library
          </h1>
          <p className="text-xs text-muted-foreground">
            Upload images &amp; videos directly to cloud storage for Instagram, Facebook, and LinkedIn publishing
          </p>
        </div>

        {/* Upload Button */}
        <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all shadow-md shadow-primary/20 cursor-pointer">
          {uploadingCount > 0 ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Upload className="w-4 h-4" />
          )}
          {uploadingCount > 0 ? `Uploading (${uploadingCount})...` : "Upload Media Asset"}
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime"
            onChange={handleFileUpload}
            className="hidden"
          />
        </label>
      </div>

      {uploadBannerError && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{uploadBannerError}</span>
          </div>
          <button onClick={() => setUploadBannerError(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filters Strip */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          {(["all", "image", "video"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                filterType === t
                  ? "bg-primary text-primary-foreground shadow"
                  : "bg-muted/50 text-muted-foreground hover:text-foreground"
              }`}
            >
              {t === "all" ? "All Media" : t === "image" ? "Images" : "Videos"}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search filenames, tags..."
            className="pl-8 pr-3 py-1.5 rounded-lg border border-border bg-background text-xs w-56 focus:ring-2 focus:ring-primary focus:outline-none"
          />
        </div>
      </div>

      {/* Media Grid */}
      {loading && media.length === 0 && pendingUploads.length === 0 ? (
        <div className="py-12 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading media library...
        </div>
      ) : media.length === 0 && pendingUploads.length === 0 ? (
        <div className="py-16 rounded-2xl border border-dashed border-border text-center space-y-2">
          <FolderOpen className="w-8 h-8 text-muted-foreground mx-auto" />
          <h3 className="text-sm font-bold text-foreground">No media assets found</h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            Upload JPG, PNG, MP4, or MOV files directly to cloud storage to attach to your posts.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {/* Immediate Optimistic Upload Cards */}
          {pendingUploads.map((item) => (
            <div
              key={item.tempId}
              className="rounded-2xl border border-primary/40 bg-card overflow-hidden flex flex-col justify-between shadow-sm"
            >
              <div className="h-44 bg-muted/40 relative overflow-hidden flex items-center justify-center">
                {item.isVideo ? (
                  <video src={item.previewUrl} className="w-full h-full object-cover opacity-70" muted />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    className="w-full h-full object-cover opacity-70"
                  />
                )}

                <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center p-3 text-white text-center gap-2">
                  {item.status === "UPLOADING" ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin text-primary" />
                      <span className="text-[11px] font-semibold">Uploading {item.progress}%</span>
                      <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
                        <div
                          className="h-full bg-primary transition-all duration-150"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-5 h-5 text-rose-400" />
                      <span className="text-[11px] font-semibold text-rose-200 line-clamp-2">
                        {item.error || "Upload failed"}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="p-3 space-y-2">
                <div className="truncate text-xs font-bold text-foreground">{item.file.name}</div>
                {item.status === "FAILED" ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleRetryPending(item)}
                      className="flex-1 py-1 rounded-lg bg-primary text-primary-foreground text-[11px] font-semibold"
                    >
                      Retry
                    </button>
                    <button
                      onClick={() => handleDismissPending(item.tempId)}
                      className="px-2 py-1 rounded-lg border border-border text-[11px] text-muted-foreground"
                    >
                      Dismiss
                    </button>
                  </div>
                ) : (
                  <div className="text-[10px] text-primary font-medium">
                    Saving to storage...
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Persisted Media Assets */}
          {media.map((asset) => {
            const isSupabase = asset.storageProvider === "SUPABASE" || String(asset.storageUrl || "").includes("supabase.co");
            const isLocal = String(asset.storageUrl || "").startsWith("/uploads/");
            const isFailed = asset.uploadStatus === "FAILED";

            return (
              <div
                key={asset.id}
                className="rounded-2xl border border-border bg-card overflow-hidden group shadow-xs flex flex-col justify-between"
              >
                {/* Media Preview */}
                <div className="h-44 bg-muted/40 relative overflow-hidden flex items-center justify-center">
                  {asset.mimeType?.startsWith("video/") ? (
                    <video
                      src={asset.storageUrl}
                      preload="metadata"
                      controls
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={asset.storageUrl}
                      alt={asset.originalName || asset.filename}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  )}

                  {/* Storage Status Pill */}
                  <div className="absolute top-2 left-2">
                    {isFailed ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600/90 text-white text-[10px] font-semibold">
                        <AlertCircle className="w-3 h-3" /> Failed
                      </span>
                    ) : isSupabase ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600/90 text-white text-[10px] font-semibold">
                        <Cloud className="w-3 h-3" /> Supabase
                      </span>
                    ) : isLocal ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-600/90 text-white text-[10px] font-semibold">
                        Local
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-semibold">
                        <CheckCircle2 className="w-3 h-3" /> Ready
                      </span>
                    )}
                  </div>

                  <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => handleDelete(asset.id)}
                      className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-rose-600 transition-colors"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Metadata & Actions */}
                <div className="p-3 space-y-2">
                  <div className="truncate text-xs font-bold text-foreground">
                    {asset.originalName || asset.filename}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>
                      {asset.sizeBytes > 0 ? `${(asset.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : "URL Asset"}
                    </span>
                    <span>Used {asset.usageCount || 0} times</span>
                  </div>

                  <button
                    disabled={isFailed}
                    onClick={() => handleUseInPost(asset)}
                    className="w-full py-1.5 rounded-lg border border-border hover:bg-muted text-[11px] font-semibold text-foreground transition-colors disabled:opacity-50"
                  >
                    Use in New Post
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
