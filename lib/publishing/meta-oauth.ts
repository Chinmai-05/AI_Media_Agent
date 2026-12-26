import crypto from "crypto";

export const META_OAUTH_STATE_MAX_AGE_MS = 600_000; // 10 minutes
const REQUEST_TIMEOUT_MS = 15_000;

export type MetaAuthFlow = "INSTAGRAM_LOGIN" | "FACEBOOK_LOGIN";

export const INSTAGRAM_LOGIN_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
] as const;

export const FACEBOOK_PAGE_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "pages_read_user_content",
  "business_management",
] as const;

export const FACEBOOK_IG_SCOPES = [
  "instagram_basic",
  "instagram_content_publish",
  "pages_show_list",
  "pages_read_engagement",
  "business_management",
] as const;

export const REQUIRED_FACEBOOK_PAGE_PERMISSIONS = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
] as const;

export const REQUIRED_FACEBOOK_IG_PERMISSIONS = [
  "instagram_basic",
  "instagram_content_publish",
  "pages_show_list",
  "pages_read_engagement",
] as const;

export const REQUIRED_INSTAGRAM_LOGIN_PERMISSIONS = [
  "instagram_business_basic",
  "instagram_business_content_publish",
] as const;

export interface ParsedOAuthState {
  token: string;
  flow: MetaAuthFlow;
  platform: string;
  workspaceId: string;
  userId?: string;
  reconnectAccountId?: string;
  ts: number;
}

export function getMetaGraphVersion(defaultVersion = "v21.0"): string {
  return process.env.META_GRAPH_API_VERSION?.trim() || defaultVersion;
}

export function getInstagramGraphVersion(): string {
  return process.env.META_GRAPH_API_VERSION?.trim() || "v26.0";
}

export function getAppBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(/\/$/, "");
}

export function getInstagramLoginConfig() {
  const appId = process.env.INSTAGRAM_APP_ID?.trim() || "";
  const appSecret = process.env.INSTAGRAM_APP_SECRET?.trim() || "";
  const redirectUri =
    process.env.INSTAGRAM_OAUTH_REDIRECT_URI?.trim() ||
    `${getAppBaseUrl()}/api/oauth/instagram/callback`;
  return { appId, appSecret, redirectUri };
}

export function getFacebookLoginConfig() {
  const appId = process.env.META_APP_ID?.trim() || "";
  const appSecret = process.env.META_APP_SECRET?.trim() || "";
  const redirectUri =
    process.env.META_OAUTH_REDIRECT_URI?.trim() ||
    `${getAppBaseUrl()}/api/oauth/meta/callback`;
  return { appId, appSecret, redirectUri };
}

export function createOAuthState(params: {
  flow: MetaAuthFlow;
  platform: string;
  workspaceId: string;
  userId?: string;
  reconnectAccountId?: string;
}): { stateToken: string; statePayload: string } {
  const stateToken = crypto.randomBytes(32).toString("hex");
  const payload: ParsedOAuthState = {
    token: stateToken,
    flow: params.flow,
    platform: params.platform,
    workspaceId: params.workspaceId,
    userId: params.userId,
    reconnectAccountId: params.reconnectAccountId,
    ts: Date.now(),
  };
  return { stateToken, statePayload: JSON.stringify(payload) };
}

