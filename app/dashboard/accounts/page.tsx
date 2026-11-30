"use client";

import React, { useState, useEffect } from "react";
import {
  Share2,
  CheckCircle2,
  AlertCircle,
  PlusCircle,
  Trash2,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Zap,
  Info,
  Send,
} from "lucide-react";

export default function SocialAccountsPage() {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState("INSTAGRAM");
  const [customHandle, setCustomHandle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [telegramStatus, setTelegramStatus] = useState<{
    configured: boolean;
    channelId: string | null;
  } | null>(null);

  useEffect(() => {
    fetchAccounts();
    fetchTelegramStatus();
  }, []);

  const fetchTelegramStatus = async () => {
    try {
      const res = await fetch("/api/telegram/publish");
      if (res.ok) {
        const data = await res.json();
        setTelegramStatus({ configured: data.configured, channelId: data.channelId ?? null });
      }
    } catch {
      setTelegramStatus({ configured: false, channelId: null });
    }
  };

  const fetchAccounts = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/accounts");
      if (res.ok) {
        const data = await res.json();
        setAccounts(data.accounts || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: selectedPlatform,
          handle: customHandle || "brewhaven_official",
          isDemo: true,
        }),
      });

      if (res.ok) {
        setConnectModalOpen(false);
        setCustomHandle("");
        fetchAccounts();
      }
    } catch (e) {
      console.error(e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisconnect = async (id: string) => {
    if (!confirm("Are you sure you want to disconnect this social channel?")) return;
    try {
      const res = await fetch("/api/accounts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        setAccounts((prev) => prev.filter((a) => a.id !== id));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const platformSpecs = [
    {
      id: "INSTAGRAM",
      name: "Instagram",
      color: "text-pink-500",
      description: "Direct feed publishing, carousels, and engagement tracking via Meta Graph API.",
    },
    {
      id: "FACEBOOK",
      name: "Facebook Pages",
      color: "text-blue-500",
      description: "Page feed posts, rich media updates, and reach metrics.",
    },
    {
      id: "LINKEDIN",
      name: "LinkedIn",
      color: "text-blue-600",
      description: "Company page updates, long-form professional posts, and click tracking.",
    },
    {
      id: "X",
      name: "X (Twitter)",
      color: "text-zinc-800 dark:text-zinc-200",
      description: "Fast tweets, threads, hashtag tracking, and v2 API integration.",
    },
    {
      id: "PINTEREST",
      name: "Pinterest",
      color: "text-red-500",
      description: "Visual pins, boards, and high-CTR lifestyle discovery.",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight flex items-center gap-2">
            <Share2 className="w-6 h-6 text-primary" />
            Social Media Channel Integrations
          </h1>
          <p className="text-xs text-muted-foreground">
            Manage authorized social accounts, inspect sync status, or activate demo simulations
          </p>
        </div>

        <button
          onClick={() => setConnectModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all shadow-md shadow-primary/20"
        >
          <PlusCircle className="w-4 h-4" /> Connect Channel
        </button>
      </div>

      {/* Architecture Transparency Banner */}
      <div className="p-4 rounded-2xl border border-primary/25 bg-primary/5 flex items-start gap-3">
        <Info className="w-5 h-5 text-primary shrink-0 mt-0.5" />
        <div className="text-xs space-y-1">
          <span className="font-bold text-foreground">
            OAuth Architecture & Demo Simulation Mode:
          </span>
          <p className="text-muted-foreground leading-relaxed">
            When third-party app secrets (Meta App Secret, X Client Secret) are not present in the local environment, Social.ai automatically operates in <strong>Transparent Demo Mode</strong>. Posts are assigned verified simulation tokens, and publishing events are tracked in the database without making unauthorized requests.
          </p>
        </div>
      </div>

      {/* Connected Accounts Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {platformSpecs.map((spec) => {
          const connected = accounts.find((a) => a.platform.toUpperCase() === spec.id);

          return (
            <div
              key={spec.id}
              className={`p-6 rounded-2xl border transition-all flex flex-col justify-between space-y-4 ${
                connected
                  ? "border-border bg-card shadow-sm"
                  : "border-border/60 bg-muted/10 opacity-75"
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`text-base font-bold ${spec.color}`}>
                      {spec.name}
                    </span>
                  </div>
                  {connected ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" />
                      {connected.isDemo ? "Connected (Demo)" : "Live OAuth"}
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                      Not Linked
                    </span>
                  )}
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed">
                  {spec.description}
                </p>

                {connected && (
                  <div className="p-3 rounded-xl bg-muted/40 border border-border/60 text-xs space-y-1">
                    <div className="font-bold text-foreground">
                      @{connected.accountHandle}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Audience: {connected.followerCount?.toLocaleString()} followers
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      Last Synced: {new Date(connected.lastSyncedAt || Date.now()).toLocaleTimeString()}
                    </div>
                  </div>
                )}
              </div>

              {connected ? (
                <div className="flex items-center justify-between pt-2 border-t border-border/50 text-xs">
                  <span className="text-[11px] text-muted-foreground">Permissions: Read, Write</span>
                  <button
                    onClick={() => handleDisconnect(connected.id)}
                    className="text-rose-500 hover:text-rose-600 font-semibold text-xs"
                  >
                    Disconnect
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setSelectedPlatform(spec.id);
                    setConnectModalOpen(true);
                  }}
                  className="w-full py-2 rounded-xl border border-border hover:bg-muted text-xs font-semibold transition-colors"
                >
                  Link {spec.name}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Telegram Channel Card — env-var config, not OAuth */}
      <div className="mt-2">
        <div className="text-xs font-bold text-foreground uppercase tracking-wider mb-3 flex items-center gap-2">
          <Send className="w-3.5 h-3.5 text-sky-500" />
          Bot-Configured Channels
        </div>
        <div
          className={`p-6 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
            telegramStatus?.configured
              ? "border-sky-500/30 bg-sky-500/5"
              : "border-border/60 bg-muted/10"
          }`}
        >
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-xl bg-[#229ED9] flex items-center justify-center shrink-0">
              <Send className="w-5 h-5 text-white" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-bold text-foreground text-sm">Telegram Channel</span>
                {telegramStatus?.configured ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3 h-3" /> Configured
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                    Not Configured
                  </span>
                )}
              </div>
              {telegramStatus?.configured ? (
                <p className="text-xs text-muted-foreground">
                  Publishing to channel{" "}
                  <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">
                    {telegramStatus.channelId}
                  </span>
                  {" "}via Bot API. Use the{" "}
                  <span className="font-semibold">Publish to Telegram</span> button in the Post Composer.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Set{" "}
                  <code className="font-mono text-[11px] bg-muted px-1 py-0.5 rounded">TELEGRAM_BOT_TOKEN</code>
                  {" "}and{" "}
                  <code className="font-mono text-[11px] bg-muted px-1 py-0.5 rounded">TELEGRAM_CHANNEL_ID</code>
                  {" "}in your <code className="font-mono text-[11px] bg-muted px-1 py-0.5 rounded">.env.local</code> file
                  to enable direct channel publishing.
                  Create a bot via <span className="font-semibold">@BotFather</span> on Telegram,
                  add it as Admin to your channel, then paste the credentials.
                </p>
              )}
            </div>
          </div>
          <button
            onClick={fetchTelegramStatus}
            className="shrink-0 px-3 py-1.5 rounded-lg border border-border hover:bg-muted text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* CONNECT CHANNEL MODAL */}
      {connectModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <h3 className="font-bold text-foreground text-sm">
              Connect {selectedPlatform} Channel
            </h3>
            <p className="text-xs text-muted-foreground">
              Provide a social account handle to initialize the demo integration.
            </p>

            <form onSubmit={handleConnect} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">
                  Account Handle
                </label>
                <input
                  type="text"
                  required
                  value={customHandle}
                  onChange={(e) => setCustomHandle(e.target.value)}
                  placeholder="e.g. brewhaven_official"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div className="p-3 rounded-lg bg-primary/5 border border-primary/20 text-muted-foreground text-[11px]">
                💡 In Demo Mode, realistic followers and simulated posting IDs are automatically provisioned.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-border text-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground font-semibold"
                >
                  {submitting ? "Connecting..." : "Confirm Connection"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
