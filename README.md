# Social.ai 🚀
### AI-Powered Social Media Management, Content Generation, and Automation Platform

> **College Major Project | Production-Ready Full-Stack Web Application**  
> Built with Next.js 14 (App Router), React, TypeScript, Tailwind CSS, Prisma ORM, and Recharts.

---

## 🌟 Executive Summary & Vision

**Social.ai** is an autonomous, AI-driven social media management workspace designed for small businesses, cafes, restaurants, apparel brands, marketing agencies, freelancers, and content creators. 

Inspired by platforms like GravityWrite, Buffer, and Hootsuite, **Social.ai** delivers a single cohesive pipeline where users can:
1. Define their business profile and brand voice guidelines once.
2. Generate multi-platform social media copy, hooks, and hashtags with AI.
3. Design and format on-brand visuals across Square, Portrait, Landscape, and Story aspect ratios.
4. Preview posts with authentic platform cards (Instagram, Facebook, LinkedIn, X, Pinterest).
5. Drag-and-drop posts on an interactive content calendar.
6. Dispatch content through a persistent background worker with idempotency and exponential backoff retry.
7. Audit execution latency, publishing attempts, and track audience reach & engagement analytics.

---

## 🎯 Flagship Evaluation Persona: Brew Haven Cafe (Bengaluru)

To provide an impressive college major project viva and demonstration experience without requiring external API approvals, Social.ai includes a pre-seeded, realistic business persona:

* **Business Name**: Brew Haven Cafe
* **Industry**: Specialty Cafe & Hospitality
* **Location**: Indiranagar, Bengaluru, Karnataka
* **Target Audience**: College students, software engineers, and remote workers (18–35)
* **Brand Tone**: Friendly, modern, energetic, and craft-conscious
* **Seed Content**: Pre-loaded with scheduled posts, published posts, draft concepts, high-resolution media assets, content templates, and 14-day analytics snapshots.

---

## 🛠️ Technology Stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 14.2 (App Router), React 18, TypeScript, Tailwind CSS, Lucide Icons |
| **Data Visualization** | Recharts (Area, Bar, and Donut charts) |
| **Database & ORM** | Prisma ORM with SQLite (zero-config local dev) + PostgreSQL (`schema.postgresql.prisma`) |
| **Authentication** | Secure JWT Session cookies (`jose`), salted bcrypt password hashing, role-based authorization |
| **AI Orchestration** | Provider abstraction: Google Gemini API, OpenAI GPT-4o / DALL-E 3, and Realistic Demo Simulation Engine |
| **Publishing Adapters** | Instagram, Facebook, LinkedIn, X (Twitter), Pinterest with strict validation guards |
| **Background Processing** | Persistent Scheduled Job Worker with polling daemon, atomic locking, and exponential backoff |
| **Containerization** | Docker and Docker Compose (App + PostgreSQL + Redis + Worker) |
| **Testing** | Vitest unit and integration test suite |

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    User["👤 User Browser"] --> NextApp["Next.js 14 App Router"]
    
    subgraph Frontend["Frontend Presentation Layer"]
        Marketing["Public Marketing Site\n(/, /features, /pricing, /about)"]
        AuthUI["Auth & Onboarding\n(/login, /signup, /onboarding)"]
        DashboardUI["Dashboard Suite\n(Calendar, Composer, AI Studio, Media, Analytics)"]
    end
    
    subgraph Backend["Modular Backend Services"]
        AuthSvc["Session & Auth Service\n(lib/auth/session.ts)"]
        AISvc["AI Provider Abstraction\n(lib/ai/index.ts)"]
        PubSvc["Platform Adapters\n(lib/publishing/index.ts)"]
        QueueSvc["Queue & Scheduling Engine\n(lib/scheduling/queue.ts)"]
        StorageSvc["Media Storage Provider\n(lib/storage/index.ts)"]
    end

    subgraph DataLayer["Persistence & Background Workers"]
        DB[(Prisma Database\nPostgreSQL / SQLite)]
        Worker["Persistent Background Worker\n(scripts/worker.mjs)"]
    end

    NextApp --> Frontend
    Frontend --> Backend
    Backend --> DataLayer
    Worker --> DB
    Worker --> PubSvc
```

---

## 🚀 Quickstart & Demonstration Guide

### 1. Prerequisites
* Node.js v18+ (tested on Node v20 / v22)
* npm v9+

### 2. Installation & Setup
Clone or navigate to the project directory:
```bash
cd social.ai

# Install dependencies
npm install

# Initialize database schema and generate Prisma client
npx prisma generate
npx prisma db push

