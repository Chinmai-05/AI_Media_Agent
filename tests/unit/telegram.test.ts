import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { validatePostForPlatform, PLATFORM_LIMITS } from "@/lib/publishing";
import {
  publishToTelegram,
  normalizeChannelId,
  formatTelegramError,
  resolveImageForTelegram,
} from "@/lib/publishing/telegram";

describe("Telegram Channel Publishing & Validation", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  describe("Platform Limits & Validation", () => {
    it("should define PLATFORM_LIMITS for TELEGRAM correctly", () => {
      expect(PLATFORM_LIMITS.TELEGRAM).toBeDefined();
      expect(PLATFORM_LIMITS.TELEGRAM.maxCharacters).toBe(4096);
      expect(PLATFORM_LIMITS.TELEGRAM.mediaRequired).toBe(false);
      expect(PLATFORM_LIMITS.TELEGRAM.color).toBe("#229ED9");
    });

    it("should allow text-only posts up to 4096 characters", () => {
      const validText = "Hello Telegram Channel!".repeat(100);
      const res = validatePostForPlatform("TELEGRAM", validText, []);
      expect(res.isValid).toBe(true);
      expect(res.maxCharacters).toBe(4096);
    });

    it("should reject text exceeding 4096 characters", () => {
      const longText = "A".repeat(4097);
      const res = validatePostForPlatform("TELEGRAM", longText, []);
      expect(res.isValid).toBe(false);
      expect(res.errors[0]).toContain("Caption exceeds TELEGRAM maximum limit of 4096 characters");
    });

    it("should enforce 1024 character limit when media is attached to Telegram posts", () => {
      const validCaption = "A".repeat(1000);
      const resValid = validatePostForPlatform("TELEGRAM", validCaption, ["https://example.com/photo.jpg"]);
      expect(resValid.isValid).toBe(true);

      const invalidCaption = "A".repeat(1025);
      const resInvalid = validatePostForPlatform("TELEGRAM", invalidCaption, ["https://example.com/photo.jpg"]);
      expect(resInvalid.isValid).toBe(false);
      expect(resInvalid.errors[0]).toContain("Telegram photo caption exceeds maximum limit of 1024 characters");
    });

    it("should not require media for Telegram posts", () => {
      const res = validatePostForPlatform("TELEGRAM", "Plain text announcement", []);
      expect(res.isValid).toBe(true);
    });
  });

  describe("Channel ID Normalization", () => {
    it("should preserve public channel usernames starting with @", () => {
      expect(normalizeChannelId("@socialai_channel")).toBe("@socialai_channel");
    });

    it("should automatically prepend @ to raw channel usernames", () => {
      expect(normalizeChannelId("socialai_channel")).toBe("@socialai_channel");
      expect(normalizeChannelId("  my_brand_news  ")).toBe("@my_brand_news");
    });

    it("should preserve numeric channel IDs for private channels and supergroups", () => {
      expect(normalizeChannelId("-1001987654321")).toBe("-1001987654321");
      expect(normalizeChannelId("12345678")).toBe("12345678");
    });
  });

  describe("Friendly Error Mapping", () => {
    it("should map 401 Unauthorized to invalid bot token message", () => {
      const msg = formatTelegramError(401, "Unauthorized", "@test_chan");
      expect(msg).toContain("Invalid Telegram bot token");
      expect(msg).toContain("TELEGRAM_BOT_TOKEN");
    });

    it("should map chat not found to clear channel ID instructions", () => {
      const msg = formatTelegramError(400, "Bad Request: chat not found", "@test_chan");
      expect(msg).toContain("@test_chan");
      expect(msg).toContain("was not found");
      expect(msg).toContain("TELEGRAM_CHANNEL_ID");
    });

    it("should map permission errors to administrator rights instruction", () => {
      const msg1 = formatTelegramError(400, "Bad Request: have no rights to send a message", "@test_chan");
      expect(msg1).toContain("lacks permission to post in channel");
      expect(msg1).toContain("Administrator");
      expect(msg1).toContain("Post Messages");

      const msg2 = formatTelegramError(403, "Forbidden: bot is not a member of the channel chat", "@test_chan");
      expect(msg2).toContain("lacks permission to post in channel");
      expect(msg2).toContain("Administrator");
    });

    it("should map caption too long to character limits guidance", () => {
      const msg = formatTelegramError(400, "Bad Request: message is too long", "@test_chan");
      expect(msg).toContain("character limits");
      expect(msg).toContain("4096");
      expect(msg).toContain("1024");
    });
  });

  describe("Local Image Resolution", () => {
    it("should resolve base64 data URIs into a Blob with mimeType", async () => {
      const base64Data = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      const dataUri = `data:image/png;base64,${base64Data}`;

      const res = await resolveImageForTelegram(dataUri);
      expect(res).not.toBeNull();
      expect(res?.mimeType).toBe("image/png");
      expect(res?.blob).toBeDefined();
      expect(res?.filename).toContain(".png");
    });

    it("should return null for undefined or empty media input", async () => {
      expect(await resolveImageForTelegram(undefined)).toBeNull();
      expect(await resolveImageForTelegram("")).toBeNull();
      expect(await resolveImageForTelegram("   ")).toBeNull();
    });
  });

  describe("Telegram Publishing Execution", () => {
    it("should return clean error when TELEGRAM_BOT_TOKEN is missing or default", async () => {
      process.env.TELEGRAM_BOT_TOKEN = "your_telegram_bot_token";
      process.env.TELEGRAM_CHANNEL_ID = "@my_channel";

      const res = await publishToTelegram({ caption: "Test post" });
      expect(res.success).toBe(false);
      expect(res.errorMessage).toContain("TELEGRAM_BOT_TOKEN is not configured");
    });

    it("should return clean error when TELEGRAM_CHANNEL_ID is missing or default", async () => {
      process.env.TELEGRAM_BOT_TOKEN = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11";
      process.env.TELEGRAM_CHANNEL_ID = "@your_channel_username";

      const res = await publishToTelegram({ caption: "Test post" });
      expect(res.success).toBe(false);
      expect(res.errorMessage).toContain("TELEGRAM_CHANNEL_ID is not configured");
    });

    it("should publish text-only post using sendMessage endpoint", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          result: {
            message_id: 8821,
            chat: { id: -1001234567890, title: "Social.ai Updates", type: "channel" },
            date: 1710000000,
            text: "Exciting product update!",
          },
        }),
      });
      global.fetch = mockFetch;

      const res = await publishToTelegram({
        caption: "Exciting product update!",
        botToken: "987654:TEST_BOT_TOKEN",
        channelId: "@socialai_updates",
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, requestInit] = mockFetch.mock.calls[0];
      expect(url).toBe("https://api.telegram.org/bot987654:TEST_BOT_TOKEN/sendMessage");
      expect(requestInit.method).toBe("POST");

      const body = JSON.parse(requestInit.body);
      expect(body.chat_id).toBe("@socialai_updates");
      expect(body.text).toBe("Exciting product update!");

      expect(res.success).toBe(true);
      expect(res.externalId).toBe("8821");
      expect(res.platform).toBe("TELEGRAM");
    });

    it("marks Telegram authentication errors permanent and network failures as outcome-unknown", async () => {
      const authFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ ok: false, error_code: 401, description: "Unauthorized" }),
      });
      global.fetch = authFetch;
      const authResult = await publishToTelegram({
        caption: "Test post",
        botToken: "987654:TEST_BOT_TOKEN",
        channelId: "@socialai_updates",
      });
      expect(authResult.success).toBe(false);
      expect(authResult.details).toMatchObject({ retryable: false, outcomeUnknown: false });
      expect(authFetch).toHaveBeenCalledTimes(1);

      const networkFetch = vi.fn().mockRejectedValue(new TypeError("connection lost"));
      global.fetch = networkFetch;
      const networkResult = await publishToTelegram({
        caption: "Test post",
        botToken: "987654:TEST_BOT_TOKEN",
        channelId: "@socialai_updates",
      });
      expect(networkResult.details).toMatchObject({ retryable: false, outcomeUnknown: true });
      expect(networkFetch).toHaveBeenCalledTimes(1);
    });

    it("should publish photo post using sendPhoto with multipart form-data", async () => {
      const base64Pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      const mediaDataUri = `data:image/png;base64,${base64Pixel}`;

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          result: {
            message_id: 9942,
            chat: { id: -1001234567890, title: "Social.ai Updates", type: "channel" },
            date: 1710000000,
            photo: [{ file_id: "photo_123" }],
            caption: "New espresso launch photo",
          },
        }),
      });
      global.fetch = mockFetch;

      const res = await publishToTelegram({
        caption: "New espresso launch photo",
        mediaUrls: [mediaDataUri],
        botToken: "987654:TEST_BOT_TOKEN",
        channelId: "-1001234567890",
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, requestInit] = mockFetch.mock.calls[0];
      expect(url).toBe("https://api.telegram.org/bot987654:TEST_BOT_TOKEN/sendPhoto");
      expect(requestInit.method).toBe("POST");
      expect(requestInit.body).toBeInstanceOf(FormData);

      expect(res.success).toBe(true);
      expect(res.externalId).toBe("9942");
      expect(res.details?.deliveredMediaCount).toBe(1);
    });

    it("should handle Telegram API permission rejection with friendly error", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          ok: false,
          error_code: 400,
          description: "Bad Request: have no rights to send a message",
        }),
      });
      global.fetch = mockFetch;

      const res = await publishToTelegram({
        caption: "Announcement text",
        botToken: "987654:TEST_BOT_TOKEN",
        channelId: "@my_channel",
      });

      expect(res.success).toBe(false);
      expect(res.errorMessage).toContain("lacks permission to post in channel '@my_channel'");
      expect(res.errorMessage).toContain("Administrator");
    });
  });
});
