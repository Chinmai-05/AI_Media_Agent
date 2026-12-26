"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Shield, ShieldCheck, ShieldAlert } from "lucide-react";
import { useDemoMode } from "@/components/demo-mode-context";
import {
  LayoutDashboard,
  Wand2,
  Calendar,
  Layers,
  Clock,
  Share2,
  FolderOpen,
  Palette,
  BarChart3,
  Settings,
  PlusCircle,
  Bell,
  Search,
  HelpCircle,
  LogOut,
  ChevronDown,
  Menu,
  X,
  Sparkles,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Image as ImageIcon,
  FileVideo,
} from "lucide-react";

interface WorkspaceInfo {
  id: string;
  name: string;
  slug: string;
}

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [user, setUser] = useState<{ name: string; email: string } | null>(null);

  // Notifications state
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  // Search modal state
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Help modal state
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  // Demo Mode state
  const { isDemoMode, isLoading: demoLoading, switchToLive, switchToDemo } = useDemoMode();
  const [showLiveModeConfirm, setShowLiveModeConfirm] = useState(false);
  const [showPublishConfirm, setShowPublishConfirm] = useState(false);
  const [modeUpdating, setModeUpdating] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([fetchSession(controller.signal), fetchNotifications(controller.signal)]);
    return () => controller.abort();
  }, []);

  const fetchSession = async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/auth/me", { signal });
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated) {
          setUser(data.user);
          setWorkspace(data.workspace);
        } else {
          router.push("/login");
        }
      } else {
        router.push("/login");
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        router.push("/login");
      }
    }
  };

  const fetchNotifications = async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/notifications", { signal });
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
        setUnreadCount(data.unreadCount || 0);
      }
    } catch {}
  };

  const markAllNotificationsRead = async () => {
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      setUnreadCount(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {}
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const handleDemoToggleClick = () => {
    if (isDemoMode) {
      setShowLiveModeConfirm(true);
    } else {
      handleSwitchToDemo();
    }
  };

  const handleConfirmSwitchToLive = async () => {
    setModeUpdating(true);
    await switchToLive();
    setModeUpdating(false);
    setShowLiveModeConfirm(false);
  };

  const handleSwitchToDemo = async () => {
    setModeUpdating(true);
    await switchToDemo();
    setModeUpdating(false);
  };

  const navItems = [
    { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { label: "AI Content Studio", href: "/dashboard/ai-studio", icon: Wand2 },
    { label: "Video Script Generator", href: "/dashboard/ai-studio/video-script", icon: FileVideo },
    { label: "AI Image Canvas", href: "/dashboard/ai-studio/images", icon: ImageIcon },
    { label: "Content Calendar", href: "/dashboard/calendar", icon: Calendar },
    { label: "Posts & Drafts", href: "/dashboard/posts", icon: Layers },
    { label: "Publishing Queue", href: "/dashboard/queue", icon: Clock },
    { label: "Social Accounts", href: "/dashboard/accounts", icon: Share2 },
    { label: "Media Library", href: "/dashboard/media", icon: FolderOpen },
    { label: "Content Templates", href: "/dashboard/templates", icon: Sparkles },
    { label: "Brand Kit & Voice", href: "/dashboard/brand-kit", icon: Palette },
    { label: "Analytics Suite", href: "/dashboard/analytics", icon: BarChart3 },
    { label: "Settings", href: "/dashboard/settings", icon: Settings },
  ];

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* DESKTOP SIDEBAR */}
      <aside className="hidden lg:flex w-64 flex-col border-r border-border bg-card/60 backdrop-blur-sm shrink-0">
        <div className="h-16 flex items-center px-5 border-b border-border/70 justify-between">
          <BrandLogo size="sm" showBadge={false} />
          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
            Major Project
          </span>
        </div>

        {/* Workspace pill selector */}
        <div className="p-3 border-b border-border/50">
          <div className="p-2.5 rounded-xl border border-border bg-muted/40 flex items-center justify-between">
            <div className="flex items-center gap-2 overflow-hidden">
              <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                {workspace?.name ? workspace.name.slice(0, 2).toUpperCase() : "WS"}
              </div>
              <div className="truncate text-xs font-bold text-foreground">
                {workspace?.name || "My Workspace"}
              </div>
            </div>
            <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold shrink-0 ${
              isDemoMode
                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
            }`}>
              {isDemoMode ? "Demo" : "Live"}
            </span>
          </div>
        </div>

        {/* Create Post Action Button */}
        <div className="p-3">
          <Link
            href="/dashboard/posts/new"
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all shadow-md shadow-primary/20"
          >
            <PlusCircle className="w-4 h-4" />
            Create New Post
          </Link>
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === "/dashboard"
                ? pathname === "/dashboard"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                  isActive
                    ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? "text-primary-foreground" : "text-muted-foreground"}`} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Bottom User Profile */}
        <div className="p-3 border-t border-border/70 flex items-center justify-between">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-indigo-500 to-violet-500 text-white flex items-center justify-center text-xs font-bold shrink-0">
              {user?.name ? user.name.slice(0, 2).toUpperCase() : "AM"}
            </div>
            <div className="truncate text-xs">
              <div className="font-bold text-foreground truncate">{user?.name || "Arjun Mehta"}</div>
              <div className="text-[10px] text-muted-foreground truncate">{user?.email || "demo@social.ai"}</div>
            </div>
          </div>
          <button
            onClick={handleLogout}
            title="Log Out"
            className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* MAIN CONTAINER */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* TOPBAR */}
        <header className="h-16 border-b border-border bg-card/60 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg text-muted-foreground hover:bg-muted"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Global Search Button */}
            <button
              onClick={() => setSearchModalOpen(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border bg-background text-xs text-muted-foreground hover:text-foreground transition-colors w-40 sm:w-64 justify-between"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Search className="w-3.5 h-3.5" /> Search posts, tags...
              </span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] rounded bg-muted font-mono">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-3">
            {/* Demo Mode Toggle */}
            <button
              onClick={handleDemoToggleClick}
              disabled={demoLoading || modeUpdating}
              title={isDemoMode ? "Demo Mode active — click to switch to Live" : "Live Mode active — click to switch to Demo"}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all ${
                isDemoMode
                  ? "bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20"
                  : "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20"
              } ${demoLoading || modeUpdating ? "opacity-60 cursor-not-allowed" : ""}`}
            >
              {isDemoMode ? <ShieldAlert className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isDemoMode ? "Demo" : "Live"}</span>
              <span className={`w-1.5 h-1.5 rounded-full ${isDemoMode ? "bg-amber-500" : "bg-emerald-500"} animate-pulse`} />
            </button>

            {/* Notifications Popover */}
            <div className="relative">
              <button
                onClick={() => setNotificationsOpen(!notificationsOpen)}
                className="relative p-2 rounded-full border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-border bg-card shadow-xl p-4 z-50 space-y-3">
                  <div className="flex items-center justify-between border-b border-border pb-2">
                    <span className="text-xs font-bold text-foreground">
                      Notifications ({unreadCount} unread)
                    </span>
                    <button
                      onClick={markAllNotificationsRead}
                      className="text-[11px] text-primary hover:underline font-semibold"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-2">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-4">
                        No notifications yet.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-2.5 rounded-xl border text-xs space-y-1 transition-colors ${
                            !n.read
                              ? "bg-primary/5 border-primary/30"
                              : "bg-muted/30 border-border/60 text-muted-foreground"
                          }`}
                        >
                          <div className="font-semibold text-foreground flex items-center justify-between">
                            <span>{n.title}</span>
                            <span className="text-[10px] text-muted-foreground">
                              {new Date(n.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                          <p className="text-muted-foreground leading-relaxed">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Help & Evaluation Dialog Trigger */}
            <button
              onClick={() => setHelpModalOpen(true)}
              className="p-2 rounded-full border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              title="Project Documentation & Guide"
            >
              <HelpCircle className="w-4 h-4" />
            </button>

            {/* Theme Switcher */}
            <ThemeToggle />
          </div>
        </header>

        {/* WORKSPACE CONTENT */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>

      {/* MOBILE DRAWER NAVIGATION */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative w-72 bg-card border-r border-border h-full flex flex-col p-4 z-10 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <BrandLogo size="sm" />
              <button onClick={() => setMobileNavOpen(false)}>
                <X className="w-5 h-5 text-muted-foreground" />
              </button>
            </div>
            <Link
              href="/dashboard/posts/new"
              onClick={() => setMobileNavOpen(false)}
              className="py-2.5 px-3 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center justify-center gap-2"
            >
              <PlusCircle className="w-4 h-4" /> Create New Post
            </Link>
            <nav className="flex-1 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileNavOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold ${
                      isActive ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <button
              onClick={handleLogout}
              className="w-full py-2 rounded-lg border border-border text-xs text-destructive flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" /> Log Out
            </button>
          </div>
        </div>
      )}

      {/* GLOBAL SEARCH MODAL */}
      {searchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-2xl w-full max-w-lg p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2 w-full">
                <Search className="w-4 h-4 text-muted-foreground" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search across posts, captions, scheduled jobs, media..."
                  className="w-full bg-transparent text-sm focus:outline-none"
                />
              </div>
              <button onClick={() => setSearchModalOpen(false)}>
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
            <div className="text-xs text-muted-foreground py-2 space-y-2">
              <div className="font-semibold text-foreground">Quick Shortcuts:</div>
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/dashboard/ai-studio"
                  onClick={() => setSearchModalOpen(false)}
                  className="p-2 rounded-lg border border-border hover:bg-muted flex items-center gap-2"
                >
                  <Wand2 className="w-4 h-4 text-primary" /> Open AI Content Studio
                </Link>
                <Link
                  href="/dashboard/calendar"
                  onClick={() => setSearchModalOpen(false)}
                  className="p-2 rounded-lg border border-border hover:bg-muted flex items-center gap-2"
                >
                  <Calendar className="w-4 h-4 text-emerald-500" /> Open Content Calendar
                </Link>
                <Link
                  href="/dashboard/queue"
                  onClick={() => setSearchModalOpen(false)}
                  className="p-2 rounded-lg border border-border hover:bg-muted flex items-center gap-2"
                >
                  <Clock className="w-4 h-4 text-amber-500" /> View Publishing Queue
                </Link>
                <Link
                  href="/dashboard/accounts"
                  onClick={() => setSearchModalOpen(false)}
                  className="p-2 rounded-lg border border-border hover:bg-muted flex items-center gap-2"
                >
                  <Share2 className="w-4 h-4 text-pink-500" /> Manage Social Accounts
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* HELP & MAJOR PROJECT EVALUATION GUIDE MODAL */}
      {helpModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-2xl w-full max-w-xl p-6 shadow-2xl space-y-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-xs">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground">
                    Social.ai College Major Project Guide
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Viva & Demonstration Evaluation Blueprint
                  </p>
                </div>
              </div>
              <button onClick={() => setHelpModalOpen(false)}>
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>

            <div className="space-y-4 text-xs text-muted-foreground leading-relaxed">
              <div className="p-3 rounded-xl bg-primary/5 border border-primary/20 space-y-1">
                <div className="font-bold text-foreground text-xs flex items-center gap-1.5 text-primary">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Demonstration Persona: Brew Haven Cafe (Bengaluru)
                </div>
                <p>
                  The project is pre-seeded with a complete business profile, brand kit, mock social accounts (@brewhavencafe), scheduled jobs, media assets, templates, and analytics snapshots.
                </p>
              </div>

              <div className="space-y-2">
                <div className="font-bold text-foreground">Recommended 5-Minute Viva Flow:</div>
                <ol className="list-decimal pl-4 space-y-1.5">
                  <li>
                    <strong>AI Studio:</strong> Generate post copy with tailored hooks and multi-platform variants.
                  </li>
                  <li>
                    <strong>Post Composer:</strong> Edit caption, inspect live platform previews (Instagram, X, LinkedIn).
                  </li>
                  <li>
                    <strong>Calendar:</strong> Reschedule a post via drag-and-drop or modal to verify backend timestamp update.
                  </li>
                  <li>
                    <strong>Publishing Queue:</strong> View queued background jobs and trigger publisher worker.
                  </li>
                  <li>
                    <strong>Audit Attempts & Analytics:</strong> Review execution latency and success rates.
                  </li>
                </ol>
              </div>

              <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-1">
                <div className="font-semibold text-foreground">Live vs. Demo Mode Architecture:</div>
                <p>
                  All external APIs (Meta, X, Gemini, S3) are wrapped in clean provider abstractions. When API keys are omitted, the platform runs in full Demo Mode with transparent simulation badges. Adding keys in <code>.env</code> immediately connects live APIs.
                </p>
              </div>
            </div>

            <button
              onClick={() => setHelpModalOpen(false)}
              className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
            >
              Got it, continue demonstration
            </button>
          </div>
        </div>
      )}

      {/* Live Mode Confirmation Modal */}
      {showLiveModeConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-amber-500" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">Switch to Live Mode?</h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  You&apos;re switching to Live Mode. Real AI providers and connected social media accounts may be used. Publishing actions can affect your actual social media profiles. No posts will be published merely by switching modes.
                </p>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-400 space-y-1">
              <div className="font-semibold">What changes in Live Mode:</div>
              <ul className="space-y-0.5 ml-3 list-disc">
                <li>AI content generation uses real API keys (Gemini / OpenAI)</li>
                <li>Publishing uses real connected social accounts</li>
                <li>Scheduling queues real publishing jobs</li>
                <li>Publish Now shows an additional confirmation</li>
              </ul>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setShowLiveModeConfirm(false)}
                className="flex-1 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted transition-colors"
              >
                Keep Demo Mode
              </button>
              <button
                onClick={handleConfirmSwitchToLive}
                disabled={modeUpdating}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors disabled:opacity-60"
              >
                {modeUpdating ? "Switching..." : "Confirm: Switch to Live"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
