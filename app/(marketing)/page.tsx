"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Sparkles,
  ArrowRight,
  CheckCircle2,
  Calendar,
  Layers,
  Wand2,
  Share2,
  BarChart3,
  Image as ImageIcon,
  Palette,
  Clock,
  Coffee,
  ShoppingBag,
  Briefcase,
  Users,
  ChevronDown,
  ShieldCheck,
  Zap,
} from "lucide-react";

export default function LandingPage() {
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "yearly">("yearly");
  const [activeTab, setActiveTab] = useState<"calendar" | "composer" | "ai" | "analytics">("composer");
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);

  const toggleFaq = (index: number) => {
    setExpandedFaq(expandedFaq === index ? null : index);
  };

  return (
    <div className="overflow-hidden">
      {/* 1. HERO SECTION */}
      <section className="relative pt-20 pb-20 md:pt-28 md:pb-32 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto text-center">
        {/* Glow ambient background */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[350px] bg-gradient-to-tr from-indigo-500/20 via-violet-500/20 to-pink-500/10 blur-[120px] -z-10 pointer-events-none rounded-full" />

        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-xs sm:text-sm font-semibold text-primary mb-8 shadow-sm">
          <Sparkles className="w-4 h-4" />
          <span>Next-Gen Autonomous Social Media Workspace</span>
        </div>

        <h1 className="text-4xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight max-w-5xl mx-auto leading-[1.15]">
          Your Entire Social Media Workflow.{" "}
          <span className="bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 bg-clip-text text-transparent">
            Powered by AI.
          </span>
        </h1>

        <p className="mt-6 text-lg sm:text-xl text-muted-foreground max-w-3xl mx-auto leading-relaxed">
          Create engaging content, design scroll-stopping visuals, plan your calendar, and publish across your social channels from one intelligent workspace.
        </p>

        <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link
            href="/signup"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl text-base font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-all shadow-xl shadow-primary/25 hover:shadow-2xl hover:shadow-primary/35 hover:-translate-y-0.5"
          >
            Start Creating Free
            <ArrowRight className="w-5 h-5" />
          </Link>
          <Link
            href="/login"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl text-base font-semibold border border-border bg-card/60 backdrop-blur-sm hover:bg-muted text-foreground transition-all"
          >
            <Zap className="w-5 h-5 text-indigo-500" />
            1-Click Demo Evaluation
          </Link>
        </div>

        {/* Feature badge pills */}
        <div className="mt-12 flex flex-wrap items-center justify-center gap-6 text-xs sm:text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Multi-Platform Publishing
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Real Background Worker
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Brand Voice Injection
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Transparent Demo Mode
          </span>
        </div>

        {/* Product Interface Mockup Showcase */}
        <div className="mt-14 relative max-w-6xl mx-auto rounded-2xl border border-border/80 bg-card p-3 sm:p-5 shadow-2xl shadow-indigo-500/10 ring-1 ring-border/50">
          <div className="flex items-center justify-between border-b border-border/60 pb-3 mb-4 px-2">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-red-500/80" />
              <div className="w-3 h-3 rounded-full bg-amber-500/80" />
              <div className="w-3 h-3 rounded-full bg-emerald-500/80" />
              <span className="text-xs text-muted-foreground ml-2 font-mono">
                social.ai/dashboard/composer
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium">
                ● Live Demo Workspace: Brew Haven Cafe
              </span>
            </div>
          </div>

          {/* Interactive Mockup tabs */}
          <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1">
            <button
              onClick={() => setActiveTab("composer")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === "composer"
                  ? "bg-primary text-primary-foreground shadow"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              Post Composer & Live Previews
            </button>
            <button
              onClick={() => setActiveTab("calendar")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === "calendar"
                  ? "bg-primary text-primary-foreground shadow"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              Interactive Content Calendar
            </button>
            <button
              onClick={() => setActiveTab("ai")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === "ai"
                  ? "bg-primary text-primary-foreground shadow"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              AI Studio & Prompts
            </button>
            <button
              onClick={() => setActiveTab("analytics")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === "analytics"
                  ? "bg-primary text-primary-foreground shadow"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              Audience Analytics & Heatmaps
            </button>
          </div>

          {/* Render Active Mockup Pane */}
          {activeTab === "composer" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-left bg-background rounded-xl p-4 border border-border/60">
              {/* Left Panel */}
              <div className="lg:col-span-4 space-y-3">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Post Settings
                </div>
                <div className="flex gap-2">
                  <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-pink-500/10 text-pink-500 border border-pink-500/20">
                    Instagram
                  </span>
                  <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-blue-500/10 text-blue-500 border border-blue-500/20">
                    LinkedIn
                  </span>
                  <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-zinc-800 text-zinc-100 border border-zinc-700">
                    X
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-card border border-border text-xs space-y-2">
                  <div className="font-semibold text-foreground">Content Prompt:</div>
                  <p className="text-muted-foreground italic">
                    &quot;Promote our new Cascara Nitro Cold Brew for Bengaluru weekend footfall.&quot;
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-indigo-500/5 border border-indigo-500/20 text-xs">
                  <div className="font-semibold text-indigo-500 mb-1 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    Applied Brand Tone:
                  </div>
                  <div className="text-muted-foreground">
                    Friendly, modern, craft-conscious (Brew Haven Cafe)
                  </div>
                </div>
              </div>

              {/* Center Panel */}
              <div className="lg:col-span-4 space-y-3 border-y lg:border-y-0 lg:border-x border-border/60 py-3 lg:py-0 lg:px-4">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Generated Caption & Hooks
                </div>
                <div className="p-3 rounded-lg bg-muted/40 border border-border text-xs leading-relaxed font-sans">
                  <p className="font-semibold text-foreground mb-1">
                    ✨ Stop scrolling — your weekend caffeine upgrade has arrived!
                  </p>
                  <p className="text-muted-foreground">
                    Meet our newest summer crush: Cascara Nitro Cold Brew 🧊 Infused with dried coffee cherry fruit and pulled fresh on nitro tap for that silky, Guinness-like head.
                  </p>
                  <p className="text-primary mt-2">
                    #BrewHavenCafe #CascaraNitro #BengaluruCoffee #WeekendVibes
                  </p>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
                  <span>Characters: 218 / 2,200</span>
                  <span className="text-emerald-500 font-medium">✓ Valid for all channels</span>
                </div>
              </div>

              {/* Right Panel: Live Instagram Preview */}
              <div className="lg:col-span-4 space-y-3">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
                  <span>Live Preview (Instagram)</span>
                  <span className="text-[10px] bg-muted px-2 py-0.5 rounded">Mockup</span>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 text-xs space-y-2 shadow-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center text-[10px] text-white font-bold">
                      BH
                    </div>
                    <div>
                      <div className="font-bold text-foreground">brewhavencafe</div>
                      <div className="text-[10px] text-muted-foreground">Indiranagar, Bengaluru</div>
                    </div>
                  </div>
                  <div className="h-36 rounded-lg bg-gradient-to-tr from-amber-900 to-indigo-950 flex items-center justify-center text-white/80 font-medium text-xs overflow-hidden relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?auto=format&fit=crop&w=600&q=80"
                      alt="Cold Brew"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/60 text-[10px] text-white backdrop-blur-sm">
                      1:1 Square
                    </div>
                  </div>
                  <div className="text-[11px] text-muted-foreground leading-snug line-clamp-3">
                    <span className="font-bold text-foreground mr-1">brewhavencafe</span>
                    Stop scrolling — your weekend caffeine upgrade has arrived! Cascara Nitro Cold Brew...
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "calendar" && (
            <div className="bg-background rounded-xl p-4 border border-border/60 text-left">
              <div className="flex items-center justify-between mb-4">
                <div className="font-bold text-sm text-foreground flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-primary" />
                  Monthly View • Bengaluru (IST)
                </div>
                <span className="text-xs text-muted-foreground">Drag & drop to reschedule in real time</span>
              </div>
              <div className="grid grid-cols-7 gap-2 text-xs">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                  <div key={d} className="p-2 font-semibold text-center text-muted-foreground bg-muted/30 rounded">
                    {d}
                  </div>
                ))}
                {Array.from({ length: 14 }).map((_, i) => (
                  <div
                    key={i}
                    className={`h-24 p-2 rounded-lg border border-border/60 flex flex-col justify-between ${
                      i === 3 || i === 8 ? "bg-primary/5 border-primary/40 ring-1 ring-primary/20" : "bg-card"
                    }`}
                  >
                    <span className="text-[10px] font-bold text-muted-foreground">{i + 14}</span>
                    {i === 3 && (
                      <div className="p-1.5 rounded bg-pink-500/10 border border-pink-500/30 text-[10px] font-medium text-pink-600 dark:text-pink-400 truncate">
                        📸 Cascara Nitro • 10:30 AM
                      </div>
                    )}
                    {i === 8 && (
                      <div className="p-1.5 rounded bg-blue-500/10 border border-blue-500/30 text-[10px] font-medium text-blue-600 dark:text-blue-400 truncate">
                        💼 Co-working Day • 1:00 PM
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "ai" && (
            <div className="bg-background rounded-xl p-5 border border-border/60 text-left space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-foreground flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-indigo-500" />
                  Multi-Channel Structured AI Generator
                </span>
                <span className="text-xs px-2 py-0.5 rounded bg-primary/10 text-primary font-medium">
                  Engine: Gemini 1.5 Pro / GPT-4o
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-border bg-card">
                  <div className="font-semibold text-foreground mb-1">Headline Hook</div>
                  <p className="text-muted-foreground">
                    &quot;Why standard coffee just stopped cutting it for Indiranagar&apos;s builders.&quot;
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-border bg-card">
                  <div className="font-semibold text-foreground mb-1">Visual Image Prompt</div>
                  <p className="text-muted-foreground">
                    &quot;Warm morning sunlight pouring over a sleek glass of nitro cold brew with microfoam on a rustic wooden table.&quot;
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-border bg-card">
                  <div className="font-semibold text-foreground mb-1">Strategic Posting Time</div>
                  <p className="text-emerald-500 font-medium">
                    Tomorrow at 10:30 AM (Peak audience engagement)
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === "analytics" && (
            <div className="bg-background rounded-xl p-5 border border-border/60 text-left">
              <div className="flex items-center justify-between mb-4">
                <div className="font-bold text-sm text-foreground flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-500" />
                  Real-Time Engagement & Reach Aggregation
                </div>
                <span className="text-xs text-muted-foreground">Last 14 Days</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                <div className="p-3 rounded-lg bg-card border border-border">
                  <div className="text-2xl font-extrabold text-foreground">42.8K</div>
                  <div className="text-xs text-muted-foreground">Total Impressions</div>
                </div>
                <div className="p-3 rounded-lg bg-card border border-border">
                  <div className="text-2xl font-extrabold text-emerald-500">8.4%</div>
                  <div className="text-xs text-muted-foreground">Avg. Engagement Rate</div>
                </div>
                <div className="p-3 rounded-lg bg-card border border-border">
                  <div className="text-2xl font-extrabold text-indigo-500">100%</div>
                  <div className="text-xs text-muted-foreground">Publishing Reliability</div>
                </div>
                <div className="p-3 rounded-lg bg-card border border-border">
                  <div className="text-2xl font-extrabold text-foreground">34.1K</div>
                  <div className="text-xs text-muted-foreground">Total Followers</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 2. FEATURE HIGHLIGHTS */}
      <section id="features" className="py-20 border-t border-border/60 bg-muted/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <h2 className="text-xs font-bold uppercase tracking-widest text-primary mb-3">
              Core Capabilities
            </h2>
            <p className="text-3xl sm:text-4xl font-extrabold text-foreground tracking-tight">
              Built for Real Social Media Management
            </p>
            <p className="mt-4 text-base text-muted-foreground">
              Everything you need to conceptualize, author, schedule, publish, and evaluate social content in one cohesive ecosystem.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="p-6 rounded-2xl border border-border bg-card hover:border-primary/50 transition-all hover:shadow-lg hover:-translate-y-1 group">
              <div className="w-12 h-12 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
                <Wand2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground mb-2">AI Content Studio</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Generate high-converting headlines, hooks, structured captions, and tailored platform variations for 12+ post formats.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-border bg-card hover:border-primary/50 transition-all hover:shadow-lg hover:-translate-y-1 group">
              <div className="w-12 h-12 rounded-xl bg-violet-500/10 text-violet-500 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
                <ImageIcon className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground mb-2">AI Image Creation</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Produce on-brand visuals in Square, Portrait, Story, and Landscape ratios with text overlays and logo placement.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-border bg-card hover:border-primary/50 transition-all hover:shadow-lg hover:-translate-y-1 group">
              <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
                <Calendar className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground mb-2">Visual Content Calendar</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                View your entire social pipeline across Month, Week, and Day views. Drag and drop posts to reschedule instantly.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-border bg-card hover:border-primary/50 transition-all hover:shadow-lg hover:-translate-y-1 group">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
                <Clock className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground mb-2">Smart Queue & Worker</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Persistent background worker dispatches scheduled posts at your configured time slots, even when your browser is closed.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-border bg-card hover:border-primary/50 transition-all hover:shadow-lg hover:-translate-y-1 group">
              <div className="w-12 h-12 rounded-xl bg-pink-500/10 text-pink-500 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
                <Share2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground mb-2">Multi-Platform Publishing</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Connect Instagram, Facebook, LinkedIn, X, and Pinterest. Strict platform validation prevents format errors before posting.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-border bg-card hover:border-primary/50 transition-all hover:shadow-lg hover:-translate-y-1 group">
              <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
                <Palette className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground mb-2">Brand Voice Guidelines</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Save brand colors, tone of voice, prohibited words, and personas. Social.ai automatically infuses your identity into every post.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-border bg-card hover:border-primary/50 transition-all hover:shadow-lg hover:-translate-y-1 group">
              <div className="w-12 h-12 rounded-xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
                <Layers className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground mb-2">Pre-Seeded Templates</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Jumpstart campaigns with battle-tested frameworks for product launches, seasonal discounts, customer polls, and events.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-border bg-card hover:border-primary/50 transition-all hover:shadow-lg hover:-translate-y-1 group">
              <div className="w-12 h-12 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
                <BarChart3 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground mb-2">Performance Analytics</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Understand what resonates with engagement rate tracking, reach by platform, and publishing reliability audit logs.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 3. HOW IT WORKS WORKFLOW */}
      <section id="how-it-works" className="py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <h2 className="text-xs font-bold uppercase tracking-widest text-primary mb-3">
            Workflow Architecture
          </h2>
          <p className="text-3xl sm:text-4xl font-extrabold text-foreground tracking-tight">
            From Idea to Published Post in 6 Simple Steps
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {[
            {
              step: "01",
              title: "Connect Social Accounts",
              desc: "Link Instagram, Facebook, LinkedIn, X, or use 1-click Demo Mode with zero credential friction.",
            },
            {
              step: "02",
              title: "Define Business Identity",
              desc: "Provide your business name, audience, tone, and brand colors during the 2-minute onboarding flow.",
            },
            {
              step: "03",
              title: "Generate Content with AI",
              desc: "Input your campaign topic and watch Social.ai craft structured hooks, captions, and platform variants.",
            },
            {
              step: "04",
              title: "Review & Live Preview",
              desc: "Fine-tune copy, inspect character limits, attach media, and preview authentic platform cards.",
            },
            {
              step: "05",
              title: "Schedule or Add to Queue",
              desc: "Select a custom date on the interactive calendar or let the queue engine pick your peak posting slot.",
            },
            {
              step: "06",
              title: "Autonomous Delivery & Audit",
              desc: "The background publisher delivers the post and writes execution latency and status to the audit log.",
            },
          ].map((item) => (
            <div
              key={item.step}
              className="relative p-6 rounded-2xl border border-border bg-card/60 backdrop-blur-sm space-y-3"
            >
              <div className="text-3xl font-black text-primary/30">{item.step}</div>
              <h3 className="text-lg font-bold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. USE CASES SECTION */}
      <section className="py-20 border-t border-border/60 bg-muted/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <h2 className="text-xs font-bold uppercase tracking-widest text-primary mb-3">
              Tailored For Your Industry
            </h2>
            <p className="text-3xl sm:text-4xl font-extrabold text-foreground tracking-tight">
              Designed for Real-World Businesses
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="p-6 rounded-2xl border border-border bg-card space-y-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center">
                <Coffee className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Cafes & Restaurants</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Promote weekend specials, breakfast combos, and seasonal drinks. Maintain high footfall with mouthwatering photography prompts.
              </p>
              <div className="text-xs text-primary font-semibold flex items-center gap-1">
                Included in Demo: Brew Haven Cafe (Bengaluru)
              </div>
            </div>

            <div className="p-6 rounded-2xl border border-border bg-card space-y-4">
              <div className="w-12 h-12 rounded-xl bg-pink-500/10 text-pink-500 flex items-center justify-center">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground">E-Commerce & Apparel</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Announce product drops, flash discounts, and styling guides. Generate high-engagement carousel copy in seconds.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-border bg-card space-y-4">
              <div className="w-12 h-12 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center">
                <Briefcase className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Agencies & Creators</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Manage multiple client workspaces, isolate brand guidelines, require client approval before publishing, and export reports.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 5. PRICING SECTION */}
      <section id="pricing" className="py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <h2 className="text-xs font-bold uppercase tracking-widest text-primary mb-3">
            Predictable Pricing
          </h2>
          <p className="text-3xl sm:text-4xl font-extrabold text-foreground tracking-tight">
            Simple Plans for Every Stage of Growth
          </p>
          <p className="mt-4 text-base text-muted-foreground">
            No hidden fees. Full evaluation access is available immediately.
          </p>

          {/* Billing Switcher */}
          <div className="mt-8 inline-flex items-center p-1 rounded-full border border-border bg-muted/50 text-xs font-semibold">
            <button
              onClick={() => setBillingPeriod("monthly")}
              className={`px-4 py-1.5 rounded-full transition-all ${
                billingPeriod === "monthly"
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Monthly Billing
            </button>
            <button
              onClick={() => setBillingPeriod("yearly")}
              className={`px-4 py-1.5 rounded-full transition-all ${
                billingPeriod === "yearly"
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Annual (Save 20%)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-stretch">
          {/* Free Tier */}
          <div className="p-8 rounded-2xl border border-border bg-card flex flex-col justify-between space-y-6">
            <div>
              <h3 className="text-xl font-bold text-foreground">Free Starter</h3>
              <p className="text-sm text-muted-foreground mt-1">For freelancers & students evaluating the platform.</p>
              <div className="mt-6 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold text-foreground">₹0</span>
                <span className="text-sm text-muted-foreground">/ month</span>
              </div>
              <ul className="mt-6 space-y-3 text-sm text-muted-foreground">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Up to 3 Social Accounts
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> 30 AI Posts per month
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Content Calendar
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Demo Simulator Included
                </li>
              </ul>
            </div>
            <Link
              href="/signup"
              className="w-full py-3 rounded-xl border border-border text-center text-sm font-semibold hover:bg-muted transition-colors"
            >
              Get Started Free
            </Link>
          </div>

          {/* Pro Tier (Featured) */}
          <div className="p-8 rounded-2xl border-2 border-primary bg-card relative shadow-xl shadow-primary/10 flex flex-col justify-between space-y-6">
            <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-primary text-primary-foreground text-[11px] font-bold tracking-wider uppercase">
              Most Popular
            </div>
            <div>
              <h3 className="text-xl font-bold text-foreground">Professional</h3>
              <p className="text-sm text-muted-foreground mt-1">For growing local businesses and active brands.</p>
              <div className="mt-6 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold text-foreground">
                  {billingPeriod === "yearly" ? "₹1,499" : "₹1,899"}
                </span>
                <span className="text-sm text-muted-foreground">/ month</span>
              </div>
              <ul className="mt-6 space-y-3 text-sm text-muted-foreground">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Unlimited Connected Accounts
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Unlimited AI Content Generation
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> AI Image Generation (DALL-E 3)
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Automated Background Publishing
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Brand Voice & Custom Guidelines
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Detailed Performance Analytics
                </li>
              </ul>
            </div>
            <Link
              href="/signup"
              className="w-full py-3 rounded-xl bg-primary text-primary-foreground text-center text-sm font-semibold hover:bg-primary/90 transition-colors shadow-md shadow-primary/20"
            >
              Start 14-Day Free Trial
            </Link>
          </div>

          {/* Agency Tier */}
          <div className="p-8 rounded-2xl border border-border bg-card flex flex-col justify-between space-y-6">
            <div>
              <h3 className="text-xl font-bold text-foreground">Agency & Multi-Brand</h3>
              <p className="text-sm text-muted-foreground mt-1">For marketing firms managing multiple clients.</p>
              <div className="mt-6 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold text-foreground">
                  {billingPeriod === "yearly" ? "₹3,999" : "₹4,999"}
                </span>
                <span className="text-sm text-muted-foreground">/ month</span>
              </div>
              <ul className="mt-6 space-y-3 text-sm text-muted-foreground">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Multiple Isolated Workspaces
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Team Roles & Approval Workflow
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Priority Worker Processing
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Custom S3 Storage Integration
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Dedicated API & Webhooks
                </li>
              </ul>
            </div>
            <Link
              href="/signup"
              className="w-full py-3 rounded-xl border border-border text-center text-sm font-semibold hover:bg-muted transition-colors"
            >
              Contact Sales
            </Link>
          </div>
        </div>
      </section>

      {/* 6. FAQ ACCORDION */}
      <section className="py-20 border-t border-border/60 bg-muted/20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-xs font-bold uppercase tracking-widest text-primary mb-3">
              Frequently Asked Questions
            </h2>
            <p className="text-3xl font-extrabold text-foreground tracking-tight">
              Everything You Need to Know
            </p>
          </div>

          <div className="space-y-4">
            {[
              {
                q: "What social media platforms are supported?",
                a: "Social.ai supports Instagram, Facebook, LinkedIn, X (Twitter), Pinterest, and YouTube. Each platform has strict validation adapters to guarantee captions and media adhere to character and format limits.",
              },
              {
                q: "How does the platform handle background scheduling?",
                a: "Unlike superficial browser-only timers, Social.ai uses a persistent server-side background worker. Scheduled jobs are stored in the database with run timestamps, idempotency locks, and exponential backoff retries. Jobs execute even when the browser is closed.",
              },
              {
                q: "What is Demo Mode and how does it work?",
                a: "If official API credentials (such as Meta Graph API or X Developer keys) are unavailable, Social.ai provides a full-featured simulation mode. It records realistic mock publishing attempts, calculates network latency, and updates post statuses transparently labeled with simulated badges.",
              },
              {
                q: "Can I connect real social accounts and live AI keys?",
                a: "Yes! Simply provide your Google Gemini or OpenAI API key in your environment file, along with your OAuth client credentials. The application dynamically switches from demo simulation to live API requests.",
              },
              {
                q: "How does Brand Kit injection work in AI content generation?",
                a: "When you generate posts in AI Studio, Social.ai automatically queries your workspace's brand tone, audience personas, preferred hashtags, and prohibited words, injecting them into the prompt schema.",
              },
              {
                q: "Can multiple team members collaborate?",
                a: "Yes. Workspaces support role-based memberships (Owner, Admin, Editor, Viewer) and an approval workflow where draft posts require managerial approval before entering the scheduled queue.",
              },
            ].map((faq, index) => (
              <div
                key={index}
                className="border border-border rounded-xl bg-card overflow-hidden transition-all"
              >
                <button
                  onClick={() => toggleFaq(index)}
                  className="w-full py-4 px-5 text-left flex items-center justify-between font-semibold text-foreground hover:text-primary transition-colors text-sm sm:text-base"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-muted-foreground transition-transform duration-200 ${
                      expandedFaq === index ? "rotate-180 text-primary" : ""
                    }`}
                  />
                </button>
                {expandedFaq === index && (
                  <div className="px-5 pb-5 text-sm text-muted-foreground leading-relaxed border-t border-border/40 pt-3">
                    {faq.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 7. BOTTOM CTA BANNER */}
      <section className="py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <div className="p-10 sm:p-16 rounded-3xl bg-gradient-to-tr from-indigo-900/60 via-indigo-950/80 to-purple-950/70 border border-indigo-500/30 text-white relative overflow-hidden shadow-2xl">
          <div className="relative z-10 max-w-3xl mx-auto space-y-6">
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
              Ready to automate your social media pipeline?
            </h2>
            <p className="text-base sm:text-lg text-indigo-200 max-w-2xl mx-auto">
              Join small businesses, cafes, and creators scaling their organic presence with Social.ai.
            </p>
            <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link
                href="/signup"
                className="w-full sm:w-auto px-8 py-4 rounded-xl text-base font-semibold bg-white text-indigo-950 hover:bg-indigo-50 transition-all shadow-lg"
              >
                Start Creating Free
              </Link>
              <Link
                href="/login"
                className="w-full sm:w-auto px-8 py-4 rounded-xl text-base font-semibold border border-white/20 bg-white/10 hover:bg-white/20 text-white transition-all backdrop-blur-sm"
              >
                Demo Evaluation Login
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
