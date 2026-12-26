import crypto from "crypto";
import type { AIImageRequest, AIImageResponse } from "./index";

export type ImageProviderState =
  | "demo"
  | "ready"
  | "missing_config"
  | "invalid_auth"
  | "quota_exhausted"
  | "offline"
  | "error"
  | "unsupported";

export interface ImageProviderConfigCheck {
  configured: boolean;
  missingEnvVars: string[];
  invalidReason?: string;
}

export interface ImageProviderConnectivityResult {
  reachable: boolean;
  state: "ready" | "invalid_auth" | "quota_exhausted" | "offline" | "error";
  message: string;
}

export interface ImageProviderStatus {
  mode: "DEMO" | "LIVE";
  provider: string;
  displayName: string;
  shortLabel: string;
  configured: boolean;
  reachable: boolean;
  state: ImageProviderState;
  missingEnvVars: string[];
  message: string;
  hint?: string;
}

export interface ImageProviderAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly shortLabel: string;
  validateConfig(): ImageProviderConfigCheck;
  checkConnectivity?(): Promise<ImageProviderConnectivityResult>;
  generate(req: AIImageRequest): Promise<AIImageResponse>;
}

export const COLAB_OFFLINE_MESSAGE =
  "Stable Diffusion GPU is currently offline. Start or reconnect your image-generation service and try again.";

export class ImageProviderError extends Error {
  code: string;
  httpStatus: number;
  provider?: string;
  state: ImageProviderState;
  missingEnvVars?: string[];
  retryable: boolean;

  constructor(
    message: string,
    opts: {
      code: string;
      httpStatus?: number;
      provider?: string;
      state?: ImageProviderState;
      missingEnvVars?: string[];
      retryable?: boolean;
    },
  ) {
    super(message);
    this.name = "ImageProviderError";
    this.code = opts.code;
    this.httpStatus = opts.httpStatus ?? 400;
    this.provider = opts.provider;
    this.state = opts.state ?? "offline";
    this.missingEnvVars = opts.missingEnvVars;
    this.retryable = opts.retryable ?? false;
  }
}

function getColabServerConfig(): { apiUrl: string; token: string } {
  return {
    apiUrl: (process.env.COLAB_IMAGE_API_URL || "").trim().replace(/\/$/, ""),
    token: (process.env.COLAB_IMAGE_API_TOKEN || "").trim(),
  };
}

function isTunnelOfflineStatus(status: number, rawBody?: string): boolean {
  if (status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530)) {
    return true;
  }
  if (rawBody && /cloudflare|tunnel|error code:\s*1033|bad gateway|ngrok/i.test(rawBody)) {
    return true;
  }
  return false;
}

/**
 * Google Colab Stable Diffusion 1.5 adapter.
 * Uses COLAB_IMAGE_API_URL + COLAB_IMAGE_API_TOKEN exclusively on the server.
 * Adapter contract allows seamless migration to persistent GPU providers
 * (e.g., RunPod, Modal, Replicate) without modifying frontend code.
 */
export class ColabStableDiffusionAdapter implements ImageProviderAdapter {
  readonly id = "colab";
  readonly displayName = "Stable Diffusion 1.5 (Google Colab GPU)";
  readonly shortLabel = "Stable Diffusion GPU";

  validateConfig(): ImageProviderConfigCheck {
    const { apiUrl, token } = getColabServerConfig();
    const missingEnvVars: string[] = [];
    if (!apiUrl) missingEnvVars.push("COLAB_IMAGE_API_URL");
    if (!token) missingEnvVars.push("COLAB_IMAGE_API_TOKEN");

    if (missingEnvVars.length > 0) {
      return {
        configured: false,
        missingEnvVars,
        invalidReason: `Colab image generation is not configured. Start the Colab notebook and set ${missingEnvVars.join(" and ")} in the server environment.`,
      };
    }

    try {
      const parsed = new URL(apiUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new Error("Invalid protocol");
      }
      if (parsed.username || parsed.password) {
        return {
          configured: false,
          missingEnvVars: [],
          invalidReason: "COLAB_IMAGE_API_URL must not contain embedded credentials. Pass the token via COLAB_IMAGE_API_TOKEN.",
        };
      }
    } catch {
      return {
        configured: false,
        missingEnvVars: ["COLAB_IMAGE_API_URL"],
        invalidReason: "COLAB_IMAGE_API_URL must be a valid HTTP or HTTPS endpoint URL.",
      };
    }

    return { configured: true, missingEnvVars: [] };
  }