export function verifyOAuthState(params: {
  rawCookie: string | undefined;
  suppliedState: string | null;
  expectedWorkspaceId: string;
  expectedFlow: MetaAuthFlow;
}):
  | { ok: true; state: ParsedOAuthState }
  | { ok: false; error: string; code: string } {
  const { rawCookie, suppliedState, expectedWorkspaceId, expectedFlow } = params;

  if (!rawCookie) {
    return {
      ok: false,
      code: "STATE_MISSING",
      error: "OAuth state cookie missing or expired. Please try connecting again.",
    };
  }
  if (!suppliedState) {
    return {
      ok: false,
      code: "STATE_MISSING",
      error: "Missing OAuth state parameter in callback.",
    };
  }

  let parsed: ParsedOAuthState;
  try {
    parsed = JSON.parse(rawCookie);
  } catch {
    return {
      ok: false,
      code: "STATE_INVALID",
      error: "Invalid OAuth state cookie. Please try connecting again.",
    };
  }

  if (!parsed?.token || typeof parsed.token !== "string") {
    return {
      ok: false,
      code: "STATE_INVALID",
      error: "Malformed OAuth state payload. Please try connecting again.",
    };
  }

  const expectedBuf = Buffer.from(parsed.token, "utf8");
  const suppliedBuf = Buffer.from(suppliedState, "utf8");
  if (
    expectedBuf.length !== suppliedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, suppliedBuf)
  ) {
    return {
      ok: false,
      code: "STATE_MISMATCH",
      error: "OAuth state mismatch. This request may have been tampered with.",
    };
  }

  if (typeof parsed.ts !== "number" || Date.now() - parsed.ts > META_OAUTH_STATE_MAX_AGE_MS) {
    return {
      ok: false,
      code: "STATE_EXPIRED",
      error: "OAuth state has expired. Please try connecting again.",
    };
  }

  if (parsed.flow !== expectedFlow) {
    return {
      ok: false,
      code: "STATE_FLOW_MISMATCH",
      error: "OAuth flow mismatch. Please restart the connection from Social Accounts.",
    };
  }

  if (parsed.workspaceId !== expectedWorkspaceId) {
    return {
      ok: false,
      code: "WORKSPACE_MISMATCH",
      error: "Workspace session mismatch. Please log in to the correct workspace and try again.",
    };
  }

  return { ok: true, state: parsed };
}

// ---------------------------------------------------------------------------
// Instagram API with Instagram Login (graph.instagram.com / api.instagram.com)
// ---------------------------------------------------------------------------