# Seed realistic demonstration data (Brew Haven Cafe)
npm run db:seed
```

### 3. Start the Web Application
```bash
npm run dev
```
Open **[http://localhost:3000](http://localhost:3000)** in your browser.

---

## 🔑 Demo Login Credentials

For quick evaluation during college project presentations:
* **Email**: `demo@social.ai`
* **Password**: `Password123!`
* Or simply click the **"1-Click Demo Evaluation Login"** button on the `/login` page to log in instantly.

---

## 🧪 Running the Automated Test Suite

Run the full unit and integration test suite:
```bash
npm test
```
The test suite validates:
* **Platform Character & Format Validation**: Character limits (X 280, Instagram 2200), media requirement enforcement.
* **Structured AI Content Generation**: Hooks, headlines, hashtags, and multi-platform variant formatting.
* **Security & Authentication**: Password hashing with bcrypt, JWT session verification, AES-256-GCM token encryption.
* **Publishing Adapter & Simulation Mode**: Delivery simulation, latency recording, and audit trails.

---

## 🔄 Live Integrations vs. Transparent Demo Mode

Social.ai enforces honesty in social publishing: **it never pretends an external post succeeded when it was only saved locally.**

| Integration | With Credentials in `.env` | Without Credentials (Default) |
|---|---|---|
| **AI Content** | Calls Google Gemini or OpenAI API | Generates high-quality structured copy with realistic platform variants, hooks, and hashtags (Labeled `demo-simulator`) |
| **AI Images** | Calls DALL-E 3 API | Selects thematic high-res commercial imagery with branded overlay controls |
| **Social Publishing** | Dispatches via Meta Graph API, X API v2, LinkedIn API | Executes realistic simulated delivery with latency simulation and external IDs (Labeled `SIMULATED`) |
| **Media Storage** | Uploads to AWS S3 bucket | Saves locally in `public/uploads/` |

### Activating Live External APIs
To enable real APIs, edit your `.env` file:
```env
# Live AI Text (Google Gemini)
AI_TEXT_PROVIDER="gemini"
AI_TEXT_API_KEY="your-google-ai-studio-api-key"

# Live AI Images (OpenAI)
AI_IMAGE_PROVIDER="openai"
AI_IMAGE_API_KEY="your-openai-api-key"

# Live Social APIs
META_APP_ID="your-meta-app-id"
META_APP_SECRET="your-meta-app-secret"
X_CLIENT_ID="your-x-client-id"
X_CLIENT_SECRET="your-x-client-secret"
```

---

## 🧑‍🏫 College Project Presentation Flow (5-Minute Viva Demo)

1. **Landing Page (`/`)**: Show the responsive marketing website, product mockup, workflow explanation, use cases, and pricing tiers.
2. **1-Click Demo Login (`/login`)**: Demonstrate instant authentication into the **Brew Haven Cafe** workspace.
3. **Dashboard Overview (`/dashboard`)**: Show KPI cards, publishing success rate, Recharts engagement trend chart, and upcoming queue.
4. **AI Studio (`/dashboard/ai-studio`)**: Enter a campaign topic (e.g., *"Weekend Nitro Cold Brew Promo"*). Show instant generation of tailored hooks, structured copy, hashtags, and separate platform versions for Instagram, X, and LinkedIn. Test the quick AI rewrite tools (*Shorten*, *Expand*, *Improve Hook*).
5. **Post Composer (`/dashboard/posts/new`)**: Show the 3-panel composer. Highlight live character count validation (warning when X approaches 280 chars) and live Instagram preview card.
6. **Content Calendar (`/dashboard/calendar`)**: View scheduled posts on the monthly calendar. Click a post to inspect details and reschedule to a different time slot.
7. **Publishing Queue & Worker (`/dashboard/queue`)**: Show configured posting slots (09:30, 13:00, 17:30, 20:00). Click **"Run Background Worker Now"** to demonstrate autonomous queue execution.
8. **Brand Kit (`/dashboard/brand-kit`)**: Show brand colors, tone of voice, prohibited words, and run the **Live Brand Voice Simulator**.
9. **Analytics Suite (`/dashboard/analytics`)**: Inspect aggregated impressions, reach, platform share donut chart, and top performing posts.

---

## 🐳 Docker Deployment

To run Social.ai with PostgreSQL and Redis via Docker Compose:
```bash
docker-compose up --build
```
This deploys:
* **Web App**: Next.js 14 frontend and API routes on port `3000`.
* **Worker**: Background publishing worker polling scheduled jobs.
* **PostgreSQL**: Production relational database on port `5432`.
* **Redis**: Queue cache on port `6379`.

---

## 📄 License
Academic & Educational Major Project License. Built with passion for autonomous AI engineering.
