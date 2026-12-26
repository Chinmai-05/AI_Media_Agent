"use client";

/**
 * Social Media Channel Integrations — Accounts page
 *
 * Connection flows:
 *  - Instagram (Instagram Login): redirects to /api/oauth/instagram
 *    -> https://www.instagram.com/oauth/authorize -> callback -> persisted in DB (authProvider = INSTAGRAM_LOGIN)
 *  - Instagram via Facebook Login: redirects to /api/oauth/meta?platform=INSTAGRAM
 *    -> https://www.facebook.com/.../dialog/oauth -> Page-linked IG discovery -> persisted (authProvider = FACEBOOK_LOGIN)
 *  - Facebook Pages: redirects to /api/oauth/meta?platform=FACEBOOK
 *    -> Facebook Login -> managed Page selection modal -> persisted (authProvider = FACEBOOK_LOGIN)
 *  - Telegram: in-page modal -> POST /api/oauth/telegram/verify
 *
 * Status is always loaded from the backend (GET /api/accounts).
 * Hard-coded demo handles are never shown as real connections.
 */

import React, { useState, useEffect, useCallback } from "react";
import {
  Share2,
  CheckCircle2,
  AlertCircle,
  Trash2,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Zap,
  Clock,
  Settings,
  Loader2,
  X,
  Send,
  ChevronRight,
  KeyRound,
  AlertTriangle,
} from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

interface SocialAccount {
  id: string;
  platform: string;
  accountHandle: string;
  accountName: string;
  avatarUrl?: string | null;
  externalId?: string | null;
  followerCount: number;
  status: string; // CONNECTED | DISCONNECTED | EXPIRED | ERROR | DEMO
  authProvider?: string | null; // INSTAGRAM_LOGIN | FACEBOOK_LOGIN | TELEGRAM_BOT | ENV_LEGACY
  linkedPageId?: string | null;
  linkedPageName?: string | null;
  accountType?: string | null;
  lastError?: string | null;
  isDemo: boolean;
  lastSyncedAt?: string | null;
  permissions?: string | null;
  credential?: {
    scope?: string | null;
    tokenExpiresAt?: string | null;
    authProvider?: string | null;
    tokenType?: string | null;
    lastRefreshedAt?: string | null;
  } | null;
}

interface FacebookPage {
  id: string;
  name: string;
  category?: string;
  pictureUrl?: string;
  followersCount?: number;
  linkedInstagram?: {
    id: string;
    username?: string;
    name?: string;
    profilePictureUrl?: string;
    followersCount?: number;
  } | null;
}

// ─── Platform metadata ────────────────────────────────────────────────────────

const PLATFORM_SPECS = [
  {
    id: "INSTAGRAM",
    name: "Instagram",
    color: "text-pink-500",
    bg: "bg-pink-500/10",
    border: "border-pink-500/20",
    description:
      "Publish image feed posts via Instagram Login (Business/Creator accounts) or via Facebook Login when linked to a Facebook Page.",
    connectMethod: "instagram_dual",
  },
  {
    id: "FACEBOOK",
    name: "Facebook Pages",
    color: "text-blue-500",
    bg: "bg-blue-500/10",
    border: "border-blue-500/20",
    description:
      "Publish text, image, and video posts to a managed Facebook Page using the official Graph API. Select your Page after authorizing.",
    connectMethod: "facebook_oauth",
  },
  {
    id: "TELEGRAM",
    name: "Telegram",
    color: "text-sky-500",
    bg: "bg-sky-500/10",
    border: "border-sky-500/20",
    description:
      "Publish text and single-image posts to a Telegram channel via a verified Bot API connection. The bot must be an admin with Post permission.",
    connectMethod: "telegram_verify",
  },
  {
    id: "LINKEDIN",
    name: "LinkedIn",
    color: "text-blue-600",
    bg: "bg-blue-600/10",
    border: "border-blue-600/20",
    description: "Publish text, image, and video updates to your LinkedIn personal profile or authorized Company Pages.",
    connectMethod: "linkedin_oauth",
  },
  {
    id: "X",
    name: "X (Twitter)",
    color: "text-zinc-700 dark:text-zinc-200",
    bg: "bg-zinc-500/10",
    border: "border-zinc-500/20",
    description: "OAuth 2.0 tweets via the X API v2. Text-only publishing currently supported.",
    connectMethod: "coming_soon",
  },
  {
    id: "PINTEREST",
    name: "Pinterest",
    color: "text-red-500",
    bg: "bg-red-500/10",
    border: "border-red-500/20",
    description: "Visual pins, boards, and high-CTR lifestyle discovery.",
    connectMethod: "coming_soon",
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function statusBadge(account: SocialAccount) {
  if (account.isDemo) {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
        <Zap className="w-3 h-3" /> Demo
      </span>
    );
  }
  if (account.status === "CONNECTED") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="w-3 h-3" /> Connected
      </span>
    );
  }
  if (account.status === "EXPIRED") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-500/10 text-orange-600 dark:text-orange-400">
        <AlertCircle className="w-3 h-3" /> Expired
      </span>
    );
  }
  if (account.status === "ERROR") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
        <AlertTriangle className="w-3 h-3" /> Error
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
      <AlertCircle className="w-3 h-3" /> Not Connected
    </span>
  );
}

