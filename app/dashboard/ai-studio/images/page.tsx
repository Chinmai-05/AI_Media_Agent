"use client";

import React, { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Sparkles,
  Download,
  Sliders,
  CheckCircle2,
  ArrowRight,
  Save,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  Wand2,
  Info,
} from "lucide-react";
import { useDemoMode } from "@/components/demo-mode-context";
import type { ImageProviderStatus } from "@/lib/ai/image-providers";
import { buildImageStudioPresentation } from "@/lib/ai/image-ui-status";

function ImageStudioContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryPrompt = searchParams.get("prompt");
  const { isDemoMode, switchToDemo } = useDemoMode();

  const [prompt, setPrompt] = useState(
    queryPrompt ||
      "Warm morning sunlight streaming across a sleek glass of nitro cold brew with velvety microfoam on a rustic wooden table, shallow depth of field, 8k resolution commercial food photography"
  );
  const [visualStyle, setVisualStyle] = useState("Photorealistic");
  const [aspectRatio, setAspectRatio] = useState<"1:1" | "4:5" | "16:9" | "9:16">("1:1");
  const [overlayText, setOverlayText] = useState("Cascara Nitro • Indiranagar");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [numInferenceSteps, setNumInferenceSteps] = useState(25);
  const [seed, setSeed] = useState("");
  const [showOverlay, setShowOverlay] = useState(true);
  const [loading, setLoading] = useState(false);
  const [savedToMedia, setSavedToMedia] = useState(false);
  const [businessName, setBusinessName] = useState("Brew Haven Cafe");
  const [industry, setIndustry] = useState("Specialty Coffee & Artisan Bakery");

  const [generatedImage, setGeneratedImage] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [providerStatus, setProviderStatus] = useState<ImageProviderStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState<boolean>(false);
  const [hfPhase, setHfPhase] = useState<"waiting" | "acquired" | null>(null);

  const loadProviderStatus = useCallback(async (signal?: AbortSignal) => {
    setStatusLoading(true);
    try {
      const modeParam = isDemoMode ? "DEMO" : "LIVE";
      const res = await fetch(`/api/ai/image?mode=${modeParam}`, {
        signal,
        cache: "no-store",
      });
      if (res.ok) {
        const data: ImageProviderStatus = await res.json();
        setProviderStatus(data);
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        console.warn("Could not inspect image provider status:", err);
      }
    } finally {
      setStatusLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    const controller = new AbortController();
    loadProviderStatus(controller.signal);
    return () => controller.abort();
  }, [loadProviderStatus]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadWorkspaceInfo() {
      try {
        const res = await fetch("/api/workspaces", { signal: controller.signal });
        if (res.ok) {
          const resp = await res.json();
          const data = resp?.workspace || resp;
          if (data?.businessProfile?.businessName || data?.name) {
            setBusinessName(data.businessProfile?.businessName || data.name);
          }
          if (data?.businessProfile?.industry) {
            setIndustry(data.businessProfile.industry);
          }
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          console.warn("Could not load workspace profile:", err);
        }
      }
    }
    loadWorkspaceInfo();
    return () => controller.abort();
  }, []);

  const samplePrompts = [
    {
      title: "Nitro Pour & Foam",
      prompt: "Warm morning sunlight streaming across a sleek glass of nitro cold brew with velvety microfoam on a rustic wooden table, shallow depth of field, 8k resolution commercial food photography",
      style: "Photorealistic",
      aspectRatio: "1:1" as const,
      overlay: "Cascara Nitro • Indiranagar",
    },
    {
      title: "Espresso Craft",
      prompt: "Modern minimalist espresso bar counter with brass portafilters, steam rising, warm ambient pendant lights, slate background, editorial magazine photography",
      style: "Editorial Magazine",
      aspectRatio: "16:9" as const,
      overlay: "Single Origin Roasts",
    },
    {
      title: "Artisan Pastry",
      prompt: "Golden flaky almond croissant and warm cappuccino with intricate latte art on a marble cafe bistro table, soft morning shadows",
      style: "Modern Commercial",
      aspectRatio: "4:5" as const,
      overlay: "Fresh Daily • 7:00 AM",
    },
    {
      title: "Summer Splash Story",
      prompt: "Ice cubes dropping with dynamic water and coffee splash into a tall iced caramel latte, high speed photography, studio lighting",
      style: "Luxury Cinematic",
      aspectRatio: "9:16" as const,
      overlay: "Beat The Heat",
    },
  ];

  const handleGenerateImage = async () => {
    if (loading) return;
    setError(null);
    setLoading(true);
    setSavedToMedia(false);
    let phaseTimer: ReturnType<typeof setTimeout> | null = null;
    if (!isDemoMode && providerStatus?.provider === "huggingface") {
      setHfPhase("waiting");
      phaseTimer = setTimeout(() => setHfPhase("acquired"), 2500);
    } else {
      setHfPhase(null);
    }
    try {
      const res = await fetch("/api/ai/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          visualStyle,
          aspectRatio,
          overlayText: showOverlay ? overlayText : undefined,
          negativePrompt,
          numInferenceSteps,
          seed: seed ? Number(seed) : undefined,
          mode: isDemoMode ? "DEMO" : "LIVE",
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setGeneratedImage(data);
        if (data.mediaAssetId) {
          setSavedToMedia(true);
        }
      } else {
        setError(data.error || "Image generation failed");
        if (data.state || data.provider) {
          setProviderStatus((prev) => ({
            mode: isDemoMode ? "DEMO" : "LIVE",
            provider: data.provider || prev?.provider || "unconfigured",
            displayName: prev?.displayName || "Live Image Provider",
            shortLabel: prev?.shortLabel || "Image Service",
            configured:
              data.code !== "COLAB_CONFIG_MISSING" &&
              data.code !== "HF_CONFIG_MISSING" &&
              data.code !== "AI_IMAGE_KEY_MISSING",
            reachable: false,
            state: data.state || "offline",
            missingEnvVars: Array.isArray(data.missingEnvVars) ? data.missingEnvVars : [],
            message: data.error || "Image generation failed",
          }));
        }
      }
    } catch (e: any) {
      console.error("Image generation failed:", e);
      setError(e.message || "Image generation request failed");
    } finally {
      if (phaseTimer) clearTimeout(phaseTimer);
      setHfPhase(null);
      setLoading(false);
    }
  };

  const handleSaveToMedia = async () => {
    if (!generatedImage?.url || loading) return;
    if (generatedImage.mediaAssetId) {
      setSavedToMedia(true);
      setTimeout(() => setSavedToMedia(false), 2500);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: `ai-gen-${Date.now()}.png`,
          url: generatedImage.url,
          tags: `${visualStyle}, AI Generated, ${aspectRatio}, ${isDemoMode ? "DEMO" : "LIVE"}`,
          sourceType: "AI_IMAGE",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to save generated image to media library.");
        return;
      }
      if (data.asset?.id) {
        setGeneratedImage((prev: any) => ({
          ...prev,
          mediaAssetId: data.asset.id,
          url: data.asset.storageUrl || prev.url,
          storageProvider: data.asset.storageProvider,
        }));
      }
      setSavedToMedia(true);
      setTimeout(() => setSavedToMedia(false), 2500);
    } catch (e: any) {
      console.error("Failed to save media asset:", e);
      setError(e?.message || "Failed to save media asset.");
    } finally {
      setLoading(false);
    }
  };

  const handleAttachToPost = () => {
    if (!generatedImage?.url) return;
    localStorage.setItem(
      "social_ai_composer_attached_image",
      JSON.stringify({
        url: generatedImage.url,
        mediaAssetId: generatedImage.mediaAssetId || null,
        caption: overlayText,
      })
    );
    router.push("/dashboard/posts/new");
  };

  const presentation = buildImageStudioPresentation({
    isDemoMode,
    status: providerStatus,
    statusLoading,
    lastError: error,
    generationPhase: hfPhase,
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-500/10 text-violet-500 text-xs font-semibold mb-1">
            <Sparkles className="w-3.5 h-3.5" />
            AI Image Studio & Creative Canvas
          </div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            Creative Visual Designer
          </h1>
          <p className="text-xs text-muted-foreground">
            Generate, customize, and overlay on-brand visuals tailored for feed posts and stories for {businessName}
          </p>
        </div>

        {/* Dynamic Mode & Provider Status Badge */}
        <span
          className={`text-xs font-semibold px-3 py-1.5 rounded-full border flex items-center gap-1.5 shadow-sm ${
            presentation.badgeVariant === "ready"
              ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
              : presentation.badgeVariant === "error"
              ? "bg-destructive/10 border-destructive/20 text-destructive"
              : "bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400"
          }`}
        >
          {presentation.badgeVariant === "ready" ? (
            <ShieldCheck className="w-3.5 h-3.5" />
          ) : (
            <ShieldAlert className="w-3.5 h-3.5" />
          )}
          {presentation.badgeLabel}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Image Generation Parameters */}
        <div className="lg:col-span-5 p-6 rounded-2xl border border-border bg-card space-y-5">
          <div className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Image Parameters</span>
            <Sliders className="w-4 h-4 text-violet-500" />
          </div>

          {/* Quick Inspiration Pills */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-muted-foreground">Quick Inspiration Presets</label>
            <div className="grid grid-cols-2 gap-2">
              {samplePrompts.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setPrompt(p.prompt);
                    setVisualStyle(p.style);
                    setAspectRatio(p.aspectRatio);
                    setOverlayText(p.overlay);
                  }}
                  className="p-2 text-left rounded-lg border border-border/80 hover:border-violet-500/40 bg-background text-[11px] hover:bg-violet-500/5 transition-colors"
                >
                  <div className="font-semibold text-foreground truncate">{p.title}</div>
                  <div className="text-muted-foreground text-[10px]">{p.aspectRatio} • {p.style}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Visual Description Prompt
              </label>
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs focus:ring-2 focus:ring-primary focus:outline-none leading-relaxed"
                placeholder="Describe lighting, subject, angles, mood..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Negative prompt (optional)</label>
                <input value={negativePrompt} onChange={(e) => setNegativePrompt(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs" placeholder="blurry, distorted text" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-muted-foreground">Steps (10–40)<input type="number" min={10} max={40} value={numInferenceSteps} onChange={(e) => setNumInferenceSteps(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded-lg border border-border bg-background text-xs" /></label>
                <label className="text-xs text-muted-foreground">Seed (optional)<input type="number" min={0} max={2147483647} value={seed} onChange={(e) => setSeed(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-border bg-background text-xs" placeholder="Random" /></label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Visual Style
                </label>
                <select
                  value={visualStyle}
                  onChange={(e) => setVisualStyle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-medium focus:ring-2 focus:ring-primary focus:outline-none"
                >
                  <option>Photorealistic</option>
                  <option>Minimal & Clean</option>
                  <option>Editorial Magazine</option>
                  <option>Modern Commercial</option>
                  <option>Product Photography</option>
                  <option>Illustration</option>
                  <option>Festive & Warm</option>
                  <option>Luxury Cinematic</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Aspect Ratio
                </label>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-medium focus:ring-2 focus:ring-primary focus:outline-none"
                >
                  <option value="1:1">1:1 Square (Instagram Feed)</option>
                  <option value="4:5">4:5 Portrait (Facebook/Insta)</option>
                  <option value="16:9">16:9 Landscape (X/LinkedIn)</option>
                  <option value="9:16">9:16 Story / Reel</option>
                </select>
              </div>
            </div>

            {/* Creative Canvas Overlays */}
            <div className="p-4 rounded-xl border border-border/70 bg-muted/20 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  Branded Text Overlay
                </span>
                <input
                  type="checkbox"
                  checked={showOverlay}
                  onChange={(e) => setShowOverlay(e.target.checked)}
                  className="rounded text-primary focus:ring-primary"
                />
              </div>

              {showOverlay && (
                <input
                  type="text"
                  value={overlayText}
                  onChange={(e) => setOverlayText(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-xs focus:ring-2 focus:ring-primary focus:outline-none"
                  placeholder="e.g. Weekend Special Pour"
                />
              )}
            </div>

            {/* Engine Information Notice */}
            <div
              className={`p-3 rounded-xl border text-[11px] flex items-start justify-between gap-2 ${
                presentation.badgeVariant === "error"
                  ? "bg-destructive/10 border-destructive/20 text-destructive"
                  : presentation.badgeVariant === "warning" && !isDemoMode
                  ? "bg-amber-500/10 border-amber-500/20 text-amber-700 dark:text-amber-300"
                  : "bg-muted/40 border-border/70 text-muted-foreground"
              }`}
            >
              <div className="flex items-start gap-2">
                <Info className="w-4 h-4 text-violet-500 shrink-0 mt-0.5" />
                <span>{presentation.infoMessage}</span>
              </div>
              {presentation.showRecheck && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    loadProviderStatus();
                  }}
                  disabled={statusLoading}
                  className="shrink-0 px-2 py-1 rounded-md border border-border/70 bg-background/60 hover:bg-background text-[10px] font-semibold text-foreground transition-colors disabled:opacity-50"
                >
                  {statusLoading ? "Checking..." : "Recheck"}
                </button>
              )}
            </div>

            {!isDemoMode && !presentation.canGenerate && !error && presentation.showSwitchToDemo && (
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => switchToDemo()}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-xs font-semibold hover:bg-amber-500/20 transition-colors"
                >
                  Switch to Demo Mode to test freely
                </button>
              </div>
            )}

            {error && (
              <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs leading-relaxed space-y-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  Generation Notice
                </div>
                <div>{error}</div>
                {!isDemoMode && (
                  <button
                    type="button"
                    onClick={() => switchToDemo()}
                    className="mt-1 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 font-semibold hover:bg-amber-500/20 transition-colors flex items-center gap-1"
                  >
                    Switch to Demo Mode to test freely
                  </button>
                )}
              </div>
            )}

            <button
              onClick={handleGenerateImage}
              disabled={loading || !presentation.canGenerate}
              className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-all flex items-center justify-center gap-2 shadow-md shadow-violet-600/20 disabled:opacity-50"
            >
              <Wand2 className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              {loading ? presentation.generatingLabel : presentation.generateButtonLabel}
            </button>
          </div>
        </div>

        {/* Right Column: Visual Canvas Preview & Actions */}
        <div className="lg:col-span-7 space-y-4">
          <div className="p-6 rounded-2xl border border-border bg-card space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <span className="text-xs font-bold text-foreground">
                Creative Canvas ({aspectRatio})
              </span>
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span>Style: {visualStyle}</span>
                <span>•</span>
                <span className="font-semibold text-foreground">{generatedImage?.provider || "AI Engine"}</span>
              </div>
            </div>

            {/* Visual Canvas Display */}
            <div className="relative mx-auto rounded-xl overflow-hidden border border-border shadow-lg bg-black flex items-center justify-center max-h-[460px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {generatedImage?.url ? <img
                src={generatedImage?.url}
                alt={prompt}
                className="w-full h-full object-cover max-h-[460px]"
              /> : <div className="min-h-72 w-full flex items-center justify-center text-sm text-muted-foreground">Your generated image will appear here.</div>}

              {/* Dynamic Text Overlay */}
              {showOverlay && overlayText && (
                <div className="absolute bottom-4 left-4 right-4 p-3 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 text-white flex items-center justify-between">
                  <div className="text-xs font-bold tracking-tight">{overlayText}</div>
                  <div className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-indigo-600 text-white">
                    {businessName}
                  </div>
                </div>
              )}
            </div>

            {/* Attribution / Mode & Storage status note */}
            {(generatedImage?.attribution || generatedImage?.storageProvider) && (
              <div className="flex flex-wrap items-center justify-center gap-2 text-[10px] text-muted-foreground">
                {generatedImage?.storageProvider === "SUPABASE" && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold">
                    Stored in Supabase HTTPS · Instagram Ready
                  </span>
                )}
                {generatedImage?.attribution && <span>{generatedImage.attribution}</span>}
              </div>
            )}

            {/* Action Buttons */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleSaveToMedia}
                  disabled={loading}
                  className="px-4 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted flex items-center gap-1.5 transition-colors"
                >
                  {savedToMedia ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">Saved to Media!</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      Save to Media
                    </>
                  )}
                </button>

                <a
                  href={generatedImage?.url}
                  target="_blank"
                  rel="noreferrer"
                  download
                  className="px-4 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </a>

                <button
                  onClick={handleGenerateImage}
                  disabled={loading}
                  title="Regenerate with current settings"
                  className="p-2 rounded-xl border border-border text-xs hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
              </div>

              <button
                onClick={handleAttachToPost}
                className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 flex items-center gap-1.5 shadow-md shadow-primary/20 transition-all"
              >
                Attach to New Post <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AIImageStudioPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-muted-foreground">Loading Studio...</div>}>
      <ImageStudioContent />
    </Suspense>
  );
}
