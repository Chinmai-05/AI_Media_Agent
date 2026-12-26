# Social.ai — LinkedIn OAuth 2.0 & Automated Publishing Guide

This guide covers the architecture, setup, security, and verification for the official LinkedIn integration in Social.ai.

---

## 1. Architecture Overview

Social.ai supports publishing directly to **LinkedIn Personal Profiles** and authorized **LinkedIn Company / Organization Pages**:

```
User in Social.ai
  ├── Connect LinkedIn
  │     │
  │     ├── 1. GET /api/oauth/linkedin
  │     │       └── Generates timing-safe CSRF state token & sets HTTP-only secure cookie
  │     │       └── Redirects to https://www.linkedin.com/oauth/v2/authorization
  │     │
  │     ├── 2. GET /api/oauth/linkedin/callback
  │     │       └── Exchanges auth code for access token via https://www.linkedin.com/oauth/v2/accessToken
  │     │       └── Fetches member profile via https://api.linkedin.com/v2/userinfo (urn:li:person:{sub})
  │     │       └── Discovers managed Company Pages via https://api.linkedin.com/rest/organizationalEntityAcls
  │     │       ├── If managed pages exist:
  │     │       │     └── Stores encrypted pending session (OAuthPendingSession)
  │     │       │     └── Redirects to /dashboard/accounts?oauth_step=select_destination&platform=LINKEDIN
  │     │       └── If personal profile only:
  │     │             └── Persists SocialAccount & encrypted credential directly
  │     │
  │     └── 3. POST /api/oauth/linkedin/destinations
  │             └── User selects Personal Profile or Organization Page
  │             └── Persists destination with AES-256-GCM encrypted token at rest
  │
  └── Publishing Pipeline
        ├── Text Post: POST https://api.linkedin.com/rest/posts (author: urn:li:person or urn:li:organization)
        ├── Image Post:
        │     ├── Initialize: POST https://api.linkedin.com/rest/images?action=initializeUpload
        │     ├── Binary Upload: PUT {uploadUrl}
        │     └── Publish: POST https://api.linkedin.com/rest/posts (content.media.id = urn:li:image)
        ├── Video Post:
        │     ├── Initialize: POST https://api.linkedin.com/rest/videos?action=initializeUpload
        │     ├── Binary Upload: PUT {uploadUrl}
        │     ├── Finalize: POST https://api.linkedin.com/rest/videos?action=finalizeUpload
        │     ├── Status Polling: GET https://api.linkedin.com/rest/videos/{videoUrn} -> AVAILABLE
        │     └── Publish: POST https://api.linkedin.com/rest/posts (content.media.id = urn:li:video)
        └── Reconcile: GET https://api.linkedin.com/rest/posts?author={authorUrn}&q=author
```

---

## 2. LinkedIn Developer App Configuration

1. Log in to the [LinkedIn Developer Portal](https://www.linkedin.com/developers/apps).
2. Click **Create App**:
   - **App Name**: `Social.ai` (or your company brand).
   - **LinkedIn Page**: Associate your official LinkedIn Company Page.
   - **Privacy Policy URL**: `https://yourdomain.com/privacy` (or `http://localhost:3000/privacy`).
3. Add the following **Products** under the **Products** tab:
   - **Sign In with LinkedIn using OpenID Connect**:
     - Grants scopes: `openid`, `profile`, `email`.
     - Powers member identity and personal profile resolution (`urn:li:person:{sub}`).
   - **Share on LinkedIn**:
     - Grants scope: `w_member_social`.
     - Enables publishing text, image, and video updates to the authenticated member's personal feed.
   - **Community Management API** (or Member Organization Sharing):
     - Grants scopes: `w_organization_social`, `r_organization_social`, `r_organization_admin`.
     - Enables discovering company pages where the user is an Administrator or Sponsored Content Poster and publishing to company feeds.
4. Configure Authorized Redirect URLs under the **Auth** tab:
   - **Development**: `http://localhost:3000/api/oauth/linkedin/callback`
   - **Production**: `https://yourdomain.com/api/oauth/linkedin/callback`
5. Copy your **Client ID** and **Client Secret** into your `.env` file:
   ```env
   LINKEDIN_CLIENT_ID="your_client_id_here"
   LINKEDIN_CLIENT_SECRET="your_client_secret_here"
   LINKEDIN_REDIRECT_URI="http://localhost:3000/api/oauth/linkedin/callback"
   ```

---

## 3. Supported Scopes

| Scope | Purpose |
| :--- | :--- |
| `openid` | OpenID Connect authentication standard |
| `profile` | Retrieves member name, given name, family name, and profile picture |
| `email` | Retrieves member email address |
| `w_member_social` | Publishes text, images, and videos as the personal member (`urn:li:person`) |
| `w_organization_social` | Publishes text, images, and videos on behalf of managed organizations (`urn:li:organization`) |
| `r_organization_social` | Reads posts and engagement for managed organization pages |
| `r_organization_admin` | Discovers organization roles and verifies administration privileges |

---

## 4. Destination Selection: Personal Profile vs. Company Pages

When a user authorizes Social.ai on LinkedIn:
- If the user manages one or more LinkedIn Company Pages, Social.ai opens the **LinkedIn Destination Selection Modal**:
  - **Personal Profile**: Connects as `@user_name` with `accountType: "PROFILE"` and author `urn:li:person:{sub}`.
  - **Company Pages**: Lists all authorized organizations with their localized names, vanity handles, and roles (`ADMINISTRATOR`, `DIRECT_SPONSORED_CONTENT_POSTER`). The user selects a page, which connects with `accountType: "ORGANIZATION"` and author `urn:li:organization:{id}`.
- If the user does not manage any company pages, their personal profile is connected immediately without redundant dialogs.

---

## 5. Security Invariants

1. **AES-256-GCM Encryption at Rest**:
   - Access tokens are encrypted using AES-256-GCM before database insertion (`SocialAccountCredential.accessToken`).
   - Plaintext tokens are decrypted strictly in server-side memory immediately before executing platform API calls.
   - Plaintext access tokens and client secrets are **never** returned in API responses or serialized to the browser.
2. **CSRF Protection**:
   - State tokens are generated using `crypto.randomBytes(32).toString("hex")`.
   - Verified on callback using `crypto.timingSafeEqual`.
   - Bound to the current user's workspace ID and expires in 10 minutes.
3. **Workspace Isolation**:
   - Scheduled jobs and publishing requests verify that the post and the target social account belong to the authenticated workspace.
4. **Strict Demo / Live Boundary**:
   - Demo mode never calls live LinkedIn or Meta APIs.
   - Live posts reject demo social accounts.

---

## 6. Verification and Testing

### Automated Vitest Tests:
```powershell
npm test
```
- Includes 17 dedicated unit tests in `tests/unit/linkedin-oauth-and-publishing.test.ts`.
- Tests URL generation, CSRF validation, token exchange, personal text/image/video publishing, organization publishing, partial success orchestration, duplicate prevention, and demo isolation.

### Type Check & Build:
```powershell
npx tsc --noEmit
npm run lint
npm run build
```
- Compiles all 60 static and dynamic routes.
- Confirms zero TypeScript errors and zero lint errors.