function authProviderLabel(account: SocialAccount): string | null {
  if (account.isDemo) return "Demo Simulation";
  const ap = account.authProvider || account.credential?.authProvider;
  if (ap === "LINKEDIN_OAUTH") return account.accountType === "ORGANIZATION" ? "Company Page" : "Personal Profile";
  if (ap === "INSTAGRAM_LOGIN") return "Instagram Login";
  if (ap === "FACEBOOK_LOGIN") return "Facebook Login";
  if (ap === "TELEGRAM_BOT") return "Bot API";
  return "Live API";
}

function formatRelativeTime(dateStr?: string | null) {
  if (!dateStr) return "Never";
  const d = new Date(dateStr);
  const diff = Date.now() - d.getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return d.toLocaleDateString();
}

function tokenExpiryLabel(account: SocialAccount) {
  const tokenExpiresAt = account.credential?.tokenExpiresAt;
  if (!tokenExpiresAt) {
    if (!account.isDemo && account.platform === "FACEBOOK" && account.credential?.tokenType === "FB_PAGE") {
      return { text: "Page token (long-lived)", warn: false };
    }
    return null;
  }
  const exp = new Date(tokenExpiresAt);
  const diff = exp.getTime() - Date.now();
  if (diff < 0) return { text: "Token expired — reconnect required", warn: true };
  const days = Math.floor(diff / 86_400_000);
  if (days < 7) return { text: `Token expires in ${days}d`, warn: true };
  return { text: `Token valid ~${days}d`, warn: false };
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function SocialAccountsPage() {
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [envConfig, setEnvConfig] = useState<{
    instagramConfigured?: boolean;
    instagramUserId?: string | null;
    instagramAuthMethod?: string | null;
  }>({});
  const [connectingEnvIg, setConnectingEnvIg] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [tokenRefreshingId, setTokenRefreshingId] = useState<string | null>(null);

  // OAuth status flash messages from redirect params
  const [oauthMessage, setOauthMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Meta Page / Linked IG selection modal
  const [fbPageModalOpen, setFbPageModalOpen] = useState(false);
  const [fbSelectionPlatform, setFbSelectionPlatform] = useState<"FACEBOOK" | "INSTAGRAM">("FACEBOOK");
  const [fbPages, setFbPages] = useState<FacebookPage[]>([]);
  const [fbGrantedScopes, setFbGrantedScopes] = useState<string[]>([]);
  const [connectLinkedIg, setConnectLinkedIg] = useState(false);
  const [fbPagesLoading, setFbPagesLoading] = useState(false);
  const [fbPageSubmitting, setFbPageSubmitting] = useState(false);
  const [fbPageError, setFbPageError] = useState<string | null>(null);

  // Telegram verification modal
  const [tgModalOpen, setTgModalOpen] = useState(false);
  const [tgBotToken, setTgBotToken] = useState("");
  const [tgChannelId, setTgChannelId] = useState("");
  const [tgSubmitting, setTgSubmitting] = useState(false);
  const [tgError, setTgError] = useState<string | null>(null);
  const [tgSuccess, setTgSuccess] = useState<string | null>(null);

  // LinkedIn destination selection modal
  const [liModalOpen, setLiModalOpen] = useState(false);
  const [liProfile, setLiProfile] = useState<{
    sub: string;
    urn: string;
    name: string;
    picture?: string | null;
    email?: string | null;
  } | null>(null);
  const [liOrganizations, setLiOrganizations] = useState<
    Array<{
      id: string;
      urn: string;
      name: string;
      vanityName?: string;
      logoUrl?: string;
      role: string;
    }>
  >([]);
  const [liLoading, setLiLoading] = useState(false);
  const [liSubmitting, setLiSubmitting] = useState(false);
  const [liError, setLiError] = useState<string | null>(null);

  // ── Fetch accounts from backend ────────────────────────────────────────────

  const fetchAccounts = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch("/api/accounts");
      if (res.ok) {
        const data = await res.json();
        setAccounts(data.accounts || []);
        if (data.envConfig) setEnvConfig(data.envConfig);
      }
    } catch (e) {
      console.error("[SocialAccounts] Failed to fetch accounts:", e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // ── Read OAuth redirect params on mount ────────────────────────────────────

  useEffect(() => {
    fetchAccounts();

    const params = new URLSearchParams(window.location.search);
    const oauthSuccess = params.get("oauth_success");
    const oauthError = params.get("oauth_error");
    const oauthStep = params.get("oauth_step");
    const platform = params.get("platform");
    const authProvider = params.get("auth_provider");

    if (oauthSuccess) {
      const handle = params.get("handle");
      const viaLabel =
        authProvider === "INSTAGRAM_LOGIN"
          ? " via Instagram Login"
          : authProvider === "FACEBOOK_LOGIN"
          ? " via Facebook Login"
          : "";
      setOauthMessage({
        type: "success",
        text: `${oauthSuccess} connected successfully${handle ? ` as @${handle}` : ""}${viaLabel}.`,
      });
      window.history.replaceState({}, "", window.location.pathname);
    } else if (oauthError) {
      setOauthMessage({ type: "error", text: decodeURIComponent(oauthError) });
      window.history.replaceState({}, "", window.location.pathname);
    } else if (oauthStep === "select_page" && (platform === "FACEBOOK" || platform === "INSTAGRAM")) {
      setFbSelectionPlatform(platform);
      setFbPageModalOpen(true);
      window.history.replaceState({}, "", window.location.pathname);
    } else if (oauthStep === "select_destination" && platform === "LINKEDIN") {
      setLiModalOpen(true);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [fetchAccounts]);

  // Load pending LinkedIn destinations when selection modal opens
  useEffect(() => {
    if (!liModalOpen) return;
    setLiLoading(true);
    setLiError(null);
    fetch("/api/oauth/linkedin/destinations")
      .then((r) => r.json())
      .then((data) => {
        if (data.error) {
          setLiError(data.error);
        } else {
          setLiProfile(data.profile || null);
          setLiOrganizations(data.organizations || []);
        }
      })
      .catch(() => setLiError("Failed to load your LinkedIn destinations. Please reconnect."))
      .finally(() => setLiLoading(false));
  }, [liModalOpen]);

  // Load pending pages when selection modal opens
  useEffect(() => {
    if (!fbPageModalOpen) return;
    setFbPagesLoading(true);
    setFbPageError(null);
    fetch("/api/oauth/meta/pages")
      .then((r) => r.json())
      .then((data) => {
        if (data.error) {
          setFbPageError(data.error);
        } else {
          setFbPages(data.pages || []);
          setFbGrantedScopes(data.grantedScopes || []);
          if (data.platform === "INSTAGRAM" || data.platform === "FACEBOOK") {
            setFbSelectionPlatform(data.platform);
          }
        }
      })
      .catch(() => setFbPageError("Failed to load your Facebook Pages. Please reconnect."))
      .finally(() => setFbPagesLoading(false));
  }, [fbPageModalOpen]);

  // ── Connect & Reconnect actions ────────────────────────────────────────────

  function handleInstagramLoginOAuth(reconnect = false, accountId?: string) {
    const query = new URLSearchParams();
    if (reconnect) query.set("reconnect", "1");
    if (accountId) query.set("accountId", accountId);
    const qs = query.toString();
    window.location.href = `/api/oauth/instagram${qs ? `?${qs}` : ""}`;
  }

  function handleFacebookOAuth(platform: "INSTAGRAM" | "FACEBOOK", reconnect = false) {
    const query = new URLSearchParams({ platform });
    if (reconnect) query.set("reconnect", "1");
    window.location.href = `/api/oauth/meta?${query.toString()}`;
  }

  async function handleConnectConfiguredEnvInstagram() {
    if (connectingEnvIg) return;
    setConnectingEnvIg(true);
    setOauthMessage(null);
    try {
      const handle = envConfig.instagramUserId ? `ig_${envConfig.instagramUserId}` : "instagram_env";
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "INSTAGRAM",
          handle,
          isDemo: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOauthMessage({ type: "error", text: data.error || "Could not connect configured Instagram token." });
      } else {
        setOauthMessage({
          type: "success",
          text: `Connected Instagram using configured server token (${envConfig.instagramAuthMethod || "Instagram Login"}).`,
        });
        await fetchAccounts(true);
      }
    } catch {
      setOauthMessage({ type: "error", text: "Network error connecting configured Instagram account." });
    } finally {
      setConnectingEnvIg(false);
    }
  }

  function handleLinkedInOAuth(reconnect = false, accountId?: string) {
    const query = new URLSearchParams();
    if (reconnect) query.set("reconnect", "1");
    if (accountId) query.set("accountId", accountId);
    const qs = query.toString();
    window.location.href = `/api/oauth/linkedin${qs ? `?${qs}` : ""}`;
  }

  async function handleSelectLinkedInDestination(destinationType: "PROFILE" | "ORGANIZATION", organizationId?: string) {
    setLiSubmitting(true);
    setLiError(null);
    try {
      const res = await fetch("/api/oauth/linkedin/destinations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ destinationType, organizationId }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setLiError(data.error || "Failed to connect chosen destination.");
        return;
      }
      setLiModalOpen(false);
      setOauthMessage({
        type: "success",
        text: `LinkedIn ${destinationType === "ORGANIZATION" ? "Company Page" : "personal profile"} "${data.account?.accountName}" connected successfully.`,
      });
      fetchAccounts(true);
    } catch {
      setLiError("Network error. Please try again.");
    } finally {
      setLiSubmitting(false);
    }
  }

  function handleReconnect(account: SocialAccount) {
    const ap = account.authProvider || account.credential?.authProvider;
    const plat = account.platform.toUpperCase();
    if (plat === "LINKEDIN") {
      handleLinkedInOAuth(true, account.id);
      return;
    }
    if (plat === "INSTAGRAM" && ap === "INSTAGRAM_LOGIN") {
      handleInstagramLoginOAuth(true, account.id);
      return;
    }
    if (plat === "INSTAGRAM" || plat === "FACEBOOK") {
      handleFacebookOAuth(plat as "INSTAGRAM" | "FACEBOOK", true);
      return;
    }
    if (plat === "TELEGRAM") {
      setTgModalOpen(true);
    }
  }

  async function handleSyncAccount(account: SocialAccount) {
    setSyncingId(account.id);
    setOauthMessage(null);
    try {
      const res = await fetch(`/api/accounts/${account.id}/sync`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setOauthMessage({ type: "error", text: data.error || "Sync failed." });
      } else {
        setOauthMessage({
          type: "success",
          text: `${account.accountName || "@" + account.accountHandle} synchronized with Meta.`,
        });
      }
      await fetchAccounts(true);
    } catch {
      setOauthMessage({ type: "error", text: "Network error while syncing account." });
    } finally {
      setSyncingId(null);
    }
  }

  async function handleRefreshToken(account: SocialAccount) {
    setTokenRefreshingId(account.id);
    setOauthMessage(null);
    try {
      const res = await fetch(`/api/accounts/${account.id}/refresh`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setOauthMessage({ type: "error", text: data.error || "Token refresh failed." });
      } else {
        setOauthMessage({
          type: "success",
          text: `Instagram Login token refreshed (valid until ${new Date(data.tokenExpiresAt).toLocaleDateString()}).`,
        });
      }
      await fetchAccounts(true);
    } catch {
      setOauthMessage({ type: "error", text: "Network error while refreshing token." });
    } finally {
      setTokenRefreshingId(null);
    }
  }

  async function handleFbPageSelect(pageId: string) {
    setFbPageSubmitting(true);
    setFbPageError(null);
    try {
      const res = await fetch("/api/oauth/meta/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pageId,
          connectLinkedInstagram: fbSelectionPlatform === "FACEBOOK" && connectLinkedIg,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setFbPageError(data.error || "Failed to connect account.");
        return;
      }
      setFbPageModalOpen(false);
      setConnectLinkedIg(false);
      if (data.platform === "INSTAGRAM") {
        setOauthMessage({
          type: "success",
          text: `Instagram @${data.instagram?.username} connected via Facebook Page "${data.page?.name}".`,
        });
      } else {
        const extra = data.connectedInstagram
          ? ` and linked Instagram @${data.connectedInstagram.username}`
          : "";
        setOauthMessage({
          type: "success",
          text: `Facebook Page "${data.page?.name}"${extra} connected.`,
        });
      }
      fetchAccounts();
    } catch {
      setFbPageError("Network error. Please try again.");
    } finally {
      setFbPageSubmitting(false);
    }
  }

  async function handleTelegramVerify(e: React.FormEvent) {
    e.preventDefault();
    setTgSubmitting(true);
    setTgError(null);
    setTgSuccess(null);
    try {
      const res = await fetch("/api/oauth/telegram/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ botToken: tgBotToken, channelId: tgChannelId }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setTgError(data.error || "Verification failed.");
        return;
      }
      setTgSuccess(`Bot @${data.botUsername} verified. Channel ${data.channelId} connected.`);
      setTgBotToken("");
      setTgChannelId("");
      fetchAccounts();
      setTimeout(() => {
        setTgModalOpen(false);
        setTgSuccess(null);
      }, 2500);
    } catch {
      setTgError("Network error. Please try again.");
    } finally {
      setTgSubmitting(false);
    }
  }

  // ── Disconnect ─────────────────────────────────────────────────────────────

  async function handleDisconnect(account: SocialAccount) {
    if (
      !confirm(
        `Disconnect ${account.accountName || "@" + account.accountHandle} from ${account.platform}? ` +
          "Scheduled posts using this account will fail until reconnected.",
      )
    )
      return;

    setDisconnecting(account.id);
    try {
      const res = await fetch("/api/accounts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: account.id }),
      });
      if (res.ok) {
        setAccounts((prev) => prev.filter((a) => a.id !== account.id));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setDisconnecting(null);
    }
  }

  const canConnectLinkedIgInFbModal =
    fbSelectionPlatform === "FACEBOOK" &&
    fbGrantedScopes.includes("instagram_basic") &&
    fbGrantedScopes.includes("instagram_content_publish");

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight flex items-center gap-2">
            <Share2 className="w-6 h-6 text-primary" />
            Social Media Channel Integrations
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Connect real Instagram and Facebook accounts via Meta OAuth to publish live content, or keep demo accounts for safe simulations.
          </p>
        </div>
        <button
          id="refresh-accounts"
          onClick={() => fetchAccounts(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted transition-all"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* ── OAuth flash message ─────────────────────────────────────────────── */}
      {oauthMessage && (
        <div
          id="oauth-status-message"
          className={`flex items-start gap-3 p-4 rounded-2xl border text-xs ${
            oauthMessage.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-500/10 border-rose-500/20 text-rose-700 dark:text-rose-300"
          }`}
        >
          {oauthMessage.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{oauthMessage.text}</span>
          <button
            className="ml-auto text-current opacity-60 hover:opacity-100"
            onClick={() => setOauthMessage(null)}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── Security banner ─────────────────────────────────────────────────── */}
      <div className="p-4 rounded-2xl border border-primary/25 bg-primary/5 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary shrink-0 mt-0.5" />
        <div className="text-xs space-y-1">
          <span className="font-bold text-foreground">Credential Security &amp; Separate Meta Flows:</span>
          <p className="text-muted-foreground leading-relaxed">
            All OAuth tokens are encrypted at rest (AES-256-GCM) server-side and never returned to the browser.
            <strong> Instagram Login</strong> uses <code>api.instagram.com</code> / <code>graph.instagram.com</code> directly, while{" "}
            <strong>Facebook Login</strong> uses <code>graph.facebook.com</code> for Facebook Pages and Page-linked Instagram Professional accounts.
          </p>
        </div>
      </div>

      {/* ── Platform cards ──────────────────────────────────────────────────── */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground gap-2 text-sm">
          <Loader2 className="w-5 h-5 animate-spin" />
          Loading accounts…
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {PLATFORM_SPECS.map((spec) => {
            const platformAccounts = accounts.filter(
              (a) => a.platform.toUpperCase() === spec.id,
            );
            const liveAccounts = platformAccounts.filter((a) => !a.isDemo);
            const hasLiveConnected = liveAccounts.some((a) => a.status === "CONNECTED");

            return (
              <div
                key={spec.id}
                id={`platform-card-${spec.id.toLowerCase()}`}
                className={`p-6 rounded-2xl border transition-all flex flex-col justify-between space-y-4 ${
                  platformAccounts.length > 0
                    ? "border-border bg-card shadow-sm"
                    : "border-border/60 bg-muted/10"
                }`}
              >
                <div className="space-y-3">
                  {/* Card header */}
                  <div className="flex items-center justify-between">
                    <span className={`text-base font-bold ${spec.color}`}>
                      {spec.name}
                    </span>
                    {platformAccounts.length === 0 ? (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                        Not Connected
                      </span>
                    ) : hasLiveConnected ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                        {liveAccounts.length} Live Account{liveAccounts.length > 1 ? "s" : ""}
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
                        {platformAccounts.length} Account{platformAccounts.length > 1 ? "s" : ""}
                      </span>
                    )}
                  </div>

                  {/* Description */}
                  <p className="text-xs text-muted-foreground leading-relaxed">{spec.description}</p>

                  {/* Connected accounts list */}
                  {platformAccounts.length > 0 && (
                    <div className="space-y-3">
                      {platformAccounts.map((account) => {
                        const expiry = tokenExpiryLabel(account);
                        const ap = account.authProvider || account.credential?.authProvider;
                        const canRefreshIgToken =
                          !account.isDemo &&
                          account.platform.toUpperCase() === "INSTAGRAM" &&
                          ap === "INSTAGRAM_LOGIN" &&
                          account.status === "CONNECTED";

                        return (
                          <div
                            key={account.id}
                            data-account-id={account.id}
                            className={`p-3 rounded-xl ${spec.bg} border ${spec.border} text-xs space-y-2`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-bold text-foreground flex items-center gap-1.5 truncate">
                                  {account.accountName || `@${account.accountHandle}`}
                                  {!account.isDemo && account.status === "CONNECTED" && (
                                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                  )}
                                </div>
                                <div className="text-[11px] text-muted-foreground truncate">
                                  @{account.accountHandle} · {authProviderLabel(account)}
                                </div>
                              </div>
                              {statusBadge(account)}
                            </div>

                            <div className="space-y-1 text-[11px] text-muted-foreground">
                              {account.externalId && (
                                <div className="font-mono">
                                  ID: {account.externalId}
                                </div>
                              )}
                              {account.linkedPageName && (account.platform === "INSTAGRAM" || account.platform === "LINKEDIN") && (
                                <div>
                                  {account.platform === "LINKEDIN" ? "Company Page: " : "Linked Page: "}
                                  <strong className="text-foreground">{account.linkedPageName}</strong> ({account.linkedPageId})
                                </div>
                              )}
                              {account.followerCount > 0 && (
                                <div>{account.followerCount.toLocaleString()} followers</div>
                              )}
                              <div className="flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                Last sync: {formatRelativeTime(account.lastSyncedAt)}
                              </div>
                              {expiry && (
                                <div
                                  className={`font-medium ${
                                    expiry.warn ? "text-orange-600 dark:text-orange-400" : "text-emerald-600 dark:text-emerald-400"
                                  }`}
                                >
                                  {expiry.text}
                                </div>
                              )}
                            </div>

                            {account.lastError && (
                              <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-[11px] text-rose-600 dark:text-rose-400">
                                {account.lastError}
                              </div>
                            )}

                            {/* Per-account actions */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/50">
                              <div className="flex flex-wrap items-center gap-2">
                                {!account.isDemo && (
                                  <button
                                    onClick={() => handleSyncAccount(account)}
                                    disabled={syncingId === account.id}
                                    className="text-[11px] font-semibold text-foreground hover:text-primary flex items-center gap-1 disabled:opacity-50"
                                  >
                                    {syncingId === account.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <RefreshCw className="w-3 h-3" />
                                    )}
                                    Sync
                                  </button>
                                )}

                                {canRefreshIgToken && (
                                  <button
                                    onClick={() => handleRefreshToken(account)}
                                    disabled={tokenRefreshingId === account.id}
                                    className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 disabled:opacity-50"
                                  >
                                    {tokenRefreshingId === account.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <KeyRound className="w-3 h-3" />
                                    )}
                                    Refresh Token
                                  </button>
                                )}

                                {!account.isDemo && (
                                  <button
                                    id={`reconnect-${account.id}`}
                                    onClick={() => handleReconnect(account)}
                                    className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-1"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    Reconnect
                                  </button>
                                )}
                              </div>

                              <button
                                id={`disconnect-${account.id}`}
                                onClick={() => handleDisconnect(account)}
                                disabled={disconnecting === account.id}
                                className="text-rose-500 hover:text-rose-600 font-semibold text-[11px] flex items-center gap-1 disabled:opacity-50"
                              >
                                {disconnecting === account.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3 h-3" />
                                )}
                                Disconnect
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Connect Action Buttons */}
                {spec.connectMethod === "instagram_dual" ? (
                  <div className="space-y-2 pt-2">
                    <button
                      id="connect-instagram-login"
                      onClick={() => handleInstagramLoginOAuth(false)}
                      className="w-full py-2 px-3 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Connect Instagram (Instagram Login)
                    </button>
                    <button
                      id="connect-instagram-facebook"
                      onClick={() => handleFacebookOAuth("INSTAGRAM", false)}
                      className="w-full py-2 px-3 rounded-xl border border-border hover:bg-muted text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Connect Instagram via Facebook Login
                    </button>
                    {envConfig.instagramConfigured &&
                      !liveAccounts.some((a) => a.authProvider === "ENV_LEGACY") && (
                        <button
                          id="connect-instagram-env-token"
                          onClick={handleConnectConfiguredEnvInstagram}
                          disabled={connectingEnvIg}
                          className="w-full py-2 px-3 rounded-xl border border-pink-500/30 bg-pink-500/10 hover:bg-pink-500/15 text-pink-600 dark:text-pink-400 text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          {connectingEnvIg ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <KeyRound className="w-3.5 h-3.5" />
                          )}
                          Connect Configured .env Instagram Token
                        </button>
                      )}
                  </div>
                ) : spec.connectMethod === "facebook_oauth" ? (
                  <button
                    id="connect-facebook"
                    onClick={() => handleFacebookOAuth("FACEBOOK", false)}
                    className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {liveAccounts.length > 0 ? "Connect Another Facebook Page" : "Connect Facebook Page"}
                  </button>
                ) : spec.connectMethod === "linkedin_oauth" ? (
                  <button
                    id="connect-linkedin"
                    onClick={() => handleLinkedInOAuth(false)}
                    className="w-full py-2 px-3 rounded-xl bg-[#0A66C2] hover:bg-[#004182] text-white text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {liveAccounts.length > 0 ? "Connect Another LinkedIn Destination" : "Connect LinkedIn"}
                  </button>
                ) : spec.connectMethod === "telegram_verify" ? (
                  <button
                    id="connect-telegram"
                    onClick={() => setTgModalOpen(true)}
                    className="w-full py-2 rounded-xl border border-border hover:bg-muted text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    {liveAccounts.length > 0 ? "Reconnect Telegram Bot" : "Configure Telegram Bot"}
                  </button>
                ) : (
                  <button
                    disabled
                    className="w-full py-2 rounded-xl border border-border/40 text-xs font-semibold text-muted-foreground cursor-not-allowed opacity-60"
                  >
                    Coming soon
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── Facebook Page / Linked Instagram Selection Modal ────────────────── */}
      {fbPageModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div
            id="fb-page-selection-modal"
            className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-foreground text-sm">
                {fbSelectionPlatform === "INSTAGRAM"
                  ? "Select Linked Instagram Professional Account"
                  : "Select a Facebook Page"}
              </h3>
              <button
                onClick={() => setFbPageModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground">
              {fbSelectionPlatform === "INSTAGRAM"
                ? "Choose the Facebook Page whose linked Instagram Business or Creator account you want to connect."
                : "Choose the Facebook Page you want to connect to Social.ai for publishing. Only Pages you manage are shown."}
            </p>

            {canConnectLinkedIgInFbModal && (
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-muted/40 border border-border text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={connectLinkedIg}
                  onChange={(e) => setConnectLinkedIg(e.target.checked)}
                  className="rounded text-primary"
                />
                <span>Also connect the Page&apos;s linked Instagram Professional account</span>
              </label>
            )}

            {fbPageError && (
              <div
                id="fb-page-error"
                className="flex items-start gap-2 text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg p-3"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                {fbPageError}
              </div>
            )}

            {fbPagesLoading ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground gap-2 text-sm">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading your Pages…
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {fbPages.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6">
                    No eligible Facebook Pages found. Create or manage a Page on Facebook first.
                  </p>
                ) : (
                  fbPages.map((page) => (
                    <button
                      key={page.id}
                      id={`fb-page-${page.id}`}
                      disabled={fbPageSubmitting}
                      onClick={() => handleFbPageSelect(page.id)}
                      className="w-full flex items-center gap-3 p-3 rounded-xl border border-border hover:bg-muted text-left transition-colors disabled:opacity-50"
                    >
                      {page.pictureUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={page.pictureUrl}
                          alt={page.name}
                          className="w-8 h-8 rounded-full object-cover"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-500 text-xs font-bold">
                          {page.name[0]}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold text-foreground truncate">{page.name}</div>
                        {page.category && (
                          <div className="text-[11px] text-muted-foreground">{page.category}</div>
                        )}
                        <div className="text-[10px] font-mono text-muted-foreground">Page ID: {page.id}</div>
                        {page.linkedInstagram?.id && (
                          <div className="text-[11px] text-pink-600 dark:text-pink-400 font-medium mt-0.5">
                            Linked Instagram: {page.linkedInstagram.username ? `@${page.linkedInstagram.username}` : page.linkedInstagram.id}
                          </div>
                        )}
                      </div>
                      {fbPageSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-muted-foreground" />
                      )}
                    </button>
                  ))
                )}
              </div>
            )}

            <div className="pt-2 border-t border-border/50">
              <button
                onClick={() => setFbPageModalOpen(false)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel — reconnect later
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── LinkedIn Destination Selection Modal ──────────────────────────── */}
      {liModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div
            id="linkedin-destination-modal"
            className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-foreground text-sm">
                Select LinkedIn Publishing Destination
              </h3>
              <button
                onClick={() => setLiModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground">
              Choose whether to connect your personal LinkedIn profile or an authorized Company Page where you have admin or publishing permissions.
            </p>

            {liError && (
              <div
                id="li-destination-error"
                className="flex items-start gap-2 text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg p-3"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                {liError}
              </div>
            )}

            {liLoading ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground gap-2 text-sm">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading your destinations…
              </div>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {/* Personal Profile Option */}
                {liProfile && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                      Personal Profile
                    </span>
                    <button
                      id="connect-li-personal-profile"
                      disabled={liSubmitting}
                      onClick={() => handleSelectLinkedInDestination("PROFILE")}
                      className="w-full flex items-center gap-3 p-3 rounded-xl border border-border hover:bg-muted text-left transition-colors disabled:opacity-50"
                    >
                      {liProfile.picture ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={liProfile.picture}
                          alt={liProfile.name}
                          className="w-9 h-9 rounded-full object-cover"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-[#0A66C2]/20 flex items-center justify-center text-[#0A66C2] text-xs font-bold">
                          {liProfile.name[0]}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold text-foreground truncate">{liProfile.name}</div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {liProfile.email || "Personal LinkedIn Account"}
                        </div>
                        <div className="text-[10px] font-mono text-muted-foreground">{liProfile.urn}</div>
                      </div>
                      {liSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-muted-foreground" />
                      )}
                    </button>
                  </div>
                )}

                {/* Organization Pages */}
                {liOrganizations.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                      Company Pages ({liOrganizations.length})
                    </span>
                    <div className="space-y-1.5">
                      {liOrganizations.map((org) => (
                        <button
                          key={org.id}
                          id={`li-org-${org.id}`}
                          disabled={liSubmitting}
                          onClick={() => handleSelectLinkedInDestination("ORGANIZATION", org.id)}
                          className="w-full flex items-center gap-3 p-3 rounded-xl border border-border hover:bg-muted text-left transition-colors disabled:opacity-50"
                        >
                          {org.logoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={org.logoUrl}
                              alt={org.name}
                              className="w-9 h-9 rounded-lg object-cover"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-[#0A66C2]/20 flex items-center justify-center text-[#0A66C2] text-xs font-bold">
                              {org.name[0]}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-semibold text-foreground truncate">{org.name}</div>
                            {org.vanityName && (
                              <div className="text-[11px] text-muted-foreground">linkedin.com/company/{org.vanityName}</div>
                            )}
                            <div className="text-[10px] font-mono text-muted-foreground">Role: {org.role}</div>
                          </div>
                          {liSubmitting ? (
                            <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-muted-foreground" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-border/50">
              <button
                onClick={() => setLiModalOpen(false)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel — reconnect later
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Telegram Verification Modal ─────────────────────────────────────── */}
      {tgModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div
            id="telegram-verify-modal"
            className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-foreground text-sm flex items-center gap-2">
                <Send className="w-4 h-4 text-sky-500" />
                Configure Telegram Bot
              </h3>
              <button
                onClick={() => {
                  setTgModalOpen(false);
                  setTgError(null);
                  setTgSuccess(null);
                  setTgBotToken("");
                  setTgChannelId("");
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-muted-foreground space-y-2 p-3 rounded-xl bg-muted/50 border border-border/60">
              <p className="font-semibold text-foreground">Setup steps:</p>
              <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                <li>Create a bot via <strong>@BotFather</strong> on Telegram and copy its token.</li>
                <li>Add the bot to your channel as an <strong>Administrator</strong> with <em>Post Messages</em> enabled.</li>
                <li>Enter the bot token and your channel username (e.g. <code>@mychannel</code>) or numeric ID below.</li>
              </ol>
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                The bot token is encrypted and stored server-side. It is never returned to the browser.
              </p>
            </div>

            {tgError && (
              <div
                id="telegram-verify-error"
                className="flex items-start gap-2 text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg p-3"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                {tgError}
              </div>
            )}

            {tgSuccess && (
              <div
                id="telegram-verify-success"
                className="flex items-start gap-2 text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-3"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                {tgSuccess}
              </div>
            )}

            <form onSubmit={handleTelegramVerify} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-muted-foreground mb-1" htmlFor="tg-bot-token">
                  Bot Token
                </label>
                <input
                  id="tg-bot-token"
                  type="password"
                  required
                  autoComplete="off"
                  value={tgBotToken}
                  onChange={(e) => setTgBotToken(e.target.value)}
                  placeholder="123456789:ABCDef..."
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background font-mono focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1" htmlFor="tg-channel-id">
                  Channel Username or ID
                </label>
                <input
                  id="tg-channel-id"
                  type="text"
                  required
                  value={tgChannelId}
                  onChange={(e) => setTgChannelId(e.target.value)}
                  placeholder="@mychannel or -1001234567890"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background focus:ring-2 focus:ring-primary focus:outline-none"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Public channels: <code>@username</code>. Private channels: numeric ID starting with <code>-100</code>.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setTgModalOpen(false);
                    setTgError(null);
                    setTgBotToken("");
                    setTgChannelId("");
                  }}
                  className="px-4 py-2 rounded-lg border border-border text-foreground hover:bg-muted text-xs"
                >
                  Cancel
                </button>
                <button
                  id="telegram-verify-submit"
                  type="submit"
                  disabled={tgSubmitting || !!tgSuccess}
                  className="px-4 py-2 rounded-lg bg-sky-500 text-white font-semibold text-xs flex items-center gap-1.5 disabled:opacity-60"
                >
                  {tgSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Verifying…
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" /> Verify &amp; Connect
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