  async checkConnectivity(): Promise<ImageProviderConnectivityResult> {
    const configCheck = this.validateConfig();
    if (!configCheck.configured) {
      return {
        reachable: false,
        state: "offline",
        message: configCheck.invalidReason || COLAB_OFFLINE_MESSAGE,
      };
    }

    const { apiUrl, token } = getColabServerConfig();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    try {
      const response = await fetch(`${apiUrl}/health`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        cache: "no-store",
      });

      if (response.status === 401 || response.status === 403) {
        return {
          reachable: false,
          state: "invalid_auth",
          message:
            "Stable Diffusion access token was rejected. Update COLAB_IMAGE_API_TOKEN on the server and try again.",
        };
      }

      const rawText = await response.text().catch(() => "");

      if (response.ok) {
        if (isTunnelOfflineStatus(response.status, rawText)) {
          return { reachable: false, state: "offline", message: COLAB_OFFLINE_MESSAGE };
        }
        return {
          reachable: true,
          state: "ready",
          message: "Stable Diffusion GPU is connected and ready for live image generation.",
        };
      }

      // Some Colab notebooks only mount POST /generate and return FastAPI JSON 404 on /health
      if (response.status === 404) {
        try {
          const parsed = JSON.parse(rawText);
          if (parsed && typeof parsed.detail === "string" && !isTunnelOfflineStatus(404, rawText)) {
            return {
              reachable: true,
              state: "ready",
              message: "Stable Diffusion GPU endpoint is reachable.",
            };
          }
        } catch {
          // Non-JSON 404 (e.g., expired tunnel HTML page) means offline
        }
        return {
          reachable: false,
          state: "offline",
          message: COLAB_OFFLINE_MESSAGE,
        };
      }

      return {
        reachable: false,
        state: "offline",
        message: COLAB_OFFLINE_MESSAGE,
      };
    } catch {
      return {
        reachable: false,
        state: "offline",
        message: COLAB_OFFLINE_MESSAGE,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async generate(req: AIImageRequest): Promise<AIImageResponse> {
    const configCheck = this.validateConfig();
    if (!configCheck.configured) {
      throw new ImageProviderError(
        configCheck.invalidReason ||
          "Colab image generation is not configured. Start the Colab notebook and set COLAB_IMAGE_API_URL and COLAB_IMAGE_API_TOKEN in the server environment.",
        {
          code: "COLAB_CONFIG_MISSING",
          httpStatus: 400,
          provider: this.id,
          state: "missing_config",
          missingEnvVars: configCheck.missingEnvVars,
        },
      );
    }

    const { apiUrl, token } = getColabServerConfig();
    const dimensions: Record<string, [number, number]> = {
      "1:1": [512, 512],
      "4:5": [448, 560],
      "9:16": [384, 672],
      "16:9": [672, 384],
    };
    const [width, height] = dimensions[req.aspectRatio] || dimensions["1:1"];

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 180000);

    try {
      const response = await fetch(`${apiUrl}/generate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: req.prompt.trim(),
          negative_prompt: req.negativePrompt || "",
          width,
          height,
          num_inference_steps: req.numInferenceSteps || 25,
          guidance_scale: 7,
          num_images: 1,
          seed: req.seed ?? null,
        }),
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        throw new ImageProviderError(
          "Stable Diffusion access token was rejected. Update COLAB_IMAGE_API_TOKEN on the server and try again.",
          {
            code: "INVALID_COLAB_TOKEN",
            httpStatus: 401,
            provider: this.id,
            state: "invalid_auth",
          },
        );
      }

      if (!response.ok) {
        let payload: any = {};
        let rawBody = "";
        if (typeof response.text === "function") {
          rawBody = await response.text().catch(() => "");
          try {
            payload = JSON.parse(rawBody);
          } catch {
            payload = {};
          }
        } else if (typeof response.json === "function") {
          payload = await response.json().catch(() => ({}));
        }

        if (isTunnelOfflineStatus(response.status, rawBody)) {
          throw new ImageProviderError(COLAB_OFFLINE_MESSAGE, {
            code: "PROVIDER_OFFLINE",
            httpStatus: 503,
            provider: this.id,
            state: "offline",
            retryable: true,
          });
        }

        throw new ImageProviderError(
          payload.detail ||
            `Colab image service returned HTTP ${response.status}. Restart the notebook or reconnect its tunnel URL.`,
          {
            code: "COLAB_API_ERROR",
            httpStatus: response.status >= 500 ? 502 : 400,
            provider: this.id,
            state: "offline",
          },
        );
      }

      const payload = await response.json().catch(() => ({}));
      const encoded = payload.images?.[0]?.data;
      if (typeof encoded !== "string" || (!encoded.startsWith("iVBOR") && !encoded.startsWith("/9j/"))) {
        throw new ImageProviderError("Colab returned no valid PNG or JPEG image.", {
          code: "INVALID_IMAGE_RESPONSE",
          httpStatus: 502,
          provider: this.id,
          state: "offline",
        });
      }

      const mimeType = payload.images[0].mime_type || "image/png";
      return {
        url: `data:${mimeType};base64,${encoded}`,
        imageBuffer: Buffer.from(encoded, "base64"),
        mimeType,
        aspectRatio: req.aspectRatio,
        prompt: req.prompt,
        style: req.visualStyle,
        isDemo: false,
        provider: this.displayName,
      };
    } catch (err: any) {
      if (err instanceof ImageProviderError) {
        throw err;
      }
      if (err?.name === "AbortError") {
        throw new ImageProviderError(
          "Colab generation timed out. Check that the notebook GPU runtime and API cell are still running.",
          {
            code: "PROVIDER_TIMEOUT",
            httpStatus: 504,
            provider: this.id,
            state: "offline",
            retryable: true,
          },
        );
      }
      // Network/DNS/tunnel disconnect errors (ECONNREFUSED, ENOTFOUND, TypeError: fetch failed)
      if (
        err instanceof TypeError ||
        /fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|network/i.test(err?.message || "")
      ) {
        throw new ImageProviderError(COLAB_OFFLINE_MESSAGE, {
          code: "PROVIDER_OFFLINE",
          httpStatus: 503,
          provider: this.id,
          state: "offline",
          retryable: true,
        });
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }
}

/**
 * OpenAI DALL-E adapter.
 * Uses AI_IMAGE_API_KEY and optional AI_IMAGE_MODEL exclusively on the server.
 */
export class OpenAIImageAdapter implements ImageProviderAdapter {
  readonly id = "openai";

  get model(): string {
    return (process.env.AI_IMAGE_MODEL || "dall-e-3").trim() || "dall-e-3";
  }

  get displayName(): string {
    return `OpenAI ${this.model.toUpperCase()}`;
  }

  get shortLabel(): string {
    return this.model.toUpperCase();
  }

  validateConfig(): ImageProviderConfigCheck {
    const apiKey = process.env.AI_IMAGE_API_KEY?.trim();
    if (!apiKey) {
      return {
        configured: false,
        missingEnvVars: ["AI_IMAGE_API_KEY"],
        invalidReason:
          "Live AI image generation with OpenAI requires AI_IMAGE_API_KEY in your server environment.",
      };
    }
    return { configured: true, missingEnvVars: [] };
  }

  async generate(req: AIImageRequest): Promise<AIImageResponse> {
    const configCheck = this.validateConfig();
    const apiKey = process.env.AI_IMAGE_API_KEY?.trim();
    if (!configCheck.configured || !apiKey) {
      throw new ImageProviderError(
        configCheck.invalidReason ||
          "Live AI image generation with OpenAI requires AI_IMAGE_API_KEY in your server environment.",
        {
          code: "AI_IMAGE_KEY_MISSING",
          httpStatus: 400,
          provider: this.id,
          state: "missing_config",
          missingEnvVars: ["AI_IMAGE_API_KEY"],
        },
      );
    }

    const model = this.model;
    let size: "1024x1024" | "1792x1024" | "1024x1792" = "1024x1024";
    if (req.aspectRatio === "16:9") {
      size = "1792x1024";
    } else if (req.aspectRatio === "9:16" || req.aspectRatio === "4:5") {
      size = "1024x1792";
    }

    const promptParts = [req.prompt.trim()];
    if (req.visualStyle) promptParts.push(`Visual style: ${req.visualStyle}`);
    if (req.businessName) promptParts.push(`Brand: ${req.businessName}`);
    if (req.industry) promptParts.push(`Industry: ${req.industry}`);
    const fullPrompt = promptParts.join(". ");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    try {
      const res = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          prompt: fullPrompt,
          n: 1,
          size,
          response_format: "b64_json",
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new ImageProviderError(
            "Invalid or unauthorized OpenAI API key. Please check your AI_IMAGE_API_KEY.",
            {
              code: "INVALID_OPENAI_KEY",
              httpStatus: 401,
              provider: this.id,
              state: "invalid_auth",
            },
          );
        }
        if (res.status === 429) {
          throw new ImageProviderError(
            "OpenAI API rate limit or quota exceeded for image generation. Please try again shortly.",
            {
              code: "RATE_LIMIT_EXCEEDED",
              httpStatus: 429,
              provider: this.id,
              state: "offline",
              retryable: true,
            },
          );
        }
        const errorData = await res.json().catch(() => ({}));
        throw new ImageProviderError(
          errorData.error?.message || `OpenAI DALL-E error: ${res.statusText}`,
          {
            code: "OPENAI_IMAGE_ERROR",
            httpStatus: 502,
            provider: this.id,
            state: "offline",
          },
        );
      }

      const data = await res.json();
      const item = data.data?.[0];
      if (!item) {
        throw new ImageProviderError("OpenAI returned an empty image generation response.", {
          code: "EMPTY_IMAGE_RESPONSE",
          httpStatus: 502,
          provider: this.id,
          state: "offline",
        });
      }

      let buffer: Buffer | undefined;
      let mimeType = "image/png";
      let outputUrl = item.url || "";

      if (item.b64_json) {
        buffer = Buffer.from(item.b64_json, "base64");
        mimeType = "image/png";
        outputUrl = `data:image/png;base64,${item.b64_json}`;
      } else if (item.url) {
        try {
          const dlRes = await fetch(item.url);
          if (dlRes.ok) {
            buffer = Buffer.from(await dlRes.arrayBuffer());
            mimeType = dlRes.headers.get("content-type") || "image/png";
          }
        } catch (dlErr) {
          console.warn("Could not download generated image buffer from URL:", dlErr);
        }
      }

      return {
        url: outputUrl,
        aspectRatio: req.aspectRatio,
        prompt: req.prompt,
        style: req.visualStyle,
        isDemo: false,
        provider: this.displayName,
        imageBuffer: buffer,
        mimeType,
      };
    } catch (err: any) {
      if (err instanceof ImageProviderError) {
        throw err;
      }
      if (err?.name === "AbortError") {
        throw new ImageProviderError(
          "OpenAI image generation request timed out after 60 seconds. Please try again.",
          {
            code: "PROVIDER_TIMEOUT",
            httpStatus: 504,
            provider: this.id,
            state: "offline",
            retryable: true,
          },
        );
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }
}

interface GradioSchemaParameter {
  parameter_name?: string;
  parameter_default?: unknown;
  parameter_has_default?: boolean;
  type?: string;
  python_type?: { type?: string };
  label?: string;
}

interface GradioNamedEndpoint {
  parameters?: GradioSchemaParameter[];
  returns?: Array<{ component?: string; python_type?: { type?: string } }>;
}

interface GradioInfoPayload {
  named_endpoints?: Record<string, GradioNamedEndpoint>;
}

const HF_GENERATION_TIMEOUT_MS = 180_000;
const HF_SCHEMA_TIMEOUT_MS = 8_000;

function getHuggingFaceServerConfig(): { spaceUrl: string; token: string } {
  return {
    spaceUrl: (process.env.HF_SPACE_URL || "").trim().replace(/\/$/, ""),
    token: (process.env.HF_TOKEN || "").trim(),
  };
}

function classifyHuggingFaceErrorText(rawText: string, status?: number): {
  code: string;
  httpStatus: number;
  state: ImageProviderState;
  message: string;
  retryable: boolean;
} {
  const lower = (rawText || "").toLowerCase();

  if (status === 401 || status === 403 || /unauthorized|forbidden|invalid.*token/.test(lower)) {
    return {
      code: "INVALID_HF_TOKEN",
      httpStatus: 401,
      state: "invalid_auth",
      message:
        "Hugging Face authentication failed or token is unauthorized. Check HF_TOKEN on the server and try again.",
      retryable: false,
    };
  }

  if (status === 429 || /zerogpu|runs limit|quota/.test(lower)) {
    return {
      code: "ZEROGPU_QUOTA_EXCEEDED",
      httpStatus: 429,
      state: "quota_exhausted",
      message:
        "Hugging Face ZeroGPU quota has been exhausted for the configured HF_TOKEN. Wait for quota reset or switch to Demo Mode.",
      retryable: false,
    };
  }

  if (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /space is in error|sleeping|building|restarting|service unavailable|bad gateway/.test(lower)
  ) {
    return {
      code: "SPACE_UNAVAILABLE",
      httpStatus: 503,
      state: "offline",
      message:
        "Hugging Face Space is currently unavailable, sleeping, or restarting. Verify the Space runtime status on Hugging Face and try again.",
      retryable: true,
    };
  }

  return {
    code: "HF_GENERATION_FAILED",
    httpStatus: status && status >= 500 ? 502 : 400,
    state: "error",
    message: rawText?.trim()
      ? `Hugging Face image generation failed: ${rawText.trim().slice(0, 240)}`
      : "Hugging Face Space failed to generate an image.",
    retryable: false,
  };
}

function selectGradioImageEndpoint(info: GradioInfoPayload): {
  endpointKey: string;
  endpointPath: string;
  schema: GradioNamedEndpoint;
} | null {
  const endpoints = info?.named_endpoints;
  if (!endpoints || typeof endpoints !== "object") return null;

  const entries = Object.entries(endpoints);
  if (entries.length === 0) return null;

  const preferredOrder = ["/generate_image", "/generate", "/predict", "/infer"];
  for (const preferred of preferredOrder) {
    if (endpoints[preferred]) {
      return {
        endpointKey: preferred,
        endpointPath: preferred.replace(/^\/+/, ""),
        schema: endpoints[preferred],
      };
    }
  }

  const imageEndpoint = entries.find(([, def]) =>
    Array.isArray(def?.returns) &&
    def.returns.some((ret) => {
      const comp = (ret?.component || "").toLowerCase();
      const pyType = (ret?.python_type?.type || "").toLowerCase();
      return comp === "image" || pyType.includes("filepath") || pyType.includes("image");
    }),
  );

  const chosen = imageEndpoint || entries[0];
  return {
    endpointKey: chosen[0],
    endpointPath: chosen[0].replace(/^\/+/, ""),
    schema: chosen[1],
  };
}

function buildGradioPayloadFromSchema(
  schema: GradioNamedEndpoint,
  req: AIImageRequest,
): Record<string, unknown> {
  const params = Array.isArray(schema.parameters) ? schema.parameters : [];
  if (params.length === 0) {
    throw new ImageProviderError(
      "Hugging Face Space schema did not declare input parameters for image generation.",
      {
        code: "INVALID_GRADIO_SCHEMA",
        httpStatus: 502,
        provider: "huggingface",
        state: "error",
      },
    );
  }

  const dimensions: Record<string, [number, number]> = {
    "1:1": [512, 512],
    "4:5": [448, 560],
    "9:16": [384, 672],
    "16:9": [672, 384],
  };
  const [width, height] = dimensions[req.aspectRatio] || dimensions["1:1"];
  const safeSeed =
    typeof req.seed === "number" && Number.isFinite(req.seed)
      ? Math.trunc(req.seed)
      : crypto.randomInt(0, 2147483647);
  const safeSteps = req.numInferenceSteps || 25;

  const payload: Record<string, unknown> = {};
  for (const param of params) {
    const rawName = (param.parameter_name || "").trim();
    if (!rawName) continue;
    const key = rawName.toLowerCase();

    if (key === "prompt" || key === "text") {
      payload[rawName] = req.prompt.trim();
    } else if (key === "negative_prompt" || key === "negativeprompt") {
      payload[rawName] = req.negativePrompt ?? (typeof param.parameter_default === "string" ? param.parameter_default : "");
    } else if (key === "steps" || key === "num_inference_steps" || key === "inference_steps") {
      payload[rawName] = safeSteps;
    } else if (key === "seed") {
      payload[rawName] = safeSeed;
    } else if (key === "width") {
      payload[rawName] = width;
    } else if (key === "height") {
      payload[rawName] = height;
    } else if (param.parameter_has_default && param.parameter_default !== undefined) {
      payload[rawName] = param.parameter_default;
    }
  }

  return payload;
}

interface ParsedGradioSseResult {
  eventType: "complete" | "error";
  data: unknown;
}

async function readGradioSseStream(response: Response): Promise<ParsedGradioSseResult> {
  const processBuffer = (buffer: string): ParsedGradioSseResult | null => {
    const normalized = buffer.replace(/\r\n/g, "\n");
    const blocks = normalized.split("\n\n");
    for (const block of blocks) {
      if (!block.trim()) continue;
      let eventName = "";
      const dataLines: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim().toLowerCase();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (eventName === "complete" || eventName === "error") {
        const rawData = dataLines.join("\n");
        let parsed: unknown = rawData;
        if (rawData) {
          try {
            parsed = JSON.parse(rawData);
          } catch {
            parsed = rawData;
          }
        }
        return { eventType: eventName, data: parsed };
      }
    }
    return null;
  };

  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let accumulated = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (value) {
          accumulated += decoder.decode(value, { stream: !done });
          const lastBoundary = accumulated.replace(/\r\n/g, "\n").lastIndexOf("\n\n");
          if (lastBoundary !== -1) {
            const found = processBuffer(accumulated.replace(/\r\n/g, "\n").slice(0, lastBoundary + 2));
            if (found) {
              await reader.cancel().catch(() => undefined);
              return found;
            }
          }
        }
        if (done) {
          const finalFound = processBuffer(`${accumulated}\n\n`);
          if (finalFound) return finalFound;
          break;
        }
      }
    } finally {
      reader.releaseLock();
    }
  } else if (typeof response.text === "function") {
    const rawText = await response.text();
    const found = processBuffer(`${rawText}\n\n`);
    if (found) return found;
  }

  throw new ImageProviderError("Hugging Face Space ended the Gradio stream without a completion event.", {
    code: "MALFORMED_GRADIO_STREAM",
    httpStatus: 502,
    provider: "huggingface",
    state: "error",
  });
}

function resolveGradioOutputReference(
  rawResult: unknown,
  spaceUrl: string,
): { dataUri?: string; downloadUrl?: string } {
  const first = Array.isArray(rawResult) ? rawResult[0] : rawResult;
  if (!first) return {};

  if (typeof first === "string") {
    if (first.startsWith("data:image/")) {
      return { dataUri: first };
    }
    if (/^https?:\/\//i.test(first)) {
      return { downloadUrl: first };
    }
    if (first.startsWith("/gradio_api/file=") || first.startsWith("/file=")) {
      return { downloadUrl: `${spaceUrl}${first}` };
    }
    if (first.startsWith("/")) {
      return { downloadUrl: `${spaceUrl}/gradio_api/file=${encodeURI(first)}` };
    }
    return {};
  }

  if (typeof first === "object") {
    const obj = first as { url?: unknown; path?: unknown };
    if (typeof obj.url === "string" && obj.url.trim()) {
      const urlVal = obj.url.trim();
      if (urlVal.startsWith("data:image/")) return { dataUri: urlVal };
      if (/^https?:\/\//i.test(urlVal)) return { downloadUrl: urlVal };
      if (urlVal.startsWith("/")) return { downloadUrl: `${spaceUrl}${urlVal}` };
    }
    if (typeof obj.path === "string" && obj.path.trim()) {
      const pathVal = obj.path.trim();
      if (/^https?:\/\//i.test(pathVal)) return { downloadUrl: pathVal };
      if (pathVal.startsWith("/gradio_api/file=") || pathVal.startsWith("/file=")) {
        return { downloadUrl: `${spaceUrl}${pathVal}` };
      }
      return { downloadUrl: `${spaceUrl}/gradio_api/file=${encodeURI(pathVal)}` };
    }
  }

  return {};
}

/**
 * Hugging Face ZeroGPU Gradio Space adapter.
 * Uses X-HF-Authorization: Bearer <HF_TOKEN> on every request to the Space.
 */
export class HuggingFaceSpaceImageAdapter implements ImageProviderAdapter {
  readonly id = "huggingface";
  readonly displayName = "Stable Diffusion 1.5 (Hugging Face ZeroGPU)";
  readonly shortLabel = "Hugging Face ZeroGPU";

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const { token } = getHuggingFaceServerConfig();
    return {
      ...(extra || {}),
      "X-HF-Authorization": `Bearer ${token}`,
    };
  }

  validateConfig(): ImageProviderConfigCheck {
    const { spaceUrl, token } = getHuggingFaceServerConfig();
    const missingEnvVars: string[] = [];
    if (!spaceUrl) missingEnvVars.push("HF_SPACE_URL");
    if (!token) missingEnvVars.push("HF_TOKEN");

    if (missingEnvVars.length > 0) {
      return {
        configured: false,
        missingEnvVars,
        invalidReason: `Hugging Face ZeroGPU generation is not configured. Set ${missingEnvVars.join(" and ")} in your server environment.`,
      };
    }

    try {
      const parsed = new URL(spaceUrl);
      const isLocalHttp =
        parsed.protocol === "http:" &&
        (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
      if (parsed.protocol !== "https:" && !isLocalHttp) {
        throw new Error("URL must use HTTPS");
      }
      if (parsed.username || parsed.password) {
        return {
          configured: false,
          missingEnvVars: [],
          invalidReason:
            "HF_SPACE_URL must not contain embedded credentials. Pass authentication via HF_TOKEN.",
        };
      }
    } catch {
      return {
        configured: false,
        missingEnvVars: ["HF_SPACE_URL"],
        invalidReason: "HF_SPACE_URL must be a valid HTTPS Hugging Face Space URL.",
      };
    }

    return { configured: true, missingEnvVars: [] };
  }

  private async fetchGradioSchema(timeoutMs = HF_SCHEMA_TIMEOUT_MS): Promise<{
    spaceUrl: string;
    endpointPath: string;
    schema: GradioNamedEndpoint;
  }> {
    const { spaceUrl } = getHuggingFaceServerConfig();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${spaceUrl}/gradio_api/info`, {
        method: "GET",
        headers: this.buildHeaders({ Accept: "application/json" }),
        signal: controller.signal,
        cache: "no-store",
      });

      const rawText = await response.text().catch(() => "");
      if (!response.ok) {
        const classified = classifyHuggingFaceErrorText(rawText, response.status);
        throw new ImageProviderError(classified.message, {
          code: classified.code,
          httpStatus: classified.httpStatus,
          provider: this.id,
          state: classified.state,
          retryable: classified.retryable,
        });
      }

      let info: GradioInfoPayload;
      try {
        info = JSON.parse(rawText);
      } catch {
        throw new ImageProviderError("Hugging Face Space /gradio_api/info returned non-JSON schema.", {
          code: "INVALID_GRADIO_SCHEMA",
          httpStatus: 502,
          provider: this.id,
          state: "error",
        });
      }

      const selected = selectGradioImageEndpoint(info);
      if (!selected) {
        throw new ImageProviderError(
          "Hugging Face Space schema does not expose a named image generation endpoint.",
          {
            code: "INVALID_GRADIO_SCHEMA",
            httpStatus: 502,
            provider: this.id,
            state: "error",
          },
        );
      }

      return {
        spaceUrl,
        endpointPath: selected.endpointPath,
        schema: selected.schema,
      };
    } catch (err: any) {
      if (err instanceof ImageProviderError) throw err;
      if (err?.name === "AbortError") {
        throw new ImageProviderError(
          "Timed out connecting to Hugging Face Space schema endpoint.",
          {
            code: "SPACE_UNAVAILABLE",
            httpStatus: 503,
            provider: this.id,
            state: "offline",
            retryable: true,
          },
        );
      }
      throw new ImageProviderError(
        "Hugging Face Space is currently unreachable. Verify HF_SPACE_URL and Space status.",
        {
          code: "SPACE_UNAVAILABLE",
          httpStatus: 503,
          provider: this.id,
          state: "offline",
          retryable: true,
        },
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async checkConnectivity(): Promise<ImageProviderConnectivityResult> {
    const configCheck = this.validateConfig();
    if (!configCheck.configured) {
      return {
        reachable: false,
        state: "offline",
        message: configCheck.invalidReason || "Hugging Face ZeroGPU configuration is missing.",
      };
    }

    try {
      await this.fetchGradioSchema(5000);
      return {
        reachable: true,
        state: "ready",
        message: "Connected / available (Hugging Face ZeroGPU Space ready).",
      };
    } catch (err: any) {
      if (err instanceof ImageProviderError) {
        const mappedState: ImageProviderConnectivityResult["state"] =
          err.state === "invalid_auth" || err.state === "quota_exhausted" || err.state === "error"
            ? err.state
            : "offline";
        return {
          reachable: false,
          state: mappedState,
          message: err.message,
        };
      }
      return {
        reachable: false,
        state: "offline",
        message: "Hugging Face Space is currently unavailable.",
      };
    }
  }

  async generate(req: AIImageRequest): Promise<AIImageResponse> {
    const configCheck = this.validateConfig();
    if (!configCheck.configured) {
      throw new ImageProviderError(
        configCheck.invalidReason ||
          "Hugging Face ZeroGPU generation requires HF_SPACE_URL and HF_TOKEN in your server environment.",
        {
          code: "HF_CONFIG_MISSING",
          httpStatus: 400,
          provider: this.id,
          state: "missing_config",
          missingEnvVars: configCheck.missingEnvVars,
        },
      );
    }

    // 1. Discover endpoint & parameter names directly from live /gradio_api/info schema
    const { spaceUrl, endpointPath, schema } = await this.fetchGradioSchema();
    const requestPayload = buildGradioPayloadFromSchema(schema, req);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HF_GENERATION_TIMEOUT_MS);

    try {
      // 2. Submit single generation job (never retried blindly to avoid duplicate ZeroGPU runs)
      const submitRes = await fetch(`${spaceUrl}/gradio_api/call/v2/${endpointPath}`, {
        method: "POST",
        headers: this.buildHeaders({
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(requestPayload),
        signal: controller.signal,
      });

      const submitText = await submitRes.text().catch(() => "");
      if (!submitRes.ok) {
        const classified = classifyHuggingFaceErrorText(submitText, submitRes.status);
        throw new ImageProviderError(classified.message, {
          code: classified.code,
          httpStatus: classified.httpStatus,
          provider: this.id,
          state: classified.state,
          retryable: false,
        });
      }

      let eventId = "";
      try {
        const submitJson = JSON.parse(submitText);
        if (typeof submitJson?.event_id === "string") {
          eventId = submitJson.event_id.trim();
        }
      } catch {
        // handled below
      }

      if (!eventId) {
        throw new ImageProviderError(
          "Hugging Face Space did not return a valid Gradio event_id.",
          {
            code: "MALFORMED_GRADIO_RESPONSE",
            httpStatus: 502,
            provider: this.id,
            state: "error",
          },
        );
      }

      // 3. Poll Gradio SSE result stream for completion or error
      const pollRes = await fetch(`${spaceUrl}/gradio_api/call/${endpointPath}/${encodeURIComponent(eventId)}`, {
        method: "GET",
        headers: this.buildHeaders({
          Accept: "text/event-stream",
        }),
        signal: controller.signal,
        cache: "no-store",
      });

      if (!pollRes.ok) {
        const pollErrText = await pollRes.text().catch(() => "");
        const classified = classifyHuggingFaceErrorText(pollErrText, pollRes.status);
        throw new ImageProviderError(classified.message, {
          code: classified.code,
          httpStatus: classified.httpStatus,
          provider: this.id,
          state: classified.state,
        });
      }

      const sseOutcome = await readGradioSseStream(pollRes);
      if (sseOutcome.eventType === "error") {
        const rawErr =
          typeof sseOutcome.data === "string"
            ? sseOutcome.data
            : JSON.stringify(sseOutcome.data || "");
        const classified = classifyHuggingFaceErrorText(rawErr);
        throw new ImageProviderError(classified.message, {
          code: classified.code,
          httpStatus: classified.httpStatus,
          provider: this.id,
          state: classified.state,
        });
      }

      // 4. Parse Gradio output and download generated image server-side
      const outputRef = resolveGradioOutputReference(sseOutcome.data, spaceUrl);
      if (outputRef.dataUri) {
        const match = outputRef.dataUri.match(/^data:([^;]+);base64,(.+)$/);
        if (!match) {
          throw new ImageProviderError("Hugging Face Space returned a malformed image data URI.", {
            code: "MALFORMED_IMAGE_OUTPUT",
            httpStatus: 502,
            provider: this.id,
            state: "error",
          });
        }
        const mimeType = match[1] || "image/png";
        const imageBuffer = Buffer.from(match[2], "base64");
        return {
          url: outputRef.dataUri,
          imageBuffer,
          mimeType,
          aspectRatio: req.aspectRatio,
          prompt: req.prompt,
          style: req.visualStyle,
          isDemo: false,
          provider: this.displayName,
        };
      }

      if (!outputRef.downloadUrl) {
        throw new ImageProviderError(
          "Hugging Face Space completed without returning a downloadable image output.",
          {
            code: "EMPTY_IMAGE_OUTPUT",
            httpStatus: 502,
            provider: this.id,
            state: "error",
          },
        );
      }

      const downloadRes = await fetch(outputRef.downloadUrl, {
        method: "GET",
        headers: this.buildHeaders(),
        signal: controller.signal,
      });

      if (!downloadRes.ok) {
        const dlText = await downloadRes.text().catch(() => "");
        const classified = classifyHuggingFaceErrorText(dlText, downloadRes.status);
        throw new ImageProviderError(classified.message, {
          code: classified.code,
          httpStatus: classified.httpStatus,
          provider: this.id,
          state: classified.state,
        });
      }

      const bytes = Buffer.from(await downloadRes.arrayBuffer());
      if (bytes.length === 0) {
        throw new ImageProviderError("Downloaded generated image from Hugging Face Space was empty.", {
          code: "EMPTY_IMAGE_OUTPUT",
          httpStatus: 502,
          provider: this.id,
          state: "error",
        });
      }

      const contentType = (downloadRes.headers?.get?.("content-type") || "").split(";")[0].trim().toLowerCase();
      const mimeType = contentType.startsWith("image/")
        ? contentType
        : outputRef.downloadUrl.toLowerCase().endsWith(".webp")
        ? "image/webp"
        : outputRef.downloadUrl.toLowerCase().endsWith(".jpg") ||
          outputRef.downloadUrl.toLowerCase().endsWith(".jpeg")
        ? "image/jpeg"
        : "image/png";

      return {
        url: `data:${mimeType};base64,${bytes.toString("base64")}`,
        imageBuffer: bytes,
        mimeType,
        aspectRatio: req.aspectRatio,
        prompt: req.prompt,
        style: req.visualStyle,
        isDemo: false,
        provider: this.displayName,
      };
    } catch (err: any) {
      if (err instanceof ImageProviderError) throw err;
      if (err?.name === "AbortError") {
        throw new ImageProviderError(
          "Hugging Face ZeroGPU generation timed out while waiting in GPU queue or generating image. Please try again.",
          {
            code: "PROVIDER_TIMEOUT",
            httpStatus: 504,
            provider: this.id,
            state: "offline",
            retryable: false,
          },
        );
      }
      if (
        err instanceof TypeError ||
        /fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|network/i.test(err?.message || "")
      ) {
        throw new ImageProviderError(
          "Hugging Face Space is currently unreachable or restarting. Please try again shortly.",
          {
            code: "SPACE_UNAVAILABLE",
            httpStatus: 503,
            provider: this.id,
            state: "offline",
          },
        );
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }
}

const IMAGE_PROVIDER_REGISTRY: Record<string, () => ImageProviderAdapter> = {
  colab: () => new ColabStableDiffusionAdapter(),
  huggingface: () => new HuggingFaceSpaceImageAdapter(),
  openai: () => new OpenAIImageAdapter(),
};

export function resolveLiveImageProvider(rawProvider?: string): {
  providerKey: string;
  adapter: ImageProviderAdapter | null;
} {
  const providerKey = (rawProvider ?? process.env.AI_IMAGE_PROVIDER ?? "").toLowerCase().trim();
  if (!providerKey || providerKey === "demo") {
    return { providerKey: providerKey || "demo", adapter: null };
  }
  const factory = IMAGE_PROVIDER_REGISTRY[providerKey];
  return {
    providerKey,
    adapter: factory ? factory() : null,
  };
}

/**
 * Evaluates current image provider status safely for UI display & pre-flight checks.
 * Never returns API keys, tokens, or private tunnel URLs.
 */
export async function getImageProviderStatus(opts?: {
  mode?: "DEMO" | "LIVE";
  probeRemote?: boolean;
}): Promise<ImageProviderStatus> {
  const mode = opts?.mode || "LIVE";

  if (mode === "DEMO") {
    return {
      mode: "DEMO",
      provider: "demo",
      displayName: "Demo Creative Engine",
      shortLabel: "Demo Visual",
      configured: true,
      reachable: true,
      state: "demo",
      missingEnvVars: [],
      message: "Demo Mode: Zero API costs. Generates high-resolution commercial demo photography safely.",
    };
  }

  const { providerKey, adapter } = resolveLiveImageProvider();

  if (!providerKey || providerKey === "demo") {
    const colabVarsPresent = Boolean(
      process.env.COLAB_IMAGE_API_URL?.trim() || process.env.COLAB_IMAGE_API_TOKEN?.trim(),
    );
    const hfVarsPresent = Boolean(
      process.env.HF_SPACE_URL?.trim() || process.env.HF_TOKEN?.trim(),
    );
    const hint = hfVarsPresent
      ? "Hugging Face Space settings were detected on the server, but AI_IMAGE_PROVIDER is currently set to 'demo' or empty. Set AI_IMAGE_PROVIDER=huggingface in your server environment."
      : colabVarsPresent
      ? "Colab settings were detected on the server, but AI_IMAGE_PROVIDER is currently set to 'demo' or empty. Set AI_IMAGE_PROVIDER=colab in your server environment."
      : undefined;

    return {
      mode: "LIVE",
      provider: "unconfigured",
      displayName: "Live Image Provider Not Set",
      shortLabel: "Not Configured",
      configured: false,
      reachable: false,
      state: "missing_config",
      missingEnvVars: ["AI_IMAGE_PROVIDER"],
      message:
        "Live AI image generation requires AI_IMAGE_PROVIDER (for example 'huggingface', 'colab', or 'openai') configured in your server environment.",
      hint,
    };
  }

  if (!adapter) {
    return {
      mode: "LIVE",
      provider: providerKey,
      displayName: `Unsupported Provider (${providerKey})`,
      shortLabel: providerKey,
      configured: false,
      reachable: false,
      state: "unsupported",
      missingEnvVars: [],
      message: `Unsupported live AI image provider: '${providerKey}'. Supported providers are 'huggingface', 'colab', and 'openai'.`,
    };
  }

  const configCheck = adapter.validateConfig();
  if (!configCheck.configured) {
    return {
      mode: "LIVE",
      provider: adapter.id,
      displayName: adapter.displayName,
      shortLabel: adapter.shortLabel,
      configured: false,
      reachable: false,
      state: "missing_config",
      missingEnvVars: configCheck.missingEnvVars,
      message:
        configCheck.invalidReason ||
        `Missing required server configuration: ${configCheck.missingEnvVars.join(", ")}.`,
    };
  }

  if (opts?.probeRemote && adapter.checkConnectivity) {
    const probe = await adapter.checkConnectivity();
    return {
      mode: "LIVE",
      provider: adapter.id,
      displayName: adapter.displayName,
      shortLabel: adapter.shortLabel,
      configured: true,
      reachable: probe.reachable,
      state: probe.state,
      missingEnvVars: [],
      message: probe.message,
    };
  }

  return {
    mode: "LIVE",
    provider: adapter.id,
    displayName: adapter.displayName,
    shortLabel: adapter.shortLabel,
    configured: true,
    reachable: true,
    state: "ready",
    missingEnvVars: [],
    message: `${adapter.displayName} is configured and ready for live image generation.`,
  };
}
