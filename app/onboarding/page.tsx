"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Building,
  User,
  Palette,
  Share2,
  Clock,
  PartyPopper,
  Instagram,
  Facebook,
  Linkedin,
  Twitter,
} from "lucide-react";
import confetti from "canvas-confetti";

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);

  // Form State
  const [personal, setPersonal] = useState({
    name: "",
    role: "Founder / Owner",
    organizationName: "",
  });

  const [business, setBusiness] = useState({
    businessName: "",
    industry: "",
    website: "",
    description: "",
    targetAudience: "",
    location: "",
    timezone: "Asia/Kolkata",
    preferredLanguage: "English",
    marketingObjectives: "",
  });

  const [brand, setBrand] = useState({
    brandColors: "#6366F1,#D97706,#10B981,#1E1B4B",
    brandTone: "Friendly, modern, and energetic",
    writingStyle: "",
    preferredHashtags: "",
    wordsToAvoid: "",
    ctaStyle: "",
  });

  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([
    "INSTAGRAM",
    "FACEBOOK",
    "LINKEDIN",
    "X",
  ]);

  const [preferences, setPreferences] = useState({
    preferredDays: "MON,TUE,WED,THU,FRI,SAT,SUN",
    preferredTimeSlots: "09:30,13:00,17:30,20:00",
    frequency: "Daily (3-4 posts/week)",
  });

  const toggleAccount = (plat: string) => {
    setSelectedAccounts((prev) =>
      prev.includes(plat) ? prev.filter((p) => p !== plat) : [...prev, plat]
    );
  };

  const handleFinish = async () => {
    setLoading(true);
    try {
      await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: personal.name,
          ...business,
          businessName: business.businessName || personal.organizationName,
          ...brand,
          preferredDays: preferences.preferredDays,
          preferredTimeSlots: preferences.preferredTimeSlots,
          demoAccountsToCreate: selectedAccounts,
        }),
      });

      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.6 },
      });

      setTimeout(() => {
        router.push("/dashboard");
      }, 1200);
    } catch (e) {
      console.error(e);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col justify-between p-4 sm:p-8 relative">
      {/* Header */}
      <div className="max-w-4xl mx-auto w-full flex items-center justify-between py-2">
        <BrandLogo size="md" />
        <div className="flex items-center gap-4">
          <span className="text-xs font-semibold text-muted-foreground">
            Step {step} of 6
          </span>
          <ThemeToggle />
        </div>
      </div>

      {/* Progress Bar */}
      <div className="max-w-4xl mx-auto w-full my-4">
        <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${(step / 6) * 100}%` }}
          />
        </div>
      </div>

      {/* Wizard Content Card */}
      <div className="max-w-2xl mx-auto w-full p-6 sm:p-8 rounded-2xl border border-border bg-card shadow-sm space-y-6">
        {/* Step 1: Personal Information */}
        {step === 1 && (
          <div className="space-y-5 text-left">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-primary uppercase">
                <User className="w-3.5 h-3.5" /> Step 1: Personal Details
              </div>
              <h2 className="text-2xl font-bold text-foreground">Tell us about yourself</h2>
              <p className="text-xs text-muted-foreground">
                We use this to customize your workspace profile and notifications.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Your Full Name
                </label>
                <input
                  type="text"
                  value={personal.name}
                  onChange={(e) => setPersonal({ ...personal, name: e.target.value })}
                  placeholder="e.g. Alex Morgan"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Your Role
                </label>
                <select
                  value={personal.role}
                  onChange={(e) => setPersonal({ ...personal, role: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                >
                  <option>Founder / Owner</option>
                  <option>Marketing Manager</option>
                  <option>Content Creator</option>
                  <option>Agency Account Executive</option>
                  <option>Freelancer</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Organization / Brand Name
                </label>
                <input
                  type="text"
                  value={personal.organizationName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPersonal({ ...personal, organizationName: val });
                    setBusiness((prev) => ({ ...prev, businessName: val }));
                  }}
                  placeholder="e.g. Acme Studio"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 2: Business Profile */}
        {step === 2 && (
          <div className="space-y-5 text-left">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-primary uppercase">
                <Building className="w-3.5 h-3.5" /> Step 2: Business Profile
              </div>
              <h2 className="text-2xl font-bold text-foreground">Describe your business</h2>
              <p className="text-xs text-muted-foreground">
                Our AI content engine uses this context to generate on-point copy.
              </p>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Industry Category
                  </label>
                  <select
                    value={business.industry}
                    onChange={(e) => setBusiness({ ...business, industry: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                  >
                    <option value="">Select industry...</option>
                    <option>Cafe & Hospitality</option>
                    <option>Restaurant & Food</option>
                    <option>E-Commerce & Retail</option>
                    <option>Marketing Agency</option>
                    <option>Technology & SaaS</option>
                    <option>Fitness & Wellness</option>
                    <option>Content Creator / Media</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Location & Timezone
                  </label>
                  <input
                    type="text"
                    value={business.location}
                    onChange={(e) => setBusiness({ ...business, location: e.target.value })}
                    placeholder="e.g. Bengaluru, India or New York, USA"
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Business Description
                </label>
                <textarea
                  rows={3}
                  value={business.description}
                  onChange={(e) => setBusiness({ ...business, description: e.target.value })}
                  placeholder="Describe what your business offers, your values, and what makes you unique..."
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Target Audience
                </label>
                <input
                  type="text"
                  value={business.targetAudience}
                  onChange={(e) => setBusiness({ ...business, targetAudience: e.target.value })}
                  placeholder="e.g. Tech professionals, creative founders aged 20-40"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Primary Marketing Objectives
                </label>
                <input
                  type="text"
                  value={business.marketingObjectives}
                  onChange={(e) => setBusiness({ ...business, marketingObjectives: e.target.value })}
                  placeholder="e.g. Drive awareness, boost engagement, promote weekly launches"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Brand Identity */}
        {step === 3 && (
          <div className="space-y-5 text-left">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-primary uppercase">
                <Palette className="w-3.5 h-3.5" /> Step 3: Brand Identity & Tone
              </div>
              <h2 className="text-2xl font-bold text-foreground">Configure your brand voice</h2>
              <p className="text-xs text-muted-foreground">
                Ensure every generated post sounds like you and respects your guidelines.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Brand Voice Tone
                </label>
                <select
                  value={brand.brandTone}
                  onChange={(e) => setBrand({ ...brand, brandTone: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                >
                  <option>Friendly, modern, and energetic</option>
                  <option>Professional, authoritative, and data-driven</option>
                  <option>Witty, casual, and playful</option>
                  <option>Warm, empathetic, and community-focused</option>
                  <option>Bold, disruptive, and direct</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Writing Style
                </label>
                <input
                  type="text"
                  value={brand.writingStyle}
                  onChange={(e) => setBrand({ ...brand, writingStyle: e.target.value })}
                  placeholder="e.g. Conversational, clear, and authentic"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Preferred Brand Hashtags
                </label>
                <input
                  type="text"
                  value={brand.preferredHashtags}
                  onChange={(e) => setBrand({ ...brand, preferredHashtags: e.target.value })}
                  placeholder="e.g. #YourBrand, #Innovation"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Prohibited Words or Phrases
                </label>
                <input
                  type="text"
                  value={brand.wordsToAvoid}
                  onChange={(e) => setBrand({ ...brand, wordsToAvoid: e.target.value })}
                  placeholder="e.g. cheap, discount, guaranteed"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Default Call To Action (CTA)
                </label>
                <input
                  type="text"
                  value={brand.ctaStyle}
                  onChange={(e) => setBrand({ ...brand, ctaStyle: e.target.value })}
                  placeholder="e.g. Visit our website or click the link in bio"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 4: Social Accounts */}
        {step === 4 && (
          <div className="space-y-5 text-left">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-primary uppercase">
                <Share2 className="w-3.5 h-3.5" /> Step 4: Social Accounts
              </div>
              <h2 className="text-2xl font-bold text-foreground">Connect your channels</h2>
              <p className="text-xs text-muted-foreground">
                Select platforms to enable in Demo Mode (or connect live OAuth keys later).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { id: "INSTAGRAM", name: "Instagram", icon: Instagram, color: "text-pink-500", handle: "@yourbrand" },
                { id: "FACEBOOK", name: "Facebook", icon: Facebook, color: "text-blue-500", handle: "Your Brand" },
                { id: "LINKEDIN", name: "LinkedIn", icon: Linkedin, color: "text-blue-600", handle: "Your Brand" },
                { id: "X", name: "X (Twitter)", icon: Twitter, color: "text-zinc-800 dark:text-zinc-200", handle: "@yourbrand" },
              ].map((plat) => {
                const Icon = plat.icon;
                const isChecked = selectedAccounts.includes(plat.id);
                return (
                  <div
                    key={plat.id}
                    onClick={() => toggleAccount(plat.id)}
                    className={`p-4 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                      isChecked
                        ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                        : "border-border bg-card hover:bg-muted/50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-lg bg-card border border-border ${plat.color}`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-foreground">{plat.name}</div>
                        <div className="text-xs text-muted-foreground">{plat.handle}</div>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-semibold ${
                        isChecked ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {isChecked ? "Connected (Demo)" : "Disabled"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 5: Content Preferences */}
        {step === 5 && (
          <div className="space-y-5 text-left">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-primary uppercase">
                <Clock className="w-3.5 h-3.5" /> Step 5: Posting Cadence
              </div>
              <h2 className="text-2xl font-bold text-foreground">Setup your publishing queue</h2>
              <p className="text-xs text-muted-foreground">
                When you click &quot;Add to Queue&quot;, Social.ai automatically schedules into these slots.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Active Posting Days
                </label>
                <input
                  type="text"
                  value={preferences.preferredDays}
                  onChange={(e) => setPreferences({ ...preferences, preferredDays: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm font-mono focus:ring-2 focus:ring-primary focus:outline-none"
                />
                <span className="text-[11px] text-muted-foreground">
                  Comma-separated days: MON, TUE, WED, THU, FRI, SAT, SUN
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Queue Time Slots (IST)
                </label>
                <input
                  type="text"
                  value={preferences.preferredTimeSlots}
                  onChange={(e) => setPreferences({ ...preferences, preferredTimeSlots: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm font-mono focus:ring-2 focus:ring-primary focus:outline-none"
                />
                <span className="text-[11px] text-muted-foreground">
                  Default: 09:30 (Morning), 13:00 (Lunch), 17:30 (Evening), 20:00 (Dinner)
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Step 6: Completion */}
        {step === 6 && (
          <div className="space-y-6 text-center py-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-500 to-violet-500 text-white flex items-center justify-center mx-auto shadow-xl shadow-indigo-500/20">
              <PartyPopper className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h2 className="text-3xl font-extrabold text-foreground">
                You&apos;re Ready to Publish!
              </h2>
              <p className="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
                Your business profile for <strong>{business.businessName || personal.organizationName || "Your Workspace"}</strong> and brand tone have been configured.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-muted/40 border border-border text-left text-xs space-y-2 max-w-md mx-auto">
              <div className="font-semibold text-foreground">Workspace Summary:</div>
              <div className="flex justify-between text-muted-foreground">
                <span>Industry:</span>
                <span className="font-medium text-foreground">{business.industry || "General"}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Connected Channels:</span>
                <span className="font-medium text-foreground">{selectedAccounts.length} platforms</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Brand Tone:</span>
                <span className="font-medium text-foreground">{brand.brandTone}</span>
              </div>
            </div>
          </div>
        )}

        {/* Action Controls */}
        <div className="flex items-center justify-between pt-4 border-t border-border">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep(step - 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
          ) : (
            <div />
          )}

          {step < 6 ? (
            <button
              type="button"
              onClick={() => setStep(step + 1)}
              className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all shadow-sm"
            >
              Next Step <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={loading}
              onClick={handleFinish}
              className="inline-flex items-center gap-2 px-8 py-3 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-all shadow-lg shadow-primary/25 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {loading ? "Finalizing Workspace..." : "Go to Dashboard & Create First Post"}
            </button>
          )}
        </div>
      </div>

      {/* Footer hint */}
      <div className="text-center text-xs text-muted-foreground mt-4">
        You can always update these preferences later in Workspace Settings.
      </div>
    </div>
  );
}