export function buildInstagramLoginAuthUrl(opts: {
  appId: string;
  redirectUri: string;
  state: string;
  scopes?: readonly string[];
  forceAuthentication?: boolean;
}): string {
  const scopes = opts.scopes || INSTAGRAM_LOGIN_SCOPES;
  const authUrl = new URL("https://www.instagram.com/oauth/authorize");
  authUrl.searchParams.set("enable_fb_login", "0");
  authUrl.searchParams.set("client_id", opts.appId);
  authUrl.searchParams.set("redirect_uri", opts.redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", scopes.join(","));
  authUrl.searchParams.set("state", opts.state);
  if (opts.forceAuthentication) {
    authUrl.searchParams.set("force_authentication", "1");
  }
  return authUrl.toString();
}

export interface InstagramTokenExchangeResult {
  accessToken: string;
  userId: string;
  permissions: string[];
}

export async function exchangeInstagramLoginCode(opts: {
  code: string;
  appId: string;
  appSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}): Promise<InstagramTokenExchangeResult> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const cleanCode = opts.code.replace(/#_$/, "");
  const body = new URLSearchParams({
    client_id: opts.appId,
    client_secret: opts.appSecret,
    grant_type: "authorization_code",
    redirect_uri: opts.redirectUri,
    code: cleanCode,
  });

  try {
    const res = await fi("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    const payload = Array.isArray(data?.data) ? data.data[0] : data;

    if (!res.ok || !payload?.access_token) {
      const msg =
        data?.error_message ||
        data?.error?.message ||
        `Instagram authorization-code exchange failed (HTTP ${res.status}).`;
      throw new Error(msg);
    }

    const rawPerms = payload.permissions;
    const permissions = Array.isArray(rawPerms)
      ? rawPerms.map((p: unknown) => String(p).trim()).filter(Boolean)
      : typeof rawPerms === "string"
      ? rawPerms.split(",").map((p) => p.trim()).filter(Boolean)
      : [];

    return {
      accessToken: String(payload.access_token),
      userId: payload.user_id ? String(payload.user_id) : "",
      permissions,
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Instagram token exchange request timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function exchangeInstagramLongLivedToken(opts: {
  shortLivedToken: string;
  appSecret: string;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; expiresIn: number }> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const params = new URLSearchParams({
    grant_type: "ig_exchange_token",
    client_secret: opts.appSecret,
    access_token: opts.shortLivedToken,
  });

  try {
    const res = await fi(`https://graph.instagram.com/access_token?${params}`, {
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.access_token) {
      throw new Error(
        data?.error?.message ||
          `Failed to exchange Instagram short-lived token for a long-lived token (HTTP ${res.status}).`,
      );
    }
    return {
      accessToken: String(data.access_token),
      expiresIn: Number(data.expires_in) || 5_184_000, // 60 days
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Instagram long-lived token exchange timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function refreshInstagramLongLivedToken(opts: {
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; expiresIn: number }> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const params = new URLSearchParams({
    grant_type: "ig_refresh_token",
    access_token: opts.accessToken,
  });

  try {
    const res = await fi(`https://graph.instagram.com/refresh_access_token?${params}`, {
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.access_token) {
      const error = new Error(
        data?.error?.message || `Failed to refresh Instagram access token (HTTP ${res.status}).`,
      ) as Error & { status?: number; isTokenExpired?: boolean };
      error.status = res.status;
      if (res.status === 401 || data?.error?.code === 190) {
        error.isTokenExpired = true;
      }
      throw error;
    }
    return {
      accessToken: String(data.access_token),
      expiresIn: Number(data.expires_in) || 5_184_000,
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Instagram token refresh request timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export interface InstagramLoginProfile {
  instagramUserId: string;
  username: string;
  name?: string;
  accountType?: string;
  profilePictureUrl?: string;
  followersCount: number;
}

export async function fetchInstagramLoginProfile(opts: {
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<InstagramLoginProfile> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const version = getInstagramGraphVersion();

  try {
    const res = await fi(
      `https://graph.instagram.com/${version}/me?fields=user_id,id,username,name,account_type,profile_picture_url,followers_count`,
      {
        headers: { Authorization: `Bearer ${opts.accessToken}` },
        signal: controller.signal,
      },
    );
    const data = await res.json().catch(() => ({}));
    const profile = Array.isArray(data?.data) ? data.data[0] : data;

    if (!res.ok || data?.error || !profile) {
      const error = new Error(
        data?.error?.message || `Failed to retrieve Instagram profile (HTTP ${res.status}).`,
      ) as Error & { status?: number; isTokenExpired?: boolean };
      error.status = res.status;
      if (res.status === 401 || data?.error?.code === 190) {
        error.isTokenExpired = true;
      }
      throw error;
    }

    const instagramUserId = String(profile.user_id || profile.id || "");
    if (!/^\d+$/.test(instagramUserId)) {
      throw new Error("Instagram API did not return a valid numeric Instagram professional account ID.");
    }

    return {
      instagramUserId,
      username: String(profile.username || instagramUserId),
      name: profile.name ? String(profile.name) : undefined,
      accountType: profile.account_type ? String(profile.account_type).toUpperCase() : undefined,
      profilePictureUrl: profile.profile_picture_url ? String(profile.profile_picture_url) : undefined,
      followersCount: Number(profile.followers_count) || 0,
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Instagram profile lookup timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

// ---------------------------------------------------------------------------
// Facebook Login (www.facebook.com / graph.facebook.com)
// ---------------------------------------------------------------------------

export function buildFacebookLoginAuthUrl(opts: {
  appId: string;
  redirectUri: string;
  state: string;
  scopes: readonly string[];
  rerequest?: boolean;
}): string {
  const version = getMetaGraphVersion();
  const authUrl = new URL(`https://www.facebook.com/${version}/dialog/oauth`);
  authUrl.searchParams.set("client_id", opts.appId);
  authUrl.searchParams.set("redirect_uri", opts.redirectUri);
  authUrl.searchParams.set("scope", opts.scopes.join(","));
  authUrl.searchParams.set("state", opts.state);
  authUrl.searchParams.set("response_type", "code");
  if (opts.rerequest) {
    authUrl.searchParams.set("auth_type", "rerequest");
  }
  return authUrl.toString();
}

export async function exchangeFacebookCode(opts: {
  code: string;
  appId: string;
  appSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; expiresIn?: number }> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const version = getMetaGraphVersion();

  const body = new URLSearchParams({
    client_id: opts.appId,
    client_secret: opts.appSecret,
    redirect_uri: opts.redirectUri,
    code: opts.code,
  });

  try {
    const res = await fi(`https://graph.facebook.com/${version}/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.access_token) {
      throw new Error(
        data?.error?.message || `Meta Facebook token exchange failed (HTTP ${res.status}).`,
      );
    }
    return {
      accessToken: String(data.access_token),
      expiresIn: typeof data.expires_in === "number" ? data.expires_in : undefined,
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Meta Facebook token exchange timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchFacebookGrantedPermissions(opts: {
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{ granted: string[]; declined: string[] }> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const version = getMetaGraphVersion();

  try {
    const res = await fi(`https://graph.facebook.com/${version}/me/permissions`, {
      headers: { Authorization: `Bearer ${opts.accessToken}` },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({ data: [] }));
    if (!res.ok || data?.error) {
      const error = new Error(
        data?.error?.message || `Failed to verify granted Facebook permissions (HTTP ${res.status}).`,
      ) as Error & { status?: number; isTokenExpired?: boolean };
      error.status = res.status;
      if (res.status === 401 || data?.error?.code === 190) {
        error.isTokenExpired = true;
      }
      throw error;
    }

    const granted: string[] = [];
    const declined: string[] = [];
    for (const item of Array.isArray(data?.data) ? data.data : []) {
      if (!item?.permission) continue;
      if (item.status === "granted") granted.push(String(item.permission));
      else declined.push(String(item.permission));
    }
    return { granted, declined };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Request to verify Facebook permissions timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchInstagramAccountViaFacebook(opts: {
  igAccountId: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  id: string;
  username: string;
  name?: string;
  followersCount: number;
  profilePictureUrl?: string;
}> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const version = getMetaGraphVersion();

  try {
    const res = await fi(
      `https://graph.facebook.com/${version}/${opts.igAccountId}?fields=id,username,name,followers_count,profile_picture_url`,
      {
        headers: { Authorization: `Bearer ${opts.accessToken}` },
        signal: controller.signal,
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error || !data?.id) {
      const error = new Error(
        data?.error?.message || `Failed to load Instagram profile ${opts.igAccountId} (HTTP ${res.status}).`,
      ) as Error & { status?: number; isTokenExpired?: boolean };
      error.status = res.status;
      if (res.status === 401 || data?.error?.code === 190) {
        error.isTokenExpired = true;
      }
      throw error;
    }

    return {
      id: String(data.id),
      username: String(data.username || data.id),
      name: data.name ? String(data.name) : undefined,
      followersCount: Number(data.followers_count) || 0,
      profilePictureUrl: data.profile_picture_url ? String(data.profile_picture_url) : undefined,
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Instagram profile lookup via Facebook Graph API timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchFacebookPageMetadata(opts: {
  pageId: string;
  pageAccessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  id: string;
  name: string;
  category?: string;
  pictureUrl?: string;
  followersCount: number;
}> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const version = getMetaGraphVersion();

  try {
    const res = await fi(
      `https://graph.facebook.com/${version}/${opts.pageId}?fields=id,name,category,picture,fan_count,followers_count`,
      {
        headers: { Authorization: `Bearer ${opts.pageAccessToken}` },
        signal: controller.signal,
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error || !data?.id) {
      const error = new Error(
        data?.error?.message || `Failed to retrieve Facebook Page metadata (HTTP ${res.status}).`,
      ) as Error & { status?: number; isTokenExpired?: boolean };
      error.status = res.status;
      if (res.status === 401 || data?.error?.code === 190) {
        error.isTokenExpired = true;
      }
      throw error;
    }

    return {
      id: String(data.id),
      name: String(data.name || opts.pageId),
      category: data.category ? String(data.category) : undefined,
      pictureUrl: data.picture?.data?.url ? String(data.picture.data.url) : undefined,
      followersCount: Number(data.followers_count ?? data.fan_count) || 0,
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Facebook Page metadata lookup timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

