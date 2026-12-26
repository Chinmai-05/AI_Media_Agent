import { afterEach, describe, expect, it, vi } from "vitest";
import {
  publishInstagramImage,
  validateInstagramImageUrl,
  reconcileInstagramPublication,
} from "@/lib/publishing/instagram";
import { publishToPlatform } from "@/lib/publishing";
import { validatePublishRequest } from "@/lib/publishing/validation";

const publishInput = {
  accessToken: "test-token",
  instagramUserId: "17841400000000000",
  caption: "A launch post\n#socialai",
  mediaUrl: "https://cdn.example.com/post.jpg",
  pollIntervalMs: 0,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("Instagram Graph API publishing", () => {
  it("creates an image container, verifies status FINISHED, then publishes it and returns the confirmed media ID", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "container-1" }))
      .mockResolvedValueOnce(jsonResponse({ status_code: "FINISHED" }))
      .mockResolvedValueOnce(jsonResponse({ id: "media-1" }));
    const result = await publishInstagramImage(publishInput, fetchMock);
    expect(result).toEqual({ id: "media-1", containerId: "container-1" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toMatch(/https:\/\/graph\.facebook\.com\/v26\.0\/17841400000000000\/media$/);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer test-token" });
    expect(String(fetchMock.mock.calls[0][1]?.body)).toContain("image_url=https%3A%2F%2Fcdn.example.com%2Fpost.jpg");
    expect(String(fetchMock.mock.calls[0][1]?.body)).toContain("caption=A+launch+post%0A%23socialai");
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/container-1\?fields=status_code,status$/);
    expect(fetchMock.mock.calls[2][0]).toMatch(/\/media_publish$/);
    expect(String(fetchMock.mock.calls[2][1]?.body)).toContain("creation_id=container-1");
  });

  it("routes INSTAGRAM_LOGIN accounts through graph.instagram.com and polls IN_PROGRESS -> FINISHED", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "ig-container-1" }))
      .mockResolvedValueOnce(jsonResponse({ status_code: "IN_PROGRESS" }))
      .mockResolvedValueOnce(jsonResponse({ status_code: "FINISHED" }))
      .mockResolvedValueOnce(jsonResponse({ id: "ig-media-1" }));

    const result = await publishInstagramImage(
      { ...publishInput, authProvider: "INSTAGRAM_LOGIN" },
      fetchMock,
    );

    expect(result).toEqual({ id: "ig-media-1", containerId: "ig-container-1" });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[0][0]).toMatch(/^https:\/\/graph\.instagram\.com\/v26\.0\/17841400000000000\/media$/);
    expect(fetchMock.mock.calls[1][0]).toMatch(/^https:\/\/graph\.instagram\.com\/v26\.0\/ig-container-1\?fields=status_code,status$/);
    expect(fetchMock.mock.calls[3][0]).toMatch(/^https:\/\/graph\.instagram\.com\/v26\.0\/17841400000000000\/media_publish$/);
  });

  it("aborts publishing when container processing reports ERROR or EXPIRED", async () => {
    const errFetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "container-err" }))
      .mockResolvedValueOnce(jsonResponse({ status_code: "ERROR", status: "Media download failed" }));
    await expect(publishInstagramImage(publishInput, errFetch)).rejects.toThrow(/ERROR: Media download failed/);
    expect(errFetch).toHaveBeenCalledTimes(2);

    const expFetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "container-exp" }))
      .mockResolvedValueOnce(jsonResponse({ status_code: "EXPIRED" }));
    await expect(publishInstagramImage(publishInput, expFetch)).rejects.toThrow(/EXPIRED/);
    expect(expFetch).toHaveBeenCalledTimes(2);
  });

  it("uses the configured account through the existing live publisher and keeps demo publishing offline", async () => {
    vi.stubEnv("INSTAGRAM_ACCESS_TOKEN", "server-test-token");
    vi.stubEnv("INSTAGRAM_USER_ID", "17841400000000000");
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ id: "container-2" }))
      .mockResolvedValueOnce(jsonResponse({ status_code: "FINISHED" }))
      .mockResolvedValueOnce(jsonResponse({ id: "media-2" }));
    const live = await publishToPlatform({
      platform: "INSTAGRAM",
      caption: "Campaign caption",
      mediaUrls: [publishInput.mediaUrl],
      mode: "LIVE",
      account: { id: "live-instagram", accountHandle: "brand", isDemo: false, status: "CONNECTED" },
    });
    expect(live.success).toBe(true);
    expect(live.externalId).toBe("media-2");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    fetchMock.mockClear();
    const demo = await publishToPlatform({
      platform: "INSTAGRAM",
      caption: "Preview only",
      mediaUrls: [publishInput.mediaUrl],
      mode: "DEMO",
      account: { id: "demo-instagram", accountHandle: "demo", isDemo: true, status: "CONNECTED" },
    });
    expect(demo.success).toBe(true);
    expect(demo.isSimulated).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects missing credentials and invalid account IDs before making requests", async () => {
    const fetchMock = vi.fn();
    await expect(publishInstagramImage({ ...publishInput, accessToken: "" }, fetchMock)).rejects.toThrow(/INSTAGRAM_ACCESS_TOKEN/);
    await expect(publishInstagramImage({ ...publishInput, instagramUserId: "not-numeric" }, fetchMock)).rejects.toThrow(/numeric/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects localhost, private, non-HTTPS, and unsupported media URLs", () => {
    expect(validateInstagramImageUrl("http://cdn.example.com/a.jpg")).toMatch(/HTTPS/);
    expect(validateInstagramImageUrl("https://localhost/a.jpg")).toMatch(/public HTTPS/);
    expect(validateInstagramImageUrl("https://192.168.1.4/a.jpg")).toMatch(/public HTTPS/);
    expect(validateInstagramImageUrl("https://cdn.example.com/a.webp")).toMatch(/JPEG and PNG/);
    expect(validateInstagramImageUrl("https://cdn.example.com/a.jpg")).toBeNull();
  });

  it("does not publish when container creation fails", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ error: { message: "Invalid image URL", code: 100 } }, 400));
    await expect(publishInstagramImage(publishInput, fetchMock)).rejects.toThrow(/Invalid image URL/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a temporary container API failure before publishing", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Busy" } }), {
        status: 503,
        headers: { "Retry-After": "0", "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(jsonResponse({ id: "container-1" }))
      .mockResolvedValueOnce(jsonResponse({ status_code: "FINISHED" }))
      .mockResolvedValueOnce(jsonResponse({ id: "media-1" }));
    const result = await publishInstagramImage(publishInput, fetchMock);
    expect(result.id).toBe("media-1");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("returns actionable messages for expired tokens and missing permissions", async () => {
    const expiredFetch = vi.fn().mockResolvedValueOnce(jsonResponse({ error: { message: "OAuth error", code: 190 } }, 401));
    await expect(publishInstagramImage(publishInput, expiredFetch)).rejects.toMatchObject({
      isTokenExpired: true,
      retryable: false,
      message: expect.stringMatching(/Refresh or reconnect/),
    });
    const permissionFetch = vi.fn().mockResolvedValueOnce(jsonResponse({ error: { message: "Denied", code: 10 } }, 403));
    await expect(publishInstagramImage(publishInput, permissionFetch)).rejects.toThrow(/instagram_content_publish/);

    const igLoginPermFetch = vi.fn().mockResolvedValueOnce(jsonResponse({ error: { message: "Denied", code: 10 } }, 403));
    await expect(
      publishInstagramImage({ ...publishInput, authProvider: "INSTAGRAM_LOGIN" }, igLoginPermFetch),
    ).rejects.toThrow(/instagram_business_content_publish/);
  });

  it("does not retry a publishing call with an unknown outcome and reconciles via recent media", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "container-1" }))
      .mockResolvedValueOnce(jsonResponse({ status_code: "FINISHED" }))
      .mockRejectedValueOnce(new TypeError("network reset"));
    await expect(publishInstagramImage(publishInput, fetchMock)).rejects.toMatchObject({
      outcomeUnknown: true,
      containerId: "container-1",
      message: expect.stringMatching(/Check Instagram before retrying/),
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const reconcileFetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ status_code: "PUBLISHED" }))
      .mockResolvedValueOnce(jsonResponse({
        data: [{ id: "media-confirmed-99", caption: "A launch post #socialai", timestamp: new Date().toISOString() }],
      }));
    const rec = await reconcileInstagramPublication({
      accessToken: "test-token",
      instagramUserId: "17841400000000000",
      expectedCaption: "A launch post\n#socialai",
      containerId: "container-1",
      authProvider: "INSTAGRAM_LOGIN",
    }, reconcileFetch);
    expect(rec).toEqual({ outcome: "PUBLISHED", externalId: "media-confirmed-99", permalink: undefined });
  });

  it("blocks an automatic retry when Instagram publication outcome is unknown", async () => {
    const result = await validatePublishRequest({
      workspaceId: "workspace-1",
      post: {
        id: "post-1", workspaceId: "workspace-1", mode: "LIVE", status: "FAILED",
        requiresApproval: false, approvedAt: null,
      },
      variant: {
        id: "variant-1", platform: "INSTAGRAM", caption: "A post", status: "UNKNOWN",
        mediaUrls: publishInput.mediaUrl,
      },
      account: {
        id: "account-1", workspaceId: "workspace-1", platform: "INSTAGRAM", accountHandle: "brand",
        status: "CONNECTED", isDemo: false, credential: { accessToken: "test-token" },
      },
      isPublishNow: true,
      isLiveExecution: true,
    });
    expect(result.isValid).toBe(false);
    expect(result.code).toBe("PUBLISH_OUTCOME_UNKNOWN");
  });

  it("rejects invalid captions without calling Meta", async () => {
    const fetchMock = vi.fn();
    await expect(publishInstagramImage({ ...publishInput, caption: " " }, fetchMock)).rejects.toThrow(/cannot be empty/);
    await expect(publishInstagramImage({ ...publishInput, caption: "x".repeat(2201) }, fetchMock)).rejects.toThrow(/2,200/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
