# Meta OAuth & Automated Publishing Setup Guide

Social.ai implements two separate Meta OAuth 2.0 integrations so Instagram and Facebook tokens and permissions are never conflated:

1. **Instagram API with Instagram Login** (`INSTAGRAM_LOGIN`) — Connects eligible Instagram Professional (Business or Creator) accounts directly through Instagram without requiring a Facebook Page.
2. **Facebook Login** (`FACEBOOK_LOGIN`) — Connects managed Facebook Pages (text, image, and video publishing) and discovers Instagram Professional accounts linked to those Facebook Pages.

---

## 1. Environment Variables

Configure these server-side variables in `.env` or `.env.local` (never commit real secrets):

```env
NEXT_PUBLIC_APP_URL="http://localhost:3000"
AUTH_SECRET="replace-with-a-random-secret"
TOKEN_ENCRYPTION_KEY=""
CRON_SECRET="replace-with-a-32-plus-char-random-secret"

# Instagram Login (Meta App Dashboard > Instagram > API setup with Instagram login)
INSTAGRAM_APP_ID=""
INSTAGRAM_APP_SECRET=""
INSTAGRAM_OAUTH_REDIRECT_URI="http://localhost:3000/api/oauth/instagram/callback"

# Facebook Login (Meta App Dashboard > App Settings > Basic + Facebook Login)
META_APP_ID=""
META_APP_SECRET=""
META_OAUTH_REDIRECT_URI="http://localhost:3000/api/oauth/meta/callback"
```

---

## 2. Meta App Dashboard Configuration

### A. Instagram Login Configuration
1. In [Meta for Developers](https://developers.facebook.com/apps/), open your app and add the **Instagram** product (**API setup with Instagram login**).
2. Copy the **Instagram App ID** (`INSTAGRAM_APP_ID`) and **Instagram App Secret** (`INSTAGRAM_APP_SECRET`) from that screen (these are distinct from the main Facebook App ID/Secret).
3. Under **Instagram > Business Login settings > OAuth redirect URIs**, register:
   - Local development: `http://localhost:3000/api/oauth/instagram/callback`
   - Production: `https://yourdomain.com/api/oauth/instagram/callback`
4. Scopes requested by Social.ai:
   - `instagram_business_basic`
   - `instagram_business_content_publish`
5. OAuth & API hosts used:
   - Authorization dialog: `https://www.instagram.com/oauth/authorize`
   - Code exchange: `POST https://api.instagram.com/oauth/access_token`
   - Long-lived token exchange & refresh: `https://graph.instagram.com/access_token` and `https://graph.instagram.com/refresh_access_token`
   - Profile & Publishing: `https://graph.instagram.com/{version}/me`, `/{ig-user-id}/media`, `/{container-id}?fields=status_code,status`, `/{ig-user-id}/media_publish`

### B. Facebook Login Configuration (Pages & Page-Linked Instagram)
1. In **App Settings > Basic**, copy **App ID** (`META_APP_ID`) and **App Secret** (`META_APP_SECRET`).
2. Add the **Facebook Login** (or **Facebook Login for Business**) product.
3. Under **Facebook Login > Settings > Valid OAuth Redirect URIs**, register:
   - Local development: `http://localhost:3000/api/oauth/meta/callback`
   - Production: `https://yourdomain.com/api/oauth/meta/callback`
4. Scopes requested by Social.ai:
   - **Facebook Pages flow** (`/api/oauth/meta?platform=FACEBOOK`):
     `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_read_user_content`, `business_management`
   - **Instagram via Facebook Login flow** (`/api/oauth/meta?platform=INSTAGRAM`):
     `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `business_management`
5. OAuth & API hosts used:
   - Authorization dialog: `https://www.facebook.com/{version}/dialog/oauth`
   - Token exchange & Graph endpoints: `https://graph.facebook.com/{version}/...`
   - Facebook Page video publishing: `https://graph-video.facebook.com/{version}/{page-id}/videos`

---

## 3. Local Development Setup

1. Install dependencies & push schema:
   ```bash
   npm install
   npx prisma generate
   npx prisma db push
   npm run db:seed
   ```
2. Set `AUTH_SECRET`, `CRON_SECRET` (min 32 chars), and Meta credentials in `.env.local`.
3. Start the web app and background worker in two terminals:
   ```bash
   npm run dev
   npm run worker
   ```
4. Switch the workspace from **Demo** to **Live** mode using the header toggle before connecting and publishing live posts.
5. Note on local media URLs: Meta servers fetch images/videos over public **HTTPS** URLs. Local `http://localhost:3000/uploads/...` URLs are rejected before calling Meta unless `NEXT_PUBLIC_APP_URL` points to an HTTPS tunnel/domain or you attach a public HTTPS image/video URL (or S3 URL).

---

## 4. Production Deployment Requirements

- Serve the app over **HTTPS** (`NODE_ENV=production` sets `Secure` flags on OAuth CSRF cookies and session cookies).
- Update `NEXT_PUBLIC_APP_URL`, `INSTAGRAM_OAUTH_REDIRECT_URI`, and `META_OAUTH_REDIRECT_URI` to your production `https://` origin and register both redirect URIs in the Meta App Dashboard.
- Configure a strong `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, and `CRON_SECRET`.
- Run `npm run worker` (or trigger `POST /api/cron/publisher` with `Authorization: Bearer <CRON_SECRET>` every minute) so scheduled posts dispatch independently of user browsers.
- Complete **Meta App Review** for Advanced Access on `instagram_business_basic`, `instagram_business_content_publish`, `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, and `instagram_content_publish` before allowing non-tester public users to connect their accounts.

