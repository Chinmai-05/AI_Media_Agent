"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Wand2,
  Sparkles,
  Copy,
  Check,
  ArrowRight,
  RefreshCw,
  Scissors,
  Maximize2,
  Smile,
  Zap,
  Image as ImageIcon,
  CheckCircle2,
  Sliders,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Tag,
  Gift,
  Building,
  Edit3,
} from "lucide-react";
import { useDemoMode } from "@/components/demo-mode-context";
import { PLATFORM_LIMITS } from "@/lib/publishing/limits";

export default function AIStudioPage() {
  const router = useRouter();
  const { isDemoMode, isLoading: demoLoading } = useDemoMode();

  // Primary Inputs
  const [topic, setTopic] = useState("Weekend Cascara Nitro Cold Brew Launch");
  const [contentType, setContentType] = useState("Promotional post");
  const [objective, setObjective] = useState("Drive footfall and beverage awareness");
  const [targetAudience, setTargetAudience] = useState("College students and remote devs");
  const [tone, setTone] = useState("Friendly, modern, energetic");
  const [callToAction, setCallToAction] = useState("Visit our Indiranagar cafe or tap link in bio");
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([
    "INSTAGRAM",
    "LINKEDIN",
    "X",
  ]);

  // Advanced Brand & Offer Inputs
  const [businessName, setBusinessName] = useState("");
  const [businessDescription, setBusinessDescription] = useState("");
  const [industry, setIndustry] = useState("");
  const [keywords, setKeywords] = useState("");
  const [offerDetails, setOfferDetails] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Execution & Output State
  const [loading, setLoading] = useState(false);
  const [refining, setRefining] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedDraft, setSavedDraft] = useState(false);
  const [savedPostId, setSavedPostId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generatedResult, setGeneratedResult] = useState<any>(null);
  const [selectedPlatformTab, setSelectedPlatformTab] = useState("INSTAGRAM");

  // Load workspace defaults once on mount
  useEffect(() => {
    const controller = new AbortController();
    async function loadWorkspaceData() {
      try {
        const res = await fetch("/api/workspaces", { signal: controller.signal });
        if (res.ok) {
          const data = await res.json();
          const ws = data?.workspace || data;
          if (ws?.businessProfile?.businessName) {
            setBusinessName(ws.businessProfile.businessName);
          }
          if (ws?.businessProfile?.description) {
            setBusinessDescription(ws.businessProfile.description);
          }
          if (ws?.businessProfile?.industry) {
            setIndustry(ws.businessProfile.industry);
          }
          if (ws?.businessProfile?.targetAudience) {
            setTargetAudience(ws.businessProfile.targetAudience);
          }
          if (ws?.brandKit?.brandTone) {
            setTone(ws.brandKit.brandTone);
          }
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          console.warn("Could not load workspace profile defaults:", err);
        }
      }
    }

    loadWorkspaceData();
    return () => controller.abort();
  }, []);

  // Wait until demo mode resolves before auto-generating an initial Demo preview
  useEffect(() => {
    if (!demoLoading && isDemoMode && !generatedResult && !loading) {
      handleGenerate();
    }
  }, [demoLoading, isDemoMode]);

  const togglePlatform = (plat: string) => {
    setSelectedPlatforms((prev) =>
      prev.includes(plat) ? prev.filter((p) => p !== plat) : [...prev, plat]
    );
  };

  const handleGenerate = async () => {
    setError(null);
    setLoading(true);
    setSavedDraft(false);
    try {
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic,
          contentType,
          objective,
          targetAudience,
          tone,
          callToAction,
          businessName,
          businessDescription,
          industry,
          keywords: keywords ? keywords.split(",").map((k) => k.trim()) : undefined,
          offerDetails: offerDetails || undefined,
          platforms: selectedPlatforms.length ? selectedPlatforms : ["INSTAGRAM"],
          mode: isDemoMode ? "DEMO" : "LIVE",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const provider = data.provider && data.model ? `${data.provider} (${data.model})` : "AI provider";
        setError(data.error || `${provider} generation failed (HTTP ${res.status}). Check the server configuration and try again.`);
      } else {
        setGeneratedResult(data);
        setSavedPostId(null); // Reset draft ID for new generation
        if (data.platformVariants?.length) {
          setSelectedPlatformTab(data.platformVariants[0].platform);
        }
      }
    } catch (e: any) {
      console.error("AI generation failed:", e);
      setError(e.message || "Network error contacting AI generation service.");
    } finally {
      setLoading(false);
    }
  };

  const handleRefine = async (action: string) => {
    if (!generatedResult) return;
    setRefining(true);
    setError(null);
    try {
      const activeVariant =
        generatedResult.platformVariants?.find(
          (v: any) => v.platform === selectedPlatformTab
        ) || generatedResult.platformVariants?.[0];

      const res = await fetch("/api/ai/refine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: activeVariant.caption,
          action,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setGeneratedResult((prev: any) => ({
          ...prev,
          platformVariants: prev.platformVariants.map((v: any) =>
            v.platform === selectedPlatformTab
              ? { ...v, caption: data.text, characterCount: data.text.length }
              : v
          ),
        }));
      }
    } catch (e: any) {
      console.error(e);
      setError("Failed to refine text. Please try again.");
    } finally {
      setRefining(false);
    }
  };

  const handleUpdateActiveCaption = (newCaption: string) => {
    if (!generatedResult) return;
    setGeneratedResult((prev: any) => ({
      ...prev,
      platformVariants: prev.platformVariants.map((v: any) =>
        v.platform === selectedPlatformTab
          ? { ...v, caption: newCaption, characterCount: newCaption.length }
          : v
      ),
    }));
  };

  const handleCopy = () => {
    const activeVariant =
      generatedResult.platformVariants?.find(
        (v: any) => v.platform === selectedPlatformTab
      ) || generatedResult.platformVariants?.[0];

    if (activeVariant) {
      navigator.clipboard.writeText(
        `${activeVariant.caption}\n\n${activeVariant.hashtags?.join(" ") || ""}`
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSaveDraft = async () => {
    if (!generatedResult) return;
    setLoading(true);
    setError(null);
    try {
      const activeVariant =
        generatedResult.platformVariants?.find(
          (v: any) => v.platform === selectedPlatformTab
        ) || generatedResult.platformVariants?.[0];

      // If draft was already created in this session, update it via PATCH to prevent duplicates
      if (savedPostId) {
        const updateRes = await fetch(`/api/posts/${savedPostId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: generatedResult.headline,
            content: activeVariant.caption,
            variants: generatedResult.platformVariants,
          }),
        });

        if (updateRes.ok) {
          setSavedDraft(true);
          setTimeout(() => setSavedDraft(false), 3000);
        } else {
          const errData = await updateRes.json().catch(() => ({}));
          setError(errData.error || "Failed to update draft post.");
        }
      } else {
        // Create new draft post
        const res = await fetch("/api/posts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: generatedResult.headline,
            content: activeVariant.caption,
            platforms: generatedResult.platformVariants?.map((v: any) => v.platform) || [
              selectedPlatformTab,
            ],
            action: "DRAFT",
            variants: generatedResult.platformVariants,
          }),
        });

        if (res.ok) {
          const data = await res.json();
          if (data.post?.id) {
            setSavedPostId(data.post.id);
          }
          setSavedDraft(true);
          setTimeout(() => setSavedDraft(false), 3000);
        } else {
          const errData = await res.json().catch(() => ({}));
          setError(errData.error || "Failed to save draft post.");
        }
      }
    } catch (e: any) {
      console.error("Draft save failed:", e);
      setError(e.message || "Failed to save draft post.");
    } finally {
      setLoading(false);
    }
  };

  const handleOpenInComposer = () => {
    const activeVariant =
      generatedResult.platformVariants?.find(
        (v: any) => v.platform === selectedPlatformTab
      ) || generatedResult.platformVariants?.[0];

    localStorage.setItem(
      "social_ai_composer_prefill",
      JSON.stringify({
        title: generatedResult.headline,
        content: activeVariant.caption,
        platforms: selectedPlatforms,
        variants: generatedResult.platformVariants,
      })
    );
    router.push("/dashboard/posts/new");
  };

  const activeVariant =
    generatedResult?.platformVariants?.find(
      (v: any) => v.platform === selectedPlatformTab
    ) || generatedResult?.platformVariants?.[0];

  const currentPlatformLimit =
    (PLATFORM_LIMITS as any)[selectedPlatformTab]?.maxCharacters || 2200;
  const currentLength = activeVariant?.caption?.length || 0;
  const isOverLimit = currentLength > currentPlatformLimit;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold mb-1">
            <Sparkles className="w-3.5 h-3.5" />
            AI Content Studio
          </div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            Multi-Platform Campaign Generator
          </h1>
          <p className="text-xs text-muted-foreground">
            Generate high-converting headlines, hooks, structured captions, and platform variants in seconds
          </p>
          <Link href="/dashboard/ai-studio/video-script" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            Create a Video Script →
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`text-xs font-semibold px-3 py-1 rounded-full border flex items-center gap-1.5 ${isDemoMode
                ? "bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400"
                : "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
              }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${isDemoMode ? "bg-amber-500" : "bg-emerald-500"
                }`}
            />
            {isDemoMode ? "Demo Mode Active" : "Live Mode Active"}
          </span>

          {generatedResult && (
            <span className="text-xs font-medium px-3 py-1 rounded-full bg-muted border border-border text-muted-foreground flex items-center gap-1.5">
              Provider: {generatedResult.provider} ({generatedResult.model})
            </span>
          )}
        </div>
      </div>

      {/* Actionable Error Alert */}
      {error && (
        <div className="p-4 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive text-xs space-y-1.5 shadow-sm">
          <div className="flex items-center gap-2 font-bold text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>AI Generation Error</span>
          </div>
          <p className="leading-relaxed">{error}</p>
          {!isDemoMode && (error.includes("AI_TEXT_API_KEY") || error.includes("GROQ_API_KEY")) && (
            <div className="pt-1.5 text-[11px] text-muted-foreground border-t border-destructive/10">
              💡 <strong>Configuration Tip:</strong> Set the server-side key for your configured provider (`AI_TEXT_API_KEY` or `GROQ_API_KEY`) and set <code className="px-1 py-0.5 rounded bg-muted">AI_TEXT_PROVIDER</code> to <code>gemini</code>, <code>openai</code>, <code>openrouter</code>, or <code>groq</code> in your <code className="px-1 py-0.5 rounded bg-muted">.env</code> file, or toggle to <strong>Demo Mode</strong> using the shield switch in the top bar.
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Input Configuration Form */}
        <div className="lg:col-span-5 p-6 rounded-2xl border border-border bg-card space-y-5">
          <div className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Campaign Parameters</span>
            <Sliders className="w-4 h-4 text-primary" />
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Campaign Topic or Promotion <span className="text-destructive">*</span>
              </label>
              <textarea
                rows={2}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="e.g. 20% Off Weekend Cold Brews at our Indiranagar Cafe"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Content Type
                </label>
                <select
                  value={contentType}
                  onChange={(e) => setContentType(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-medium focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option>Promotional post</option>
                  <option>Product announcement</option>
                  <option>Engagement post</option>
                  <option>Behind-the-scenes post</option>
                  <option>Educational post</option>
                  <option>Customer testimonial draft</option>
                  <option>Event announcement</option>
                  <option>Festival greeting</option>
                  <option>Informational carousel</option>
                  <option>Arbaz Alam</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Brand Voice Tone
                </label>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-medium focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option>Friendly, modern, energetic</option>
                  <option>Professional, authoritative</option>
                  <option>Witty, casual, humorous</option>
                  <option>Sensory, mouth-watering</option>
                  <option>Inspiring, community-focused</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Target Audience
              </label>
              <input
                type="text"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="e.g. College students and young professionals"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Campaign Goal / Objective
              </label>
              <input
                type="text"
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="e.g. Drive footfall, engagement, or conversions"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Call to Action (CTA)
              </label>
              <input
                type="text"
                value={callToAction}
                onChange={(e) => setCallToAction(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="e.g. Visit our Indiranagar cafe or tap link in bio"
              />
            </div>

            {/* Target Channels Multi-Select */}
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
                Target Channels for Custom Variants
              </label>
              <div className="flex flex-wrap gap-2">
                {["INSTAGRAM", "LINKEDIN", "X", "FACEBOOK", "PINTEREST"].map((p) => {
                  const isChecked = selectedPlatforms.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => togglePlatform(p)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${isChecked
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "bg-muted text-muted-foreground hover:bg-muted/80"
                        }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Advanced Brand & Offer Details */}
            <div className="pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="w-full flex items-center justify-between text-xs font-semibold text-muted-foreground hover:text-foreground py-1"
              >
                <span className="flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-primary" />
                  Business Profile & Offer Details
                </span>
                {showAdvanced ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>

              {showAdvanced && (
                <div className="mt-3 space-y-3 p-3.5 rounded-xl bg-muted/30 border border-border/60">
                  <div>
                    <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                      Business Name
                    </label>
                    <input
                      type="text"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs focus:ring-2 focus:ring-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                      Industry / Category
                    </label>
                    <input
                      type="text"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs focus:ring-2 focus:ring-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                      Business Description
                    </label>
                    <textarea
                      rows={2}
                      value={businessDescription}
                      onChange={(e) => setBusinessDescription(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs focus:ring-2 focus:ring-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-muted-foreground mb-1 flex items-center gap-1">
                      <Tag className="w-3 h-3 text-primary" /> Optional Keywords (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={keywords}
                      onChange={(e) => setKeywords(e.target.value)}
                      placeholder="e.g. organic, nitro, handcrafted"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs focus:ring-2 focus:ring-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-muted-foreground mb-1 flex items-center gap-1">
                      <Gift className="w-3 h-3 text-primary" /> Offer Details or Special Incentive
                    </label>
                    <input
                      type="text"
                      value={offerDetails}
                      onChange={(e) => setOfferDetails(e.target.value)}
                      placeholder="e.g. Free pastry with any cold brew order"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs focus:ring-2 focus:ring-primary focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={handleGenerate}
              disabled={loading || !topic.trim()}
              className="w-full py-3 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-all flex items-center justify-center gap-2 shadow-md shadow-primary/20 disabled:opacity-50"
            >
              <Wand2 className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              {loading
                ? isDemoMode
                  ? "Generating Demo Campaign..."
                  : "Calling Live AI Provider..."
                : isDemoMode
                  ? "Generate Demo AI Content"
                  : "Generate Live AI Content"}
            </button>
          </div>
        </div>

        {/* RIGHT COLUMN: Structured Output & Editable Refinement Workspace */}
        <div className="lg:col-span-7 space-y-4">
          {generatedResult ? (
            <div className="p-6 rounded-2xl border border-border bg-card space-y-5">
              {/* Strategic Insights Header */}
              <div className="p-4 rounded-xl bg-primary/5 border border-primary/20 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">Headline Hook:</span>
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    {generatedResult.suggestedPostingTime}
                  </span>
                </div>
                <p className="text-sm font-bold text-foreground">
                  {generatedResult.headline}
                </p>
                <p className="text-xs text-muted-foreground italic">
                  Image Prompt: &quot;{generatedResult.imagePrompt}&quot;
                </p>
              </div>

              {/* Platform Variant Switcher */}
              <div className="border-b border-border flex items-center justify-between overflow-x-auto pb-1">
                <div className="flex items-center gap-2">
                  {generatedResult.platformVariants?.map((v: any) => (
                    <button
                      key={v.platform}
                      onClick={() => setSelectedPlatformTab(v.platform)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${selectedPlatformTab === v.platform
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                      {v.platform}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`text-[11px] font-mono px-2 py-0.5 rounded ${isOverLimit
                        ? "bg-destructive/10 text-destructive font-bold"
                        : "text-muted-foreground"
                      }`}
                  >
                    {currentLength} / {currentPlatformLimit} chars
                  </span>

                  <button
                    onClick={handleCopy}
                    className="p-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"
                    title="Copy to clipboard"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copied ? "Copied" : "Copy"}</span>
                  </button>
                </div>
              </div>

              {/* Editable Caption Text Area */}
              {activeVariant && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Edit3 className="w-3.5 h-3.5 text-primary" />
                      Editable Platform Caption:
                    </span>
                    <span className="text-[11px] italic">
                      Edit directly before saving draft
                    </span>
                  </div>

                  <textarea
                    rows={7}
                    value={activeVariant.caption}
                    onChange={(e) => handleUpdateActiveCaption(e.target.value)}
                    className={`w-full p-4 rounded-xl border text-sm leading-relaxed font-sans focus:outline-none focus:ring-2 focus:ring-primary ${isOverLimit
                        ? "border-destructive/60 bg-destructive/5"
                        : "border-border bg-muted/30"
                      }`}
                  />

                  {activeVariant.hashtags && (
                    <div className="flex flex-wrap gap-1.5">
                      {activeVariant.hashtags.map((h: string, idx: number) => (
                        <span
                          key={idx}
                          className="text-[11px] px-2 py-0.5 rounded bg-primary/10 text-primary font-medium"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Refinement Toolbar */}
              <div className="pt-3 border-t border-border space-y-2">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                  Quick AI Refinements
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => handleRefine("SHORTEN")}
                    disabled={refining}
                    className="px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Scissors className="w-3.5 h-3.5 text-indigo-500" /> Shorten
                  </button>
                  <button
                    onClick={() => handleRefine("EXPAND")}
                    disabled={refining}
                    className="px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Maximize2 className="w-3.5 h-3.5 text-violet-500" /> Expand
                  </button>
                  <button
                    onClick={() => handleRefine("IMPROVE_HOOK")}
                    disabled={refining}
                    className="px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-500" /> Improve Hook
                  </button>
                  <button
                    onClick={() => handleRefine("CHANGE_TONE")}
                    disabled={refining}
                    className="px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Smile className="w-3.5 h-3.5 text-pink-500" /> Change Tone
                  </button>
                </div>
              </div>

              {/* Action Buttons to Flow into Composer / Save */}
              <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
                <button
                  onClick={handleSaveDraft}
                  disabled={loading}
                  className="px-4 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted flex items-center gap-1.5 disabled:opacity-50 transition-colors"
                >
                  {savedDraft ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Draft Saved!
                    </>
                  ) : savedPostId ? (
                    "Update Saved Draft"
                  ) : (
                    "Save as Draft"
                  )}
                </button>

                <div className="flex items-center gap-2">
                  <Link
                    href={`/dashboard/ai-studio/images?prompt=${encodeURIComponent(
                      generatedResult.imagePrompt
                    )}`}
                    className="px-4 py-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-xs font-semibold hover:bg-indigo-500/20 flex items-center gap-1.5"
                  >
                    <ImageIcon className="w-4 h-4" /> Generate Matching Image
                  </Link>

                  <button
                    onClick={handleOpenInComposer}
                    className="px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 flex items-center gap-1.5 shadow-md shadow-primary/20"
                  >
                    Open in Post Composer <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-12 rounded-2xl border border-dashed border-border bg-card/40 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
                <Wand2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-foreground">AI Studio Workspace</h3>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                {isDemoMode
                  ? "Configure your campaign parameters on the left and click 'Generate Demo AI Content' to review sample multi-channel variations."
                  : "Live Mode active. Configure your campaign parameters and click 'Generate Live AI Content' to generate content using your real configured AI provider."}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
