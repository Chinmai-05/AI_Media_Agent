# SocialAI — Installation and User Guide

**Full Project Name:** SocialAI – AI-Based Social Media Agent for Automated Content Generation and Management  
**Document Version:** 1.0  
**Project Root:** `social.ai/`  
**Primary Stack:** Next.js 14.2 (App Router) · React 18 · TypeScript 5.6 · Tailwind CSS 3.4 · Prisma 5.22 · SQLite / PostgreSQL · Sharp 0.35 · Supabase Storage · Hugging Face ZeroGPU · Instagram Graph API · Telegram Bot API

---

## Table of Contents

- [Chapter 1 – Introduction](#chapter-1--introduction)
- [Chapter 2 – System Requirements](#chapter-2--system-requirements)
- [Chapter 3 – Technology Stack](#chapter-3--technology-stack)
- [Chapter 4 – Installation and Setup](#chapter-4--installation-and-setup)
- [Chapter 5 – Environment Configuration](#chapter-5--environment-configuration)
- [Chapter 6 – User Guide](#chapter-6--user-guide)
- [Chapter 7 – AI Image Generation](#chapter-7--ai-image-generation)
- [Chapter 8 – Social Media Publishing](#chapter-8--social-media-publishing)
- [Chapter 9 – Scheduling and Background Processing](#chapter-9--scheduling-and-background-processing)
- [Chapter 10 – Troubleshooting](#chapter-10--troubleshooting)
- [Chapter 11 – Security and Best Practices](#chapter-11--security-and-best-practices)
- [Chapter 12 – Conclusion](#chapter-12--conclusion)

---

## Chapter 1 – Introduction

### 1.1 Project Overview
**SocialAI** (`social.ai`) is a full-stack AI-powered social media management and automation platform built with Next.js 14 (App Router), TypeScript, Prisma ORM, and modular AI and publishing adapters. It provides a unified workspace where individuals, small businesses, cafes, agencies, and project evaluators can generate multi-platform social campaigns, synthesize visuals remotely using Stable Diffusion 1.5 on Hugging Face ZeroGPU, host media assets on Supabase Storage, preview posts, schedule campaigns on a timezone-aware calendar, and publish to social channels with full audit logging.

### 1.2 Purpose and Main Objectives
SocialAI solves the fragmentation of switching between separate AI writing tools, image generators, cloud storage hosts, and native social dashboards by delivering one end-to-end automated pipeline:

1. **Workspace-Aware AI Copywriting:** Merge business profiles (`BusinessProfile`) and brand guidelines (`BrandKit`) into campaign copy, hooks, hashtags, CTAs, and video scripts.
2. **Remote GPU Image Synthesis:** Offload Stable Diffusion 1.5 inference to a Hugging Face ZeroGPU Gradio Space (`Chinmai05/socialai-sd15`)—requiring zero local GPU hardware—with automatic upload to Supabase Storage.
3. **Format-Safe Automated Publishing:** Automatically detect image bytes and convert non-JPEG/PNG assets (such as `image/webp` from Gradio) or oversized Telegram attachments (`> 10 MB`) into JPEG via `sharp`, preserving the user's original media library asset.
4. **Reliable Background Scheduling:** Dispatch due posts independently of the browser through `scripts/worker.mjs` and `/api/cron/publisher` using atomic job locking, duplicate-publish prevention, and exponential backoff retries.
5. **Safe Default Evaluation (`Demo Mode`):** Default every new workspace to `demoMode = true` so evaluators can test every workflow safely without API costs or accidental live posts, while strictly blocking silent fallback to simulated responses during Live Mode.

### 1.3 Target Users
- **Small Businesses & Hospitality Brands** (exemplified by the pre-seeded *Brew Haven Cafe* workspace) managing recurring promotions across Instagram and Telegram.
- **Content Creators & Solo Marketers** seeking rapid text, video script, and Stable Diffusion visual workflows.
- **Academic Project Evaluators & Developers** demonstrating full-stack Next.js, ORM modeling, OAuth flows, image pipelines, and worker queues.

### 1.4 Implementation Status Matrix (Verified Against Source Code)
To maintain strict technical accuracy, SocialAI capabilities fall into four verified implementation tiers:

| Module / Capability | Status | Details Verified in Codebase |
|---|---|---|
| **Authentication, Workspaces & Brand Kit** | **Fully Implemented** | Email/password signup & login (`bcryptjs`, HTTP-only `jose` JWT sessions), 1-click Demo login (`demo@social.ai`), onboarding wizard, `BusinessProfile`, and `BrandKit`. |
| **AI Text & Video Script Generation** | **Fully Implemented (Demo Ready / Key Optional)** | `lib/ai/index.ts` supports **Google Gemini**, **OpenAI**, **OpenRouter**, **Groq**, and built-in **Demo Simulator**; Video Script Generator supports multi-scene scripts + `VideoScriptDraft` persistence. |
| **AI Image Generation (Hugging Face ZeroGPU)** | **Fully Implemented (Requires `HF_TOKEN` & Running Space)** | `HuggingFaceSpaceImageAdapter` in `lib/ai/image-providers.ts` connects to `Chinmai05/socialai-sd15` via `/gradio_api/info`, `POST /gradio_api/call/v2/generate_image`, SSE polling, `X-HF-Authorization`, and Supabase upload. Also supports `colab`, `openai`, and `demo`. |
| **Supabase Storage (`social-ai-media`)** | **Fully Implemented (Requires Project Keys)** | `lib/storage/supabase.ts` uploads user/AI media under `<user_id>/media/` or `<user_id>/posts/<post_id>/`, with `/api/supabase/health` diagnostics and local `/uploads/` fallback when configured as `local`. |
| **Instagram Publishing (`IGA...` & OAuth)** | **Fully Implemented (Requires Token / Meta App Credentials)** | `lib/publishing/instagram.ts` + `instagram-media.ts` support container creation, status polling, publication, WebP-to-JPEG conversion via `sharp`, Instagram Login OAuth, Facebook Login Page-linked IG discovery, and `INSTAGRAM_ACCESS_TOKEN` (`IGA...`) fallback. *Live Meta API delivery requires your connected IG token/app.* |
| **Telegram Channel Publishing** | **Fully Implemented (Requires Bot Token & Channel)** | `lib/publishing/telegram.ts` + `telegram-media.ts` verify bots (`/api/oauth/telegram/verify`), auto-convert WebP and `> 10 MB` images to JPEG via `sharp`, upload to `social-ai-media`, verify anonymous accessibility, and call `sendPhoto` / `sendMessage`. |
| **Facebook Pages & LinkedIn Publishing** | **Implemented Adapters (Requires Registered Apps & Review)** | `lib/publishing/facebook.ts`, `lib/publishing/meta-oauth.ts`, `lib/publishing/linkedin.ts`, and OAuth routes are implemented and unit-tested with mocked APIs. Live publishing awaits registered Meta/LinkedIn developer app credentials and required platform permissions/review (`pages_manage_posts`, `Share on LinkedIn`, `Community Management API`). |
| **Background Scheduler & Cron Worker** | **Fully Implemented** | `lib/scheduling/queue.ts` + `scripts/worker.mjs` + `/api/cron/publisher` provide atomic locking, stale-job recovery, duplicate guards, and exponential backoff (`2^attempt * 2` min). |
| **Analytics Suite (`/dashboard/analytics`)** | **Partially Implemented (Hybrid Telemetry)** | Aggregates real Prisma `Post` counts (`totalPosts`, `publishedPosts`, `scheduledPosts`, `failedPosts`), while timeline impressions/engagement come from `AnalyticsSnapshot` seeded/demo records (`isDemo: true`) and a static platform breakdown; does not fetch live Meta/LinkedIn Insights APIs. |
| **X (Twitter), Pinterest, YouTube** | **Partial / Demo-Only** | X has a text-only live publisher (`publishToX` in `lib/publishing/index.ts`) without an interactive `/api/oauth/x` connect route; Pinterest and YouTube run in Demo Simulation Mode only. |

### 1.5 System Architecture Overview

```mermaid
flowchart TD
    Browser["User Browser (React 18 / Tailwind CSS UI)"] --> Next["Next.js 14 App Router (Port 3000)"]
    Next --> API["REST API Routes (/api/ai/*, /api/media, /api/posts/*, /api/oauth/*)"]
    API --> Auth["Auth & Workspace Guard (jose JWT + bcryptjs + AES-256-GCM)"]
    API --> AISvc["AI Orchestration (lib/ai/index.ts + image-providers.ts)"]
    API --> PubSvc["Publishing Orchestrator & Sharp Media Prep (lib/publishing/*)"]
    AISvc --> TextLLM["External Text LLMs (Gemini / OpenAI / OpenRouter / Groq) or Demo Engine"]
    AISvc --> HF["Hugging Face ZeroGPU Space (Chinmai05/socialai-sd15 Gradio API)"]
    API --> Storage["Media Storage (lib/storage/supabase.ts -> social-ai-media)"]
    PubSvc --> Storage
    PubSvc --> MetaIG["Instagram Graph API / Meta Graph API"]
    PubSvc --> TG["Telegram Bot API (sendPhoto / sendMessage)"]
    PubSvc --> OtherOAuth["LinkedIn / Facebook Page Adapters (OAuth Credentials Required)"]
    Worker["Background Worker (scripts/worker.mjs)"] --> Cron["GET/POST /api/cron/publisher (CRON_SECRET)"]
    Cron --> Queue["Queue Engine (lib/scheduling/queue.ts)"]
    Queue --> DB[(Prisma ORM: SQLite dev.db or PostgreSQL 16)]
    API --> DB
    Queue --> PubSvc
```

---

## Chapter 2 – System Requirements

| Requirement Category | Minimum (Local Development / Demo Mode) | Recommended (Full Live AI + Publishing Pipeline) |
|---|---|---|
| **Operating System** | Windows 10/11, macOS 13+, or Linux (Ubuntu 20.04+) | Windows 11 (x64), macOS 14+, or Ubuntu 22.04 LTS with native `sharp` binaries |
| **Node.js Version** | Node.js `v18.17+` | Node.js `v20 LTS` or `v22 LTS` (verified on Node `v22.20.0`) |
| **npm Version** | `npm v9+` | `npm v10+` |
| **Development Tools** | Terminal (PowerShell / Bash), modern code editor | Git, VS Code, Docker Desktop + Docker Compose (optional for PostgreSQL/Redis stack) |
| **Web Browser** | Chrome 115+, Edge 115+, Firefox 115+, or Safari 16+ | Latest Google Chrome or Microsoft Edge |
| **Database** | SQLite (built-in via `prisma/schema.prisma`, `file:./dev.db`) | PostgreSQL 16 (`prisma/schema.postgresql.prisma`) via Docker or managed host |
| **Local GPU / RAM** | 4 GB RAM, 1 GB free disk space (no local GPU required) | 8+ GB RAM (Stable Diffusion 1.5 runs remotely on Hugging Face ZeroGPU) |
| **Internet Connectivity** | Not required for Demo Mode after `npm install` | Broadband internet required for Hugging Face ZeroGPU, Supabase Storage, LLMs, Instagram, and Telegram APIs |
| **External Services** | None required for Demo evaluation | Supabase project (public `social-ai-media` bucket), Hugging Face account (`HF_TOKEN`), AI text provider API key, Instagram Professional account + Telegram Bot |

---

## Chapter 3 – Technology Stack

All technologies listed below were directly verified in `package.json`, `prisma/`, and source modules:

| Technology | Version / Package | Role in SocialAI |
|---|---|---|
| **Next.js (App Router)** | `next@14.2.15` | Full-stack React framework powering SSR pages (`/dashboard/*`), marketing routes, and server-side API route handlers (`/api/*`). Configured with `experimental.serverComponentsExternalPackages: ["sharp"]`. |
| **React** | `react@18.3.1`, `react-dom@18.3.1` | Component rendering, client state (`DemoModeProvider`), interactive post composer, and calendar views. |
| **TypeScript** | `typescript@5.6.3` | Static type safety across API contracts, database queries, AI responses, and publishing adapters. |
| **Tailwind CSS** | `tailwindcss@3.4.14` | Utility-first dark/light design system styling marketing pages and the dashboard UI. |
| **Lucide React & Recharts** | `lucide-react@0.454.0`, `recharts@2.13.0` | Iconography (`lucide-react`) and dashboard analytics area/bar charts (`recharts`). |
| **Zod & React Hook Form** | `zod@3.23.8`, `react-hook-form@7.53.1` | Schema validation and form management. |
| **Prisma ORM** | `prisma@5.22.0`, `@prisma/client@5.22.0` | Strongly typed database client managing `User`, `Workspace`, `Post`, `PostVariant`, `ScheduledJob`, `PublishingAttempt`, `MediaAsset`, `SocialAccount`, and `UsageRecord` (`SQLite` locally; `schema.postgresql.prisma` for Postgres). |
| **Authentication & Security** | `jose@5.9.6`, `bcryptjs@2.4.3`, Node `crypto` | Password hashing (`bcryptjs`), signed HS256 HTTP-only session cookies (`jose`), and AES-256-GCM at-rest encryption (`lib/security/encryption.ts`) for OAuth/bot tokens. |
| **Sharp Image Processing** | `sharp@0.35.6` | Inspects raw binary image headers/metadata and converts WebP/other raster formats (or `> 10 MB` images) into high-quality JPEG deliverables for Instagram (`<= 8 MB`) and Telegram (`<= 10 MB`). |
| **Supabase SDK & SSR** | `@supabase/supabase-js@2.121.0`, `@supabase/ssr@0.12.7`, `supabase@3.7.0` CLI | Uploads user/AI images to the public `social-ai-media` bucket and verifies project health (`/api/supabase/health`) without exposing service-role/secret keys to the browser. |
| **AI Text Orchestration** | `fetch` REST adapters (`lib/ai/index.ts`) | Connects to Google Gemini, OpenAI, OpenRouter, Groq (`openai/gpt-oss-20b`), or the built-in Demo simulator with bounded retry logic. |
| **Hugging Face ZeroGPU** | Gradio 5 REST + SSE (`lib/ai/image-providers.ts`) | Runs Stable Diffusion 1.5 remotely on ZeroGPU (`Chinmai05/socialai-sd15`) via `/gradio_api/info`, `POST /gradio_api/call/v2/generate_image`, and SSE polling with `X-HF-Authorization: Bearer`. |
| **Instagram & Meta Graph API** | Graph API `v21.0` / `v26.0` | Handles Instagram Login OAuth, Facebook Login Page/IG discovery, media container creation, processing polling, and live publication. |
| **Telegram Bot API** | Bot API HTTPS REST (`lib/publishing/telegram.ts`) | Validates bots (`getMe`, `getChat`, test post) and publishes messages/images (`sendMessage`, `sendPhoto`). |
| **Testing & Tooling** | `vitest@2.1.3`, `eslint@8.57.1`, `dotenv@18.0.0` | Automated unit/integration testing (`27` test files, `258` tests), linting, and worker environment loading. |

---

## Chapter 4 – Installation and Setup

Follow these verified steps in exact order inside `C:\Editing\Algo_Vis\social.ai`:

```mermaid
flowchart LR
    S1["1. Open social.ai Dir"] --> S2["2. npm install"]
    S2 --> S3["3. Copy .env.example to .env.local"]
    S3 --> S4["4. npx prisma generate && npx prisma db push"]
    S4 --> S5["5. npm run db:seed"]
    S5 --> S6["6. Configure Supabase Bucket & Tokens"]
    S6 --> S7["7. npm run dev (Port 3000) & npm run worker"]
```

### Step 1 — Navigate to the Project Directory
```powershell
cd C:\Editing\Algo_Vis\social.ai
```

### Step 2 — Install Node Dependencies
```powershell
npm install
```
> **Note:** On Windows, `npm install` downloads platform-native `sharp` (`@img/sharp-win32-x64`) binaries required for automatic WebP-to-JPEG conversion. If switching machines cleanly with an unchanged lockfile, `npm ci` may also be used.

### Step 3 — Create Environment Configuration File
Create `.env.local` from `.env.example` (never commit `.env.local` to Git):
```powershell
Copy-Item .env.example .env.local
```
Update `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, and `CRON_SECRET` (minimum 32 characters for `CRON_SECRET`) in `.env.local`. Keep `DATABASE_URL="file:./dev.db"` for zero-config SQLite development.

### Step 4 — Generate Prisma Client and Push Schema
> **Important:** `prisma/schema.prisma` uses SQLite and manages schema state via `db push` (there is no `prisma/migrations/` folder for `prisma migrate dev`).

```powershell
npx prisma generate
npx prisma db push
```

### Step 5 — Seed Initial Evaluation Data
Populate the *Brew Haven Cafe* demo account, workspace, brand kit, templates, and analytics snapshots:
```powershell
npm run db:seed
```

### Step 6 — Configure Supabase Storage (`social-ai-media`)
1. Create a Supabase project and obtain your **Project URL**, **Publishable Key** (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), and **Secret Key** (`SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY`).
2. Create the public `social-ai-media` bucket and storage policies by applying `supabase/migrations/20261222111737_social_ai_media_storage.sql` (via Supabase SQL Editor or `npx supabase db push` after `npx supabase login` and `npx supabase link --project-ref YOUR_PROJECT_REF`).
3. Set `STORAGE_PROVIDER="supabase"`, `STORAGE_BUCKET="social-ai-media"`, and your Supabase keys in `.env.local`.
4. Verify connectivity once the server starts by opening `http://localhost:3000/api/supabase/health`.

### Step 7 — Configure AI Text Provider (Optional for Demo Mode)
Set **one** provider in `.env.local`:
- **Gemini:** `AI_TEXT_PROVIDER="gemini"`, `AI_TEXT_API_KEY="YOUR_GEMINI_API_KEY"`, `AI_TEXT_MODEL="gemini-3.8-flash"`
- **Groq:** `AI_TEXT_PROVIDER="groq"`, `GROQ_API_KEY="YOUR_GROQ_API_KEY"`, `GROQ_MODEL="openai/gpt-oss-20b"`
- **OpenAI:** `AI_TEXT_PROVIDER="openai"`, `AI_TEXT_API_KEY="YOUR_OPENAI_API_KEY"`, `AI_TEXT_MODEL="gpt-4o-mini"`
- **OpenRouter:** `AI_TEXT_PROVIDER="openrouter"`, `AI_TEXT_API_KEY="YOUR_OPENROUTER_API_KEY"`, `AI_TEXT_MODEL="minimax/minimax-m3.1-flash:free"`

### Step 8 — Configure Hugging Face ZeroGPU Image Generation
Add to `.env.local`:
```env
AI_IMAGE_PROVIDER="huggingface"
HF_SPACE_URL="https://chinmai05-socialai-sd15.hf.space"
HF_TOKEN="YOUR_HUGGING_FACE_TOKEN"
```
Confirm your Space is `RUNNING` at `https://chinmai05-socialai-sd15.hf.space/gradio_api/info` (HTTP `200`).

### Step 9 — Configure Social Media Integrations (Instagram & Telegram)
- **Instagram (`IGA...` Token or OAuth):** Either connect interactively under **Dashboard → Social Accounts** (requires `INSTAGRAM_APP_ID` + `INSTAGRAM_APP_SECRET` or `META_APP_ID` + `META_APP_SECRET`), or configure server fallback `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_USER_ID`, `INSTAGRAM_AUTH_METHOD="INSTAGRAM_LOGIN"`, and `INSTAGRAM_GRAPH_API_HOST="https://graph.instagram.com"`.
- **Telegram:** Connect inside **Dashboard → Social Accounts → Connect Telegram** (encrypted per-workspace in DB) or set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHANNEL_ID` in `.env.local`.

### Step 10 — Start the Development Server and Background Worker
Terminal 1 (Web Application):
```powershell
npm run dev
```
Terminal 2 (Optional — Required for automatic background publishing of scheduled posts):
```powershell
npm run worker
```
Open **`http://localhost:3000`** in your browser.

### Optional — PostgreSQL & Docker Compose Deployment
The repository includes `Dockerfile`, `docker-compose.yml`, and `prisma/schema.postgresql.prisma` to run Next.js, PostgreSQL 16, Redis 7, and the worker container together:
```powershell
docker compose up --build
```
*(Ensure `.env` provides `POSTGRES_PASSWORD`, `AUTH_SECRET`, and `CRON_SECRET` before running Docker Compose.)*

---

## Chapter 5 – Environment Configuration

> **Security Rule:** Every secret key (`AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `HF_TOKEN`, `AI_*_API_KEY`, `GROQ_API_KEY`, `*_APP_SECRET`, `TELEGRAM_BOT_TOKEN`, `COLAB_IMAGE_API_TOKEN`) **must remain strictly server-side**. Only variables prefixed with `NEXT_PUBLIC_` are exposed to browser JavaScript by Next.js. **Never use `NEXT_PUBLIC_` for tokens or secrets.**

### 5.1 Core, Database, Auth & Worker Variables

| Variable | Purpose | Required | Where to Obtain / Value |
|---|---|---|---|
| `NEXT_PUBLIC_APP_URL` | Base URL for OAuth callbacks and absolute URL resolution | Yes | `http://localhost:3000` (local) or `https://yourdomain.com` |
| `DATABASE_URL` | Prisma database connection URI | Yes | `"file:./dev.db"` (SQLite) or PostgreSQL URI |
| `AUTH_SECRET` | Signs HS256 JWT user session cookies (`jose`) | Yes (Prod) | Random 32+ char string (`openssl rand -hex 32`) |
| `TOKEN_ENCRYPTION_KEY` | Dedicated AES-256-GCM key for stored OAuth/bot tokens | Recommended | Random 32+ char string (falls back to `AUTH_SECRET` if unset) |
| `CRON_SECRET` | Bearer secret protecting `/api/cron/publisher` | For Worker | Random 32+ char string shared by app & worker |
| `PUBLISHER_API_URL` | Base URL polled by `scripts/worker.mjs` | Optional | Defaults to `NEXT_PUBLIC_APP_URL` / `http://127.0.0.1:3000` |
| `PUBLISHER_POLL_INTERVAL_MS` | Worker poll interval in milliseconds (min `1000`) | Optional | Default `5000` |
| `REDIS_URL` | Redis connection URL used in Docker Compose stack | Optional | `redis://localhost:6379` |
| `POSTGRES_PASSWORD` | PostgreSQL database password used by `docker-compose.yml` | For Docker Compose | User-defined database password (`YOUR_DB_PASSWORD`) |

### 5.2 AI Text & Video Script Provider Variables

| Variable | Purpose | Required | Where to Obtain / Value |
|---|---|---|---|
| `AI_TEXT_PROVIDER` | Active LLM backend (`demo`, `gemini`, `openai`, `openrouter`, `groq`) | Optional (`demo` default) | Server config (`"demo"` requires no key) |
| `AI_TEXT_API_KEY` | API key for Gemini, OpenAI, or OpenRouter | When live text enabled (non-Groq) | Google AI Studio / OpenAI / OpenRouter dashboard (`YOUR_API_KEY`) |
| `AI_TEXT_MODEL` | Override default chat/text model ID | Optional | e.g., `gemini-3.8-flash`, `gpt-4o-mini`, `minimax/minimax-m3.1-flash:free` |
| `GROQ_API_KEY` | Server API key when `AI_TEXT_PROVIDER="groq"` | When `AI_TEXT_PROVIDER="groq"` | `https://console.groq.com/keys` (`YOUR_GROQ_API_KEY`) |
| `GROQ_MODEL` | Groq model ID | Optional | Default `openai/gpt-oss-20b` |

### 5.3 AI Image Generation Variables

| Variable | Purpose | Required | Where to Obtain / Value |
|---|---|---|---|
| `AI_IMAGE_PROVIDER` | Active image backend (`demo`, `huggingface`, `colab`, `openai`) | Optional (`demo` default) | Server config (`"huggingface"` recommended for ZeroGPU) |
| `HF_SPACE_URL` | Base HTTPS URL of the Hugging Face Gradio Space | When `huggingface` selected | `https://chinmai05-socialai-sd15.hf.space` |
| `HF_TOKEN` | Hugging Face token sent via `X-HF-Authorization: Bearer` | When `huggingface` selected | `https://huggingface.co/settings/tokens` (`YOUR_HF_TOKEN`) |
| `COLAB_IMAGE_API_URL` | Active tunnel URL for Colab SD 1.5 notebook (`notebooks/`) | Only if `colab` selected | Output of your running Colab tunnel (`YOUR_TUNNEL_URL`) |
| `COLAB_IMAGE_API_TOKEN` | Bearer token generated by Colab notebook | Only if `colab` selected | Colab notebook cell output (`YOUR_COLAB_TOKEN`) |
| `AI_IMAGE_API_KEY` | OpenAI API key for DALL-E image generation | Only if `openai` selected | `https://platform.openai.com/api-keys` (`YOUR_OPENAI_API_KEY`) |
| `AI_IMAGE_MODEL` | OpenAI image model override | Optional | Default `dall-e-3` |

### 5.4 Supabase Storage & SSR Client Variables

| Variable | Purpose | Required | Where to Obtain / Value |
|---|---|---|---|
| `STORAGE_PROVIDER` | Media backend (`supabase`, `local`, or `s3`) | Yes for Live IG/TG (`supabase`) | `"supabase"` (use `"local"` for offline dev) |
| `STORAGE_BUCKET` | Target Supabase Storage bucket name | Yes (`supabase`) | `"social-ai-media"` |
| `STORAGE_REGION` | Storage bucket region identifier (optional S3/Supabase override) | Optional | `"auto"` / `"eu-west-1"` |
| `NEXT_PUBLIC_STORAGE_BUCKET` | Public bucket identifier for UI diagnostics | Optional | `"social-ai-media"` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase HTTPS project URL | Yes (`supabase`) | Supabase Project Settings -> Data API (`https://your-project-ref.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public client publishable key (`sb_publishable_...`) | Recommended (`@supabase/ssr`) | Supabase Project Settings -> API Keys (`YOUR_PUBLISHABLE_KEY`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Legacy public anon key fallback | Optional fallback | Supabase API Keys (legacy tab) |
| `SUPABASE_JWKS_URL` | Public JWKS endpoint for server JWT verification | Optional | `https://your-project-ref.supabase.co/auth/v1/.well-known/jwks.json` |
| `SUPABASE_SECRET_KEY` | Server-only Supabase secret key (`sb_secret_...`) for bucket uploads | Yes (`supabase` uploads) | Supabase API Keys (`YOUR_SUPABASE_SECRET_KEY`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Legacy server-only service role key fallback | Alternative to `SUPABASE_SECRET_KEY` | Supabase Legacy API Keys (`YOUR_SERVICE_ROLE_KEY`) |

### 5.5 Social Platform Integration Variables

| Variable | Purpose | Required | Where to Obtain / Value |
|---|---|---|---|
| `INSTAGRAM_APP_ID` / `INSTAGRAM_APP_SECRET` | Instagram Login OAuth app credentials | For IG Login OAuth | Meta App Dashboard -> Instagram -> API setup with Instagram login (`YOUR_INSTAGRAM_APP_*`) |
| `INSTAGRAM_OAUTH_REDIRECT_URI` | Exact redirect URI registered in Meta | For IG Login OAuth | `http://localhost:3000/api/oauth/instagram/callback` |
| `INSTAGRAM_ACCESS_TOKEN` | Server-wide IG token fallback (supports `IGA...` tokens) | If not using OAuth UI | Meta Instagram User Token generator (`YOUR_IGA_TOKEN`) |
| `INSTAGRAM_USER_ID` / `INSTAGRAM_USERNAME` | Numeric IG Professional User ID & fallback handle label | With fallback token | Instagram Graph API / Meta Dashboard (`YOUR_IG_USER_ID`) |
| `INSTAGRAM_AUTH_METHOD` | Auth routing mode (`INSTAGRAM_LOGIN` or `FACEBOOK_LOGIN`) | With fallback token | `"INSTAGRAM_LOGIN"` or `"FACEBOOK_LOGIN"` |
| `INSTAGRAM_GRAPH_API_HOST` | Host for Instagram Login API calls | Optional | `"https://graph.instagram.com"` |
| `META_APP_ID` / `META_APP_SECRET` | Facebook Login & Page-linked IG discovery credentials | For Facebook OAuth | Meta App Dashboard -> App Settings -> Basic (`YOUR_META_APP_*`) |
| `META_OAUTH_REDIRECT_URI` | Redirect URI for Facebook Login callback | For Facebook OAuth | `http://localhost:3000/api/oauth/meta/callback` |
| `META_GRAPH_API_VERSION` | Graph API version override | Optional | `"v21.0"` (Facebook/OAuth), `"v26.0"` (Instagram publish) |
| `TELEGRAM_BOT_TOKEN` | Bot token fallback if not connected per-workspace in UI | For Telegram (`env` mode) | `@BotFather` in Telegram (`YOUR_TELEGRAM_BOT_TOKEN`) |
| `TELEGRAM_CHANNEL_ID` | Target channel username (`@channel`) or numeric ID (`-100...`) | For Telegram (`env` mode) | Telegram channel settings (`@your_channel_username`) |
| `LINKEDIN_CLIENT_ID` / `LINKEDIN_CLIENT_SECRET` / `LINKEDIN_REDIRECT_URI` | LinkedIn OAuth 2.0 credentials | If enabling LinkedIn OAuth | `https://www.linkedin.com/developers/apps` (`http://localhost:3000/api/oauth/linkedin/callback`) |
| `X_CLIENT_ID` / `X_CLIENT_SECRET` / `PINTEREST_APP_ID` / `PINTEREST_APP_SECRET` | Reserved placeholders in `.env.example` | Not used by active OAuth UI | External Developer Portals (no interactive OAuth flow implemented) |

---

## Chapter 6 – User Guide

### 6.1 Registration and Login (`/signup`, `/login`, `/onboarding`)
- **What it does:** Authenticates users into workspace-isolated sessions using signed cookies.
- **Where to access:** `http://localhost:3000/login` or `/signup`.
- **Steps:**
  1. For instant evaluation, click **"1-Click Demo Evaluation Login"** (logs into `demo@social.ai` / `Password123!` in the *Brew Haven Cafe* workspace).
  2. For a new account, register on `/signup` (`POST /api/auth/signup`), then complete `/onboarding` to set your Business Name, Industry, Target Audience, and initial Brand Tone.
- **Expected Result:** Redirects to `/dashboard` with workspace header and navigation active.
- **Limitations:** Workspaces start in **Demo Mode (`demo`)** by default for safety. Switch to **Live Mode** in the top bar only when external credentials are configured.

### 6.2 Dashboard Navigation & Mode Control (`/dashboard`)
- **Sidebar Navigation:** Provides access to *Overview*, *AI Content Studio*, *Video Script Generator*, *AI Image Canvas*, *Content Calendar*, *Posts & Drafts*, *Publishing Queue*, *Social Accounts*, *Media Library*, *Content Templates*, *Brand Kit & Voice*, *Analytics Suite*, and *Settings*.
- **Demo vs. Live Toggle:** Top-bar badge calls `/api/mode` (`PATCH`) to switch the workspace between `Demo` (cost-free simulated APIs) and `Live` (real external AI and social APIs).

### 6.3 AI Content Generation & Video Scripts (`/dashboard/ai-studio`, `/dashboard/ai-studio/video-script`)
- **What it does:** Generates structured multi-platform campaigns (Headline, Hook, Main Message, CTA, Hashtags, Image Prompt, Suggested Time, and Platform Variants). The **Video Script Generator** produces timed multi-scene short-form video scripts (`VideoScriptDraft`) with camera directions, dialogue, and voice-over text.
- **Steps:**
  1. Enter a **Campaign Topic**, **Content Type** (e.g., *Promotional post*), **Objective**, target **Platforms**, and **Tone**.
  2. Click **Generate Campaign** (`POST /api/ai/generate`). Use **Refine** (`/api/ai/refine`) or click **Open in Image Studio** / **Send to Post Composer**.
- **Expected Result:** Platform-tailored captions respecting platform limits (e.g., `280` chars for X, `2200` for Instagram, `1024` for Telegram photo captions).
- **Limitations:** Live generation fails explicitly if the selected `AI_TEXT_PROVIDER` key is invalid or quota-limited (never silently faking Demo copy in Live Mode).

### 6.4 AI Image Generation (`/dashboard/ai-studio/images`)
- **What it does:** Generates commercial visuals using Hugging Face ZeroGPU Stable Diffusion 1.5 (in Live Mode) or curated Demo imagery, overlays customizable **Branded Text Overlay** banners, and saves assets directly to Supabase Storage.
- **Steps:** Select preset/custom prompt, Negative Prompt, Steps (`10–40`), Seed (optional), Aspect Ratio (`1:1`, `4:5`, `16:9`, `9:16`), and click **Generate Live AI Image** (or **Generate Demo Visual**).
- **Expected Result:** Displays preview, uploads to `social-ai-media`, creates a `MediaAsset` (`READY`), and enables **Attach to New Post**. *(See Chapter 7 for full details.)*

### 6.5 Brand Kit & Content Templates (`/dashboard/brand-kit`, `/dashboard/templates`)
- **Brand Kit (`/dashboard/brand-kit`):** Stores brand palette hex colors, brand tone, writing style, preferred hashtags, prohibited phrases, and CTA style injected automatically into AI prompts.
- **Content Templates (`/dashboard/templates`):** Reusable system and workspace caption/prompt templates filterable by category (*Promotion*, *Educational*, *Announcement*, *Event*, etc.).

### 6.6 Media Library (`/dashboard/media`)
- **What it does:** Uploads, previews, searches, filters (`READY`, image/video), and deletes `MediaAsset` files stored in Supabase `social-ai-media` (or local `public/uploads/`).
- **Limitations:** Enforces allowed MIME types (`JPEG`, `PNG`, `WEBP`, `GIF`, `MP4`, `MOV`) and size caps (`50 MiB` bucket limit).

### 6.7 Creating, Scheduling, and Publishing Posts (`/dashboard/posts/new`, `/dashboard/calendar`, `/dashboard/queue`, `/dashboard/posts/[id]`)
- **Steps:**
  1. Open **Create New Post** (`/dashboard/posts/new`).
  2. Enter post content, attach media from **Media Library**, upload a file, or validate an external HTTPS URL (`/api/media/validate`).
  3. Select target platforms (*Instagram*, *Telegram*, etc.) and connected accounts, customize per-platform variant captions, and preview live cards.
  4. Choose **Save Draft**, **Publish Now** (`POST /api/posts/[id]/publish`), or **Schedule** (assigns date/time in workspace timezone or auto-picks next preferred slot via **Content Calendar** `/dashboard/calendar`).
- **Audit Logs & Status (`/dashboard/posts/[id]` & `/dashboard/queue`):** Inspect every `PublishingAttempt` (`SUCCESS`, `FAILED`, `SIMULATED`, `UNKNOWN`), external post ID, API latency (`ms`), retry history, and reconcile uncertain outcomes (`/api/posts/[id]/reconcile`).

### 6.8 Analytics & Connected Accounts (`/dashboard/analytics`, `/dashboard/accounts`, `/dashboard/settings`)
- **Analytics Suite (`/dashboard/analytics`):** Displays summary cards (*Impressions*, *Reach*, *Engagement Rate*, *Published/Scheduled/Failed* post counts) and Recharts timelines.
  - **Important Limitation:** Post status counts reflect live Prisma database rows, while engagement curves and platform breakdown use `AnalyticsSnapshot` seeded/demo snapshots (`isDemo: true`) rather than live Meta/LinkedIn Insights APIs.
- **Social Accounts (`/dashboard/accounts`):** Connect, inspect status (`CONNECTED`, `EXPIRED`, `ERROR`, `DEMO`), sync, refresh, or disconnect Instagram, Telegram, Facebook Pages, and LinkedIn accounts.
- **Settings (`/dashboard/settings`):** Configure workspace timezone (default `Asia/Kolkata`), preferred posting days/time slots, daily post cap, approval gates (`requireApproval`), and queue pause toggle (`queuePaused`).

---

## Chapter 7 – AI Image Generation

### 7.1 Remote Hugging Face ZeroGPU Architecture
SocialAI performs **no local Stable Diffusion inference**—all neural network execution happens remotely on Hugging Face ZeroGPU (`Chinmai05/socialai-sd15`, `zero-a10g` hardware) via Gradio 5's asynchronous REST + Server-Sent Events (SSE) API:

```mermaid
sequenceDiagram
    participant UI as Image Studio UI
    participant API as POST /api/ai/image
    participant Adapter as HuggingFaceSpaceImageAdapter
    participant HF as HF Space (chinmai05-socialai-sd15.hf.space)
    participant Supa as Supabase Storage (social-ai-media)
    participant DB as Prisma DB (MediaAsset / UsageRecord)

    UI->>API: prompt, negativePrompt, steps (10-40), seed, mode=LIVE
    API->>Adapter: generate(request)
    Adapter->>HF: GET /gradio_api/info (Header: X-HF-Authorization: Bearer HF_TOKEN)
    HF-->>Adapter: Schema for /generate_image (prompt, negative_prompt, steps, seed)
    Adapter->>HF: POST /gradio_api/call/v2/generate_image (X-HF-Authorization)
    HF-->>Adapter: { event_id }
    Adapter->>HF: GET /gradio_api/call/generate_image/{event_id} (SSE Stream)
    HF-->>Adapter: event: complete -> ImageData { path, url }
    Adapter->>HF: GET /gradio_api/file=... (X-HF-Authorization)
    HF-->>Adapter: Image binary bytes
    Adapter-->>API: AIImageResponse (imageBuffer, mimeType)
    API->>Supa: uploadFile(buffer) -> Public HTTPS URL
    API->>DB: Create MediaAsset (READY) + increment UsageRecord
    API-->>UI: { url, mediaAssetId, storageProvider: "SUPABASE" }
```

### 7.2 Discovered Live Gradio Schema & Parameters (`Chinmai05/socialai-sd15`)
- **Model:** `stable-diffusion-v1-5/stable-diffusion-v1-5` (`torch.float16` via `diffusers` + `@spaces.GPU(duration=60)`).
- **Endpoint:** `/generate_image` (invoked at `/gradio_api/call/v2/generate_image`).
- **Schema Parameters Mapped Dynamically:**
  - `prompt` (`string`, required)
  - `negative_prompt` (`string`, default `""`)
  - `steps` (`Slider`, numeric `10`–`40`, default `25`)
  - `seed` (`Number`, 32-bit integer, default `42`; SocialAI supplies a random integer when left blank)
- **Authentication:** Every HTTP request (`GET /gradio_api/info`, `POST`, SSE `GET`, file download) sends `X-HF-Authorization: Bearer $HF_TOKEN` from server-side `process.env.HF_TOKEN`.

### 7.3 Status States & Alternative Adapters
`GET /api/ai/image` checks live status safely before generation and maps states in `lib/ai/image-ui-status.ts`:
- **`ready`:** Connected / available (`Waiting for GPU...` → `GPU Acquired · Generating...` feedback during run).
- **`missing_config`:** Identifies exact missing server env var(s) (`AI_IMAGE_PROVIDER`, `HF_SPACE_URL`, `HF_TOKEN`).
- **`invalid_auth`:** HTTP `401`/`403` when `HF_TOKEN` is invalid.
- **`quota_exhausted`:** HTTP `429` or ZeroGPU runs-limit error without blindly resubmitting duplicate GPU jobs.
- **`offline`:** Space sleeping, building, restarting, or returning `503`.
- **Other Supported Image Providers:** `colab` (Google Colab tunnel via `COLAB_IMAGE_API_URL` + `COLAB_IMAGE_API_TOKEN`), `openai` (DALL-E 3 via `AI_IMAGE_API_KEY`), and `demo` (curated Unsplash imagery).

---

## Chapter 8 – Social Media Publishing

### 8.1 Platform Publishing & Automatic Media Preparation Flow

```mermaid
flowchart TD
    Start["Live Publish Request (Post + PostVariant)"] --> Route{"Platform?"}
    Route -->|INSTAGRAM| IGPrep["prepareInstagramMediaForPublishing"]
    Route -->|TELEGRAM| TGPrep["prepareTelegramMediaForPublishing"]
    Route -->|FACEBOOK / LINKEDIN| OtherCheck["validateRemoteMediaAccessibility -> Platform Adapter"]

    IGPrep --> DetectIG["Detect actual content bytes via sharp"]
    DetectIG -->|JPEG/PNG <= 8 MB| IGUrl["Use existing public HTTPS URL"]
    DetectIG -->|WebP / Other Raster| IGConv["Convert via sharp -> JPEG (q=90) -> Upload .jpg to social-ai-media"]
    IGUrl --> IGAPI["Meta API: POST /{igId}/media -> Poll FINISHED -> POST /{igId}/media_publish"]
    IGConv --> IGAPI

    TGPrep --> DetectTG["Download source + detect content bytes via sharp"]
    DetectTG -->|JPEG/PNG <= 10 MB on public HTTPS| TGCheck["Verify anonymous HEAD (200 image/jpeg or png)"]
    DetectTG -->|WebP / > 10 MB / Local / Non-JPEG| TGConv["Convert/compress via sharp (< 10 MB JPEG) -> Upload to social-ai-media -> Anonymous HEAD"]
    TGCheck --> TGAPI["Telegram Bot API: POST /bot<token>/sendPhoto (public URL or Blob fallback)"]
    TGConv --> TGAPI
```

### 8.2 Instagram Publishing
1. **Connection Methods (in `/dashboard/accounts` or `.env.local`):**
   - **Instagram Login OAuth (`/api/oauth/instagram`):** Connects Business/Creator accounts via `www.instagram.com/oauth/authorize` requiring `instagram_business_basic` and `instagram_business_content_publish`.
   - **Facebook Login Discovery (`/api/oauth/meta?platform=INSTAGRAM`):** Discovers Instagram Professional accounts linked to managed Facebook Pages (`instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `business_management`).
   - **Server Fallback (`IGA...` Token):** Reads `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_USER_ID`, `INSTAGRAM_AUTH_METHOD="INSTAGRAM_LOGIN"`, and `INSTAGRAM_GRAPH_API_HOST="https://graph.instagram.com"`.
2. **Supported Media & Automatic WebP Conversion:**
   - Meta Graph API accepts **JPEG/PNG images** (`<= 8 MB`) and **MP4/MOV videos** (`<= 100 MB`).
   - When an image is **WebP** (such as Hugging Face ZeroGPU output) or another non-JPEG/PNG raster format, `prepareInstagramMediaForPublishing` in `lib/publishing/instagram-media.ts` downloads it, verifies real image bytes via `sharp`, converts it to JPEG (`quality: 90`), and uploads a `.jpg` delivery copy to Supabase `social-ai-media` **without modifying or duplicating the original `MediaAsset` in the library**.
3. **Publishing Execution & Common Errors:**
   - Calls `/{id}/media`, polls container status until `FINISHED` (max checks guarded against infinite loops), and calls `/{id}/media_publish` (never retried blindly on network timeouts to prevent duplicate posts; marked `UNKNOWN` for manual reconciliation).
   - Common errors: expired/invalid token (`code 190` → creates `ACCOUNT_EXPIRED` notification), missing media (`Instagram requires at least one image or video`), or private/localhost media URLs.

### 8.3 Telegram Channel Publishing
1. **BotFather & Channel Setup:**
   1. Open **@BotFather** in Telegram, run `/newbot`, choose a name/username, and copy the bot token (`NNNNNN:AAAA...`).
   2. Open your Telegram **Channel → Administrators → Add Admin**, search for your bot, and enable **Post Messages**.
   3. Note the channel `@username` (for public channels) or numeric `-100xxxxxxxxxx` ID (for private channels/supergroups).
2. **Connect in SocialAI:**
   - Go to **Dashboard → Social Accounts → Connect Telegram** (`POST /api/oauth/telegram/verify`) which executes `getMe`, `getChat`, and sends/deletes a verification probe before encrypting the token with AES-256-GCM. Alternatively set `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHANNEL_ID` in `.env.local`.
3. **Media Preparation, Size Limits & Publishing:**
   - **Limits:** `4,096` characters for text-only (`sendMessage`); `1,024` characters for photo captions (`sendPhoto`); maximum `10 MB` per photo.
   - **Automatic Conversion:** `prepareTelegramMediaForPublishing` (`lib/publishing/telegram-media.ts`) downloads the image server-side (SSRF-protected), converts WebP, unsupported raster formats, or images `> 10 MB` into aspect-preserving JPEG (`< 10 MB`) via `sharp`, uploads the delivery `.jpg` to `social-ai-media`, verifies anonymous `HEAD` access (`200 OK`, `image/jpeg`), and dispatches `sendPhoto` with the public HTTPS URL (falling back to multipart `FormData` for `data:` URIs or unconfigured Supabase setups).
   - **Common Errors:** Invalid token (`401 Unauthorized`), `chat not found` (bot missing or wrong `@username`), `have no rights` (missing *Post Messages* admin right), or unreachable/private source URL.

### 8.4 Independent Delivery & Audit Logs (Other Platforms Status)
- **Partial Multi-Platform Success:** Both `executePostVariants` (immediate) and `processDueJobs` (scheduled) process each `PostVariant` independently. If Instagram succeeds and Telegram fails, `Post.status` becomes `PARTIALLY_PUBLISHED`, Instagram keeps `PUBLISHED`, and failed destinations can be retried individually (`/api/posts/[id]/retry`) without re-publishing successful ones.
- **Audit Trail:** Every dispatch records a `PublishingAttempt` row (`SUCCESS`, `FAILED`, `SIMULATED`, `UNKNOWN`), sanitized request payload, response details, external post ID, and `latencyMs`.
- **Facebook Pages & LinkedIn:** OAuth and publishing adapters are implemented and verified with mocked APIs; live execution requires registered Meta/LinkedIn apps and approved permissions. **Live Facebook/LinkedIn publishing was not executed against real Meta/LinkedIn production apps in this setup.**

---

## Chapter 9 – Scheduling and Background Processing

```mermaid
flowchart TD
    Create["Schedule Post (POST /api/posts)"] --> Store["Save Post (SCHEDULED) + PostVariants + ScheduledJob (QUEUED)"]
    Worker["scripts/worker.mjs (Polls every 5000 ms)"] --> Cron["GET /api/cron/publisher (Bearer CRON_SECRET)"]
    Cron --> Recover["recoverStaleJobs (Locks > 5 min -> QUEUED or UNKNOWN)"]
    Recover --> Query["Find due jobs (runAt <= now, status IN QUEUED/RETRYING)"]
    Query --> Lock["Atomic Lock: updateMany WHERE status IN QUEUED/RETRYING -> PROCESSING"]
    Lock -->|count = 0| Skip["Skip (Already claimed by another worker)"]
    Lock -->|count = 1| ModeCheck{"mode == post.mode & not paused & approved?"}
    ModeCheck -->|No| FailPerm["Mark FAILED + Notify"]
    ModeCheck -->|Yes| Variants["Process each PostVariant independently (Idempotency Check)"]
    Variants -->|All Succeeded| Complete["ScheduledJob = COMPLETED, Post = PUBLISHED"]
    Variants -->|Transient Error & attempt <= 3| Backoff["ScheduledJob = RETRYING, runAt += 2^attempt * 2 min"]
    Variants -->|Permanent / UNKNOWN Outcome| StopRetry["Do NOT blindly retry -> FAILED / UNKNOWN"]
```

- **Storage (`ScheduledJob`):** Persists `postId`, `runAt` (UTC instant converted from workspace timezone, e.g., `Asia/Kolkata`), `status` (`QUEUED`, `PROCESSING`, `RETRYING`, `COMPLETED`, `FAILED`, `CANCELLED`), `mode` (`DEMO` or `LIVE`), `attemptCount`, `maxRetries` (default `3`), and `lockedAt`.
- **Background Worker (`scripts/worker.mjs`):** Runs independently of browser tabs, reading `.env.local` then `.env`, and polls `/api/cron/publisher` every `PUBLISHER_POLL_INTERVAL_MS` (`5000` ms default) authenticated by `Authorization: Bearer <CRON_SECRET>`.
- **Atomic Locking & Duplicate Prevention:** Before processing, `processDueJobs` executes `prisma.scheduledJob.updateMany({ where: { id, status: { in: ["QUEUED", "RETRYING"] } }, data: { status: "PROCESSING", lockedAt: new Date() } })` and similarly claims each `PostVariant` (`status = "PUBLISHING"`), alongside checking prior `SUCCESS` `PublishingAttempt` records.
- **Retry & Exponential Backoff:** Transient failures (`429`, `5xx`, network exceptions on pre-dispatch steps) reschedule with `backoffMinutes = Math.pow(2, nextAttempt) * 2` (`4 min`, `8 min`, `16 min`) up to `maxRetries = 3`. Expired tokens or uncertain post-dispatch `UNKNOWN` outcomes are never retried automatically to prevent duplicate live posts.

---

## Chapter 10 – Troubleshooting

| Issue | Symptoms | Possible Cause | Recommended Solution |
|---|---|---|---|
| **1. `npm install` fails** | Native build or lock errors around `sharp` or `prisma` | Outdated Node.js (`< 18`) or locked `.next`/Node processes holding binaries | Upgrade to Node.js `v20`/`v22`, stop running dev servers (`Ctrl+C`), clear cache if needed, and re-run `npm install`. |
| **2. Database connection errors** | `Can't reach database server` or SQLite unable to open file | Missing `DATABASE_URL` or `prisma/dev.db` not initialized | Set `DATABASE_URL="file:./dev.db"` in `.env.local` and run `npx prisma db push`. For Postgres Docker, confirm container health. |
| **3. Prisma client errors** | `PrismaClient is unable to run` or missing field errors | Schema changed without regenerating client | Run `npx prisma generate && npx prisma db push`, then restart `npm run dev`. |
| **4. AI text auth failures (`401`/`403`)** | Live Content Studio rejects request with key error | Missing or mismatched `AI_TEXT_API_KEY` / `GROQ_API_KEY` for chosen `AI_TEXT_PROVIDER` | Verify `AI_TEXT_PROVIDER` matches your key (`GROQ_API_KEY` for `groq`; `AI_TEXT_API_KEY` for `gemini`/`openai`/`openrouter`) and restart Next.js. |
| **5. Hugging Face Space unavailable (`503`)** | Image Studio shows `Space Unavailable` or `/gradio_api/info` returns `503` | Space is sleeping, building, or in `RUNTIME_ERROR` on huggingface.co | Visit `https://huggingface.co/spaces/Chinmai05/socialai-sd15`, inspect Logs, verify `gr.Interface(...).launch()` is running (`stage: RUNNING`), then click **Recheck**. |
| **6. Hugging Face quota exhaustion (`429`)** | `Hugging Face ZeroGPU quota has been exhausted` | ZeroGPU runs limit reached for configured `HF_TOKEN` or missing token | Verify a valid `HF_TOKEN` is set in `.env.local` (server-side), wait for ZeroGPU quota reset, or switch temporarily to **Demo Mode**. |
| **7. Supabase upload failure** | `SUPABASE_SERVICE_ROLE_KEY is missing` or `Bucket not found` | Empty `SUPABASE_SECRET_KEY` or missing `social-ai-media` bucket | Set `SUPABASE_SECRET_KEY` + `NEXT_PUBLIC_SUPABASE_URL` in `.env.local`, ensure `supabase/migrations/20261222111737_social_ai_media_storage.sql` is applied, and verify via `/api/supabase/health`. |
| **8. Instagram publishing failure** | `Error 190` / token expired, or Meta rejects `image_url` | Expired `IGA`/OAuth token, private/localhost image URL, or missing `instagram_business_content_publish` scope | Reconnect Instagram in `/dashboard/accounts` (or update `INSTAGRAM_ACCESS_TOKEN`), ensure `STORAGE_PROVIDER="supabase"` returns public HTTPS URLs, and retry. |
| **9. WebP / JPEG / PNG compatibility** | Legacy error saying JPEG/PNG required | Outdated running Next.js server process before WebP conversion update | Restart `npm run dev` / `npm run start` so `sharp` conversion in `instagram-media.ts` and `telegram-media.ts` is active. Corrupt/HTML inputs remain blocked intentionally. |
| **10. Telegram invalid bot token** | `Invalid Telegram bot token. Please check TELEGRAM_BOT_TOKEN` | Typo in `@BotFather` token or placeholder left in `.env.local` | Re-copy the exact token (`NNNNNN:AAAA...`) into Social Accounts -> Connect Telegram or `.env.local` and verify via `/api/oauth/telegram/verify`. |
| **11. Telegram unable to read image / channel permission error** | `chat not found` or `lacks permission to post in channel` or source unreachable | Bot not added as Admin with *Post Messages*, private source IP, or unverified public URL | Add the bot as Channel Administrator with **Post Messages**, ensure `STORAGE_PROVIDER="supabase"` is active with public `social-ai-media` read access, and re-verify. |
| **12. Scheduled posts stay `QUEUED`** | Post remains in `SCHEDULED` past `scheduledAt` | `npm run worker` is not running, `CRON_SECRET` `< 32` chars, or `workspace.queuePaused` is `true` | Set `CRON_SECRET` (32+ chars) in `.env.local`, check **Settings** `queuePaused` is off, and run `npm run worker` in a second terminal. |
| **13. Missing env / `.env` vs `.env.local` mismatch** | UI reports unexpected provider (`openai` instead of `huggingface` or `demo`) | Next.js loads `.env.local` over `.env`, whereas stale values in `.env` confuse CLI tools (`npx prisma`) or server not restarted | Keep `.env.local` authoritative, remove conflicting variables in `.env`, and restart `npm run dev` after any `.env*` edit. |
| **14. Port 3000 already in use** | `EADDRINUSE: address already in use :::3000` | Another Node/Next server is already bound to port `3000` | Stop the existing process (`Get-Process node` / `Stop-Process`) or launch on another port: `npx next dev -p 3001`. |

---

## Chapter 11 – Security and Best Practices

1. **Server-Side Environment Isolation:** Keep all credentials in `.env.local` (ignored by `.gitignore`). Never commit secrets, never paste tokens into `.env.example`, and never expose server keys via `NEXT_PUBLIC_*` prefixes.
2. **Encrypted Credentials at Rest:** `lib/security/encryption.ts` encrypts OAuth access tokens, refresh tokens, and Telegram bot tokens using **AES-256-GCM** with random 16-byte IVs and SHA-256-derived keys (`TOKEN_ENCRYPTION_KEY` / `AUTH_SECRET`). Decryption errors return an empty string instead of throwing raw ciphertext into logs or API responses.
3. **Session & Workspace Authorization:** Every `/api/*` dashboard handler calls `getCurrentUser()` / `getCurrentWorkspaceLite()` (`jose` HS256 JWT HTTP-only cookies) and scopes every database query (`where: { workspaceId: workspace.id }`) to prevent cross-workspace IDOR access.
4. **OAuth CSRF & SSRF Controls:** Meta and LinkedIn OAuth flows validate short-lived cryptographic state tokens (`OAuthPendingSession`). Remote media validators (`lib/publishing/media.ts`, `lib/publishing/telegram-media.ts`) block non-HTTPS URLs, private IPv4/IPv6 ranges (`127.0.0.1`, `10.*`, `192.168.*`, `169.254.*`), `.local`/`.internal` hosts, and private redirects.
5. **Supabase Storage Access Control:** `social-ai-media` enforces public read (`SELECT TO anon, authenticated FOR bucket_id = 'social-ai-media'`) only so Meta and Telegram servers can download media over HTTPS, while `INSERT`, `UPDATE` (`USING` + `WITH CHECK`), and `DELETE` are locked down to authenticated folder owners (`(storage.foldername(name))[1] = (select auth.uid())::text`) with path-traversal guards (`name NOT LIKE '%..%'`). Server-side uploads validate workspace ownership before using `SUPABASE_SECRET_KEY`.
6. **Safe Publishing & Backups:** Keep `demoMode = true` while experimenting. Back up `prisma/dev.db` regularly in SQLite setups (or schedule `pg_dump` backups when running PostgreSQL), and retain `PublishingAttempt` logs for compliance and failure reconciliation.

### 11.1 Security Control Matrix

| Security Layer | Implemented Mechanism | Code / Config Location |
|---|---|---|
| **Session Authentication** | HS256 HTTP-only JWT cookie (`social_ai_session`) + salted `bcryptjs` password hashes | `lib/auth/*`, `jose`, `bcryptjs` |
| **Token Encryption at Rest** | AES-256-GCM authenticated encryption with random 16-byte IV per stored credential | `lib/security/encryption.ts` (`TOKEN_ENCRYPTION_KEY`) |
| **Multi-Tenant Isolation** | Server-side `workspaceId` filtering on all Prisma CRUD, upload, AI, and publish routes | `app/api/*`, `getCurrentWorkspaceLite()` |
| **SSRF & URL Validation** | Blocks loopback, RFC 1918 private IPs, `.local`/`.internal`, HTTP, and unsafe redirects | `lib/publishing/media.ts`, `telegram-media.ts` |
| **Storage RLS Policies** | Public bucket read for social bots; authenticated owner-scoped uploads/updates/deletes | `supabase/migrations/20261222111737_social_ai_media_storage.sql` |
| **Cron & Secret Isolation** | `CRON_SECRET` Bearer guard; zero server secrets prefixed with `NEXT_PUBLIC_` | `app/api/cron/publisher/route.ts`, `.env.local` |

---

## Chapter 12 – Conclusion

SocialAI delivers a cohesive, production-oriented architecture combining Next.js 14, Prisma ORM, workspace-scoped brand intelligence, remote Hugging Face ZeroGPU Stable Diffusion 1.5 generation, public Supabase Storage media delivery, automatic `sharp` image conversion, and reliable scheduled publishing for Instagram and Telegram alongside extensible Meta/LinkedIn OAuth adapters.

### Final Setup Checklist for New Developers & Users

- [ ] Installed dependencies cleanly (`npm install`) on Node.js `v18+` (`v20`/`v22` recommended).
- [ ] Created `.env.local` from `.env.example` with unique 32+ char `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, and `CRON_SECRET`.
- [ ] Initialized SQLite database (`npx prisma generate && npx prisma db push`) and seeded demo data (`npm run db:seed`).
- [ ] Configured Supabase project with public `social-ai-media` bucket + RLS policies and verified `GET /api/supabase/health` returns `connected: true` and `bucketExists: true`.
- [ ] Configured `AI_TEXT_PROVIDER` (or kept `"demo"`) and `AI_IMAGE_PROVIDER="huggingface"` with `HF_SPACE_URL` and `HF_TOKEN` (verified Space is `RUNNING` at `/gradio_api/info`).
- [ ] Connected and verified Instagram and/or Telegram under `/dashboard/accounts` before switching out of **Demo Mode**.
- [ ] Verified automated test suite passes (`npm test`: `27` test files, `258` tests) and production build succeeds (`npm run build`).
- [ ] Started both web server (`npm run dev`) and background worker (`npm run worker`) if testing scheduled posts.
