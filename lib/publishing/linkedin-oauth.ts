import crypto from "crypto";

export const LINKEDIN_OAUTH_STATE_MAX_AGE_MS = 600_000; // 10 minutes
const REQUEST_TIMEOUT_MS = 15_000;

export const LINKEDIN_SCOPES = [
  "openid",
  "profile",
  "email",
  "w_member_social",
  "w_organization_social",
  "r_organization_social",
  "r_organization_admin",
] as const;

export interface ParsedLinkedInOAuthState {
  token: string;
  flow: "LINKEDIN_OAUTH";
  platform: "LINKEDIN";
  workspaceId: string;
  userId?: string;
  reconnectAccountId?: string;
  ts: number;
}

export function getAppBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(/\/$/, "");
}

export function getLinkedInConfig() {
  const clientId = process.env.LINKEDIN_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET?.trim() || "";
  const redirectUri =
    process.env.LINKEDIN_REDIRECT_URI?.trim() ||
    `${getAppBaseUrl()}/api/oauth/linkedin/callback`;
  return { clientId, clientSecret, redirectUri };
}

export function createLinkedInOAuthState(params: {
  workspaceId: string;
  userId?: string;
  reconnectAccountId?: string;
}): { stateToken: string; statePayload: string } {
  const stateToken = crypto.randomBytes(32).toString("hex");
  const payload: ParsedLinkedInOAuthState = {
    token: stateToken,
    flow: "LINKEDIN_OAUTH",
    platform: "LINKEDIN",
    workspaceId: params.workspaceId,
    userId: params.userId,
    reconnectAccountId: params.reconnectAccountId,
    ts: Date.now(),
  };
  return { stateToken, statePayload: JSON.stringify(payload) };
}

export function verifyLinkedInOAuthState(params: {
  rawCookie: string | undefined;
  suppliedState: string | null;
  expectedWorkspaceId: string;
}):
  | { ok: true; state: ParsedLinkedInOAuthState }
  | { ok: false; error: string; code: string } {
  const { rawCookie, suppliedState, expectedWorkspaceId } = params;

  if (!rawCookie) {
    return {
      ok: false,
      code: "STATE_MISSING",
      error: "LinkedIn OAuth state cookie missing or expired. Please try connecting again.",
    };
  }
  if (!suppliedState) {
    return {
      ok: false,
      code: "STATE_MISSING",
      error: "Missing OAuth state parameter in LinkedIn callback.",
    };
  }

  let parsed: ParsedLinkedInOAuthState;
  try {
    parsed = JSON.parse(rawCookie);
  } catch {
    return {
      ok: false,
      code: "STATE_INVALID",
      error: "Invalid LinkedIn OAuth state cookie. Please try connecting again.",
    };
  }

  if (!parsed?.token || typeof parsed.token !== "string") {
    return {
      ok: false,
      code: "STATE_INVALID",
      error: "Malformed LinkedIn OAuth state payload. Please try connecting again.",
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
      error: "LinkedIn OAuth state mismatch. This request may have been tampered with.",
    };
  }

  if (typeof parsed.ts !== "number" || Date.now() - parsed.ts > LINKEDIN_OAUTH_STATE_MAX_AGE_MS) {
    return {
      ok: false,
      code: "STATE_EXPIRED",
      error: "LinkedIn OAuth state has expired. Please try connecting again.",
    };
  }

  if (parsed.flow !== "LINKEDIN_OAUTH" || parsed.platform !== "LINKEDIN") {
    return {
      ok: false,
      code: "STATE_FLOW_MISMATCH",
      error: "OAuth flow mismatch. Please restart the LinkedIn connection from Social Accounts.",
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

export function buildLinkedInAuthUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes?: readonly string[];
}): string {
  const scopes = opts.scopes || LINKEDIN_SCOPES;
  const authUrl = new URL("https://www.linkedin.com/oauth/v2/authorization");
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", opts.clientId);
  authUrl.searchParams.set("redirect_uri", opts.redirectUri);
  authUrl.searchParams.set("scope", scopes.join(" "));
  authUrl.searchParams.set("state", opts.state);
  return authUrl.toString();
}

export interface LinkedInTokenExchangeResult {
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
  refreshTokenExpiresIn?: number;
  scope: string;
}

export async function exchangeLinkedInCode(opts: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}): Promise<LinkedInTokenExchangeResult> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: opts.code,
    redirect_uri: opts.redirectUri,
    client_id: opts.clientId,
    client_secret: opts.clientSecret,
  });

  try {
    const res = await fi("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data?.access_token) {
      const msg =
        data?.error_description ||
        data?.error ||
        data?.message ||
        `LinkedIn authorization-code exchange failed (HTTP ${res.status}).`;
      throw new Error(msg);
    }

    return {
      accessToken: data.access_token,
      expiresIn: typeof data.expires_in === "number" ? data.expires_in : 5184000, // default 60 days
      refreshToken: data.refresh_token,
      refreshTokenExpiresIn: data.refresh_token_expires_in,
      scope: typeof data.scope === "string" ? data.scope : "",
    };
  } finally {
    clearTimeout(timeout);
  }
}

