"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Clock,
  Play,
  Pause,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Layers,
  Settings,
  ArrowRight,
  Zap,
} from "lucide-react";

export default function QueuePage() {
  const [queueData, setQueueData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [runningWorker, setRunningWorker] = useState(false);
  const [workerResult, setWorkerResult] = useState<any>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);

  useEffect(() => {
    fetchQueue();
  }, []);

  const fetchQueue = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/queue");
      if (res.ok) {
        const data = await res.json();
        setQueueData(data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleTogglePause = async () => {
    if (!queueData) return;
    try {
      const nextPaused = !queueData.queuePaused;
      const res = await fetch("/api/queue", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queuePaused: nextPaused }),
      });
      if (res.ok) {
        setQueueData({ ...queueData, queuePaused: nextPaused });
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleRunWorkerNow = async () => {
    setRunningWorker(true);
    setWorkerResult(null);
    setWorkerError(null);
    try {
      const res = await fetch("/api/cron/publisher", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setWorkerResult(data);
        fetchQueue();
      } else {
        const data = await res.json().catch(() => ({}));
        setWorkerError(data.error || "The publishing worker could not be started.");
      }
    } catch (e) {
      setWorkerError(e instanceof Error ? e.message : "The publishing worker could not be reached.");
    } finally {
      setRunningWorker(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight flex items-center gap-2">
            <Clock className="w-6 h-6 text-indigo-500" />
            Publishing Queue & Background Engine
          </h1>
          <p className="text-xs text-muted-foreground">
            Configure optimal posting time slots and inspect persistent background delivery jobs
          </p>
        </div>

        {/* Worker Runner Trigger */}
        <div className="flex items-center gap-3">
          <button
            onClick={handleRunWorkerNow}
            disabled={runningWorker}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-2 shadow-sm transition-all disabled:opacity-50"
          >
            <Zap className={`w-3.5 h-3.5 ${runningWorker ? "animate-spin" : ""}`} />
            {runningWorker ? "Processing Jobs..." : "Run Background Worker Now"}
          </button>
        </div>
      </div>

      {/* Worker Execution Notification if triggered */}
      {workerResult && (
        <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Background worker completed check. Processed <strong>{workerResult.processedCount}</strong> due job(s) at {new Date(workerResult.timestamp).toLocaleTimeString()}.
            </span>
          </div>
          <button onClick={() => setWorkerResult(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}
      {workerError && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-600 dark:text-rose-400">
          {workerError}
        </div>
      )}

      {/* Queue Status & Configuration Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Status card */}
        <div className="p-5 rounded-2xl border border-border bg-card space-y-3">
          <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Queue Status</span>
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                queueData?.queuePaused ? "bg-amber-500" : "bg-emerald-500 animate-pulse"
              }`}
            />
          </div>
          <div className="text-2xl font-extrabold text-foreground">
            {queueData?.queuePaused ? "Paused" : "Ready"}
          </div>
          <p className="text-xs text-muted-foreground">
            {queueData?.queuePaused
              ? "Publishing is suspended. Scheduled posts will not be dispatched until resumed."
              : "The authenticated worker or scheduler will dispatch due jobs. You can also run this workspace's due jobs now."}
          </p>
          <button
            onClick={handleTogglePause}
            className={`w-full py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              queueData?.queuePaused
                ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                : "bg-muted hover:bg-muted/80 text-foreground"
            }`}
          >
            {queueData?.queuePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {queueData?.queuePaused ? "Resume Queue" : "Pause Queue"}
          </button>
        </div>

        {/* Configured Posting Slots */}
        <div className="p-5 rounded-2xl border border-border bg-card space-y-3">
          <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
            <span>Configured Posting Slots</span>
            <span className="text-[10px] text-muted-foreground">{queueData?.timezone || "UTC"} Timezone</span>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {queueData?.preferredTimeSlots?.map((slot: string) => (
              <span
                key={slot}
                className="px-2.5 py-1 rounded-lg bg-primary/10 border border-primary/20 text-xs font-bold text-primary font-mono"
              >
                {slot}
              </span>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Active Days: {queueData?.preferredDays?.join(", ") || "MON-SUN"}
          </p>
          <Link
            href="/dashboard/settings"
            className="text-xs text-primary font-semibold hover:underline block pt-1"
          >
            Configure posting schedule in Settings →
          </Link>
        </div>

        {/* Next Available Auto-Slot */}
        <div className="p-5 rounded-2xl border border-border bg-card space-y-3">
          <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
            Next Available Queue Slot
          </div>
          <div className="text-xl font-bold text-foreground">
            {queueData?.nextAvailableSlot
              ? new Date(queueData.nextAvailableSlot).toLocaleDateString([], {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  timeZone: queueData.timezone || "UTC",
                })
              : "Calculating..."}
          </div>
          <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 font-mono">
            {queueData?.nextAvailableSlot
              ? new Date(queueData.nextAvailableSlot).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  timeZone: queueData.timezone || "UTC",
                })
              : ""}
          </div>
          <p className="text-xs text-muted-foreground">
            When you select &quot;Add to Queue&quot;, your post automatically slots here without slot collision.
          </p>
        </div>
      </div>

      {/* Queued Jobs List */}
      <div className="p-6 rounded-2xl border border-border bg-card space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <Layers className="w-4 h-4 text-primary" />
            Currently Queued Background Jobs ({queueData?.queuedJobs?.length || 0})
          </h2>
          <button
            onClick={fetchQueue}
            className="p-1.5 rounded-lg border border-border hover:bg-muted text-muted-foreground"
            title="Refresh Queue"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            Loading scheduled jobs...
          </div>
        ) : !queueData?.queuedJobs || queueData.queuedJobs.length === 0 ? (
          <div className="py-12 rounded-xl border border-dashed border-border text-center space-y-2">
            <Clock className="w-8 h-8 text-muted-foreground mx-auto" />
            <div className="text-sm font-bold text-foreground">The queue is currently empty</div>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Posts scheduled for upcoming time slots or added via &quot;Add to Queue&quot; will appear here.
            </p>
            <Link
              href="/dashboard/posts/new"
              className="text-xs text-primary font-semibold hover:underline inline-block mt-2"
            >
              Add a post to queue →
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {queueData.queuedJobs.map((job: any) => (
              <div
                key={job.id}
                className="p-4 rounded-xl border border-border bg-background flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-foreground">
                      {job.post?.title || job.post?.content.slice(0, 35)}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-500/10 text-indigo-500">
                      {job.status}
                    </span>
                  </div>
                  <p className="text-muted-foreground line-clamp-1">
                    {job.post?.content}
                  </p>
                  <div className="text-[11px] text-muted-foreground">
                    Target: <strong>{job.post?.targetPlatforms}</strong> • Scheduled Run:{" "}
                    <strong>{new Date(job.runAt).toLocaleString()}</strong> • Retries:{" "}
                    {job.attemptCount}/{job.maxRetries}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-muted-foreground">
                    Job ID: {job.id.slice(0, 8)}...
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
