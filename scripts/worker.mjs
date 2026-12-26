import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

for (const envFile of [".env.local", ".env"]) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath)) {
    dotenv.config({ path: fullPath, override: false });
  }
}

const publisherUrl = (
  process.env.PUBLISHER_API_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  "http://127.0.0.1:3000"
).replace(/\/$/, "");
const cronSecret = (process.env.CRON_SECRET || "").trim();
const pollIntervalMs = Number(process.env.PUBLISHER_POLL_INTERVAL_MS || 5000);
const requestTimeoutMs = 20_000;

if (cronSecret.length < 32) {
  console.error("[Social.ai Worker] Set CRON_SECRET to a random value of at least 32 characters.");
  process.exit(1);
}
if (!Number.isFinite(pollIntervalMs) || pollIntervalMs < 1000) {
  console.error("[Social.ai Worker] PUBLISHER_POLL_INTERVAL_MS must be at least 1000.");
  process.exit(1);
}

console.log(`[Social.ai Worker] Calling the authenticated publisher at ${publisherUrl}/api/cron/publisher every ${pollIntervalMs} ms.`);

let stopping = false;
let inFlight = false;
let timer;

async function pollPublisher() {
  if (stopping || inFlight) return;
  inFlight = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);

  try {
    const response = await fetch(`${publisherUrl}/api/cron/publisher`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cronSecret}` },
      signal: controller.signal,
    });
    if (!response.ok) {
      console.error(`[Social.ai Worker] Publisher returned HTTP ${response.status}. Check app availability and CRON_SECRET configuration.`);
      return;
    }

    const result = await response.json().catch(() => ({}));
    if (result.processedCount > 0) {
      console.log(`[Social.ai Worker] Processed ${result.processedCount} due publishing job(s).`);
    }
  } catch (error) {
    const message = error?.name === "AbortError" ? "request timed out" : error?.message || "request failed";
    console.error(`[Social.ai Worker] Could not reach publisher (${message}); will retry next cycle.`);
  } finally {
    clearTimeout(timeout);
    inFlight = false;
  }
}

function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  console.log(`[Social.ai Worker] Received ${signal}; shutting down.`);
  process.exit(0);
}

timer = setInterval(pollPublisher, pollIntervalMs);
void pollPublisher();
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