export interface LinkedInMemberProfile {
  sub: string;
  urn: string; // urn:li:person:{sub}
  name: string;
  givenName?: string;
  familyName?: string;
  picture?: string;
  email?: string;
  emailVerified?: boolean;
}

export async function fetchLinkedInMemberProfile(opts: {
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<LinkedInMemberProfile> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fi("https://api.linkedin.com/v2/userinfo", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${opts.accessToken}`,
      },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data?.sub) {
      const isTokenExpired = res.status === 401;
      const err = new Error(
        data?.message || `Failed to fetch LinkedIn profile via userinfo (HTTP ${res.status}).`,
      );
      (err as any).isTokenExpired = isTokenExpired;
      (err as any).status = res.status;
      throw err;
    }

    const sub = String(data.sub);
    const urn = `urn:li:person:${sub}`;
    const name = data.name || [data.given_name, data.family_name].filter(Boolean).join(" ") || `LinkedIn Member (${sub})`;

    return {
      sub,
      urn,
      name,
      givenName: data.given_name,
      familyName: data.family_name,
      picture: data.picture,
      email: data.email,
      emailVerified: Boolean(data.email_verified),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export interface LinkedInOrganizationEntry {
  id: string; // e.g. "1234567"
  urn: string; // e.g. "urn:li:organization:1234567"
  name: string;
  vanityName?: string;
  logoUrl?: string;
  role: string; // e.g. "ADMINISTRATOR"
}

export async function discoverLinkedInOrganizations(opts: {
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<LinkedInOrganizationEntry[]> {
  const fi = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    // 1. Fetch organizational ACLs for the member
    const res = await fi(
      "https://api.linkedin.com/rest/organizationalEntityAcls?q=roleAssignee",
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${opts.accessToken}`,
          "LinkedIn-Version": "202401",
          "X-Restli-Protocol-Version": "2.0.0",
        },
        signal: controller.signal,
      },
    );

    if (!res.ok) {
      // If 403 or permission not granted, return empty array without breaking the user connection
      return [];
    }

    const data = await res.json().catch(() => ({}));
    const elements: any[] = Array.isArray(data?.elements) ? data.elements : [];

    const organizations: LinkedInOrganizationEntry[] = [];
    const validRoles = new Set([
      "ADMINISTRATOR",
      "DIRECT_SPONSORED_CONTENT_POSTER",
      "CONTENT_ADMINISTRATOR",
      "LEAD_GEN_FORMS_MANAGER",
    ]);

    for (const elem of elements) {
      if (elem.state && elem.state !== "APPROVED") continue;
      const target = elem.organizationalTarget;
      if (!target || typeof target !== "string") continue;
      const role = elem.role || "ADMINISTRATOR";

      // Filter for valid publishing roles if role specified
      if (elem.role && !validRoles.has(elem.role)) continue;

      const orgIdMatch = target.match(/urn:li:organization:(\d+)/);
      if (!orgIdMatch) continue;
      const orgId = orgIdMatch[1];
      const orgUrn = `urn:li:organization:${orgId}`;

      // Avoid duplicates
      if (organizations.some((o) => o.urn === orgUrn)) continue;

      // Fetch organization details (localizedName, vanityName, logo)
      let name = `Organization ${orgId}`;
      let vanityName = `org-${orgId}`;
      let logoUrl: string | undefined;

      try {
        const orgRes = await fi(`https://api.linkedin.com/rest/organizations/${orgId}`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${opts.accessToken}`,
            "LinkedIn-Version": "202401",
            "X-Restli-Protocol-Version": "2.0.0",
          },
        });
        if (orgRes.ok) {
          const orgData = await orgRes.json().catch(() => ({}));
          if (orgData.localizedName) name = orgData.localizedName;
          if (orgData.vanityName) vanityName = orgData.vanityName;

          // Attempt to extract logo URL
          const logoElements = orgData.logoV2?.["original~"]?.elements;
          if (Array.isArray(logoElements) && logoElements.length > 0) {
            const identifiers = logoElements[0]?.identifiers;
            if (Array.isArray(identifiers) && identifiers.length > 0) {
              logoUrl = identifiers[0]?.identifier;
            }
          }
        }
      } catch {
        // Fall back to default name
      }

      organizations.push({
        id: orgId,
        urn: orgUrn,
        name,
        vanityName,
        logoUrl,
        role,
      });
    }

    return organizations;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

