import { NextResponse } from "next/server";
import { getCurrentUser, getCurrentWorkspace, getCurrentWorkspaceLite } from "@/lib/auth/session";
import { generateImage } from "@/lib/ai";
import {
  ImageProviderError,
  getImageProviderStatus,
} from "@/lib/ai/image-providers";
import prisma from "@/lib/db/prisma";
import { computeBufferChecksum, deleteFile, uploadFile } from "@/lib/storage";

function extensionForImageMime(mimeType?: string): string {
  const normalized = (mimeType || "").toLowerCase().split(";")[0].trim();
  if (normalized === "image/png") return ".png";
  if (normalized === "image/webp") return ".webp";
  return ".jpg";
}

function resolveImageDimensions(aspectRatio: string, provider: string): { width: number; height: number } {
  const isOpenAI = provider.toLowerCase().includes("openai");
  if (isOpenAI) {
    if (aspectRatio === "16:9") return { width: 1792, height: 1024 };
    if (aspectRatio === "9:16" || aspectRatio === "4:5") return { width: 1024, height: 1792 };
    return { width: 1024, height: 1024 };
  }
  if (aspectRatio === "16:9") return { width: 672, height: 384 };
  if (aspectRatio === "9:16") return { width: 384, height: 672 };
  if (aspectRatio === "4:5") return { width: 448, height: 560 };
  return { width: 512, height: 512 };
}

export async function GET(request: Request) {
  try {
    const [user, workspace] = await Promise.all([getCurrentUser(), getCurrentWorkspaceLite()]);
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const requestedMode = (searchParams.get("mode") || "").toUpperCase();
    const isWorkspaceDemo = workspace.demoMode ?? true;
    const mode = isWorkspaceDemo ? "DEMO" : requestedMode === "DEMO" ? "DEMO" : "LIVE";
    const probe = searchParams.get("probe") !== "0";

    const status = await getImageProviderStatus({
      mode,
      probeRemote: mode === "LIVE" && probe,
    });

    return NextResponse.json(status);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to inspect image provider status" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const [user, workspace] = await Promise.all([getCurrentUser(), getCurrentWorkspace()]);
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      prompt,
      visualStyle = "Photorealistic",
      aspectRatio = "1:1",
      overlayText,
      negativePrompt,
      numInferenceSteps = 25,
      seed,
      postId,
    } = body;

    if (!Number.isInteger(numInferenceSteps) || numInferenceSteps < 10 || numInferenceSteps > 40) {
      return NextResponse.json({ error: "Inference steps must be between 10 and 40.", code: "INVALID_SETTINGS" }, { status: 400 });
    }
    if (seed !== undefined && seed !== null && (!Number.isInteger(seed) || seed < 0 || seed > 2147483647)) {
      return NextResponse.json({ error: "Seed must be a positive 32-bit integer.", code: "INVALID_SETTINGS" }, { status: 400 });
    }

    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return NextResponse.json(
        { error: "A valid prompt is required for image generation.", code: "INVALID_PROMPT" },
        { status: 400 },
      );
    }

    // workspace already includes businessProfile from getCurrentWorkspace
    const isWorkspaceDemo = workspace.demoMode ?? true;
    const mode = isWorkspaceDemo ? "DEMO" : (body.mode === "DEMO" ? "DEMO" : "LIVE");

    // Pre-flight check for live mode provider configuration and connectivity
    if (mode === "LIVE") {
      const configuredProvider = (process.env.AI_IMAGE_PROVIDER || "").toLowerCase().trim();
      const status = await getImageProviderStatus({
        mode: "LIVE",
        // Hugging Face adapter reads /gradio_api/info directly during generate(), avoiding duplicate Space calls
        probeRemote: configuredProvider !== "huggingface",
      });

      if (!status.configured) {
        return NextResponse.json(
          {
            error: status.hint ? `${status.message} ${status.hint}` : status.message,
            code:
              status.provider === "huggingface"
                ? "HF_CONFIG_MISSING"
                : status.provider === "colab"
                ? "COLAB_CONFIG_MISSING"
                : "AI_IMAGE_KEY_MISSING",
            provider: status.provider,
            state: status.state,
            missingEnvVars: status.missingEnvVars,
          },
          { status: 400 },
        );
      }

      if (!status.reachable) {
        const httpStatus =
          status.state === "invalid_auth"
            ? 401
            : status.state === "quota_exhausted"
            ? 429
            : status.state === "error"
            ? 502
            : 503;
        return NextResponse.json(
          {
            error: status.message,
            code:
              status.state === "invalid_auth"
                ? "INVALID_PROVIDER_AUTH"
                : status.state === "quota_exhausted"
                ? "ZEROGPU_QUOTA_EXCEEDED"
                : status.state === "error"
                ? "GENERATION_FAILED"
                : "PROVIDER_OFFLINE",
            provider: status.provider,
            state: status.state,
          },
          { status: httpStatus },
        );
      }
    }

    const businessName = workspace.businessProfile?.businessName || workspace.name;
    const industry = workspace.businessProfile?.industry || "cafe";

    const result = await generateImage({
      prompt: prompt.trim(),
      businessName,
      businessCategory: industry,
      industry,
      visualStyle,
      aspectRatio,
      overlayText,
      negativePrompt,
      numInferenceSteps,
      seed,
      mode,
    });

    // If imageBuffer was produced (Live generation), persist to active storage (Supabase Storage in live setup)
    let finalUrl = result.url;
    let filename = `ai-gen-${Date.now()}${extensionForImageMime(result.mimeType)}`;
    let storageKey: string | undefined = undefined;
    let storageProvider: string = result.isDemo ? "EXTERNAL_URL" : "LOCAL";
    let storageBucket: string | undefined = undefined;
    let checksum: string | undefined = undefined;
    let sizeBytes = 250000;
    let mimeType = result.mimeType || "image/png";

    if (result.imageBuffer) {
      sizeBytes = result.imageBuffer.length;
      checksum = computeBufferChecksum(result.imageBuffer);
      try {
        const ext = extensionForImageMime(mimeType);
        const uploaded = await uploadFile(
          result.imageBuffer,
          `ai-gen-${Date.now()}${ext}`,
          mimeType,
          {
            userId: user.id,
            workspaceId: workspace.id,
            postId: typeof postId === "string" && postId.trim() ? postId.trim() : undefined,
            checksum,
          },
        );
        finalUrl = uploaded.url;
        filename = uploaded.filename;
        storageKey = uploaded.storageKey;
        storageProvider = uploaded.storageProvider;
        storageBucket = uploaded.storageBucket;
        sizeBytes = uploaded.sizeBytes;
        mimeType = uploaded.mimeType;
      } catch (uploadErr) {
        throw new Error(
          `Generated image could not be uploaded to storage: ${uploadErr instanceof Error ? uploadErr.message : "storage error"}`,
        );
      }
    } else if (!result.isDemo) {
      throw new Error("The image provider returned no image data; nothing was saved.");
    }

    const dims = resolveImageDimensions(aspectRatio, result.provider);

    // Persist to MediaAsset and update UsageRecord in parallel
    let mediaAsset;
    try {
      const ext = extensionForImageMime(mimeType);
      const currentMonth = new Date().toISOString().slice(0, 7);
      const [createdAsset] = await Promise.all([
        prisma.mediaAsset.create({
          data: {
            workspaceId: workspace.id,
            uploadedById: user.id,
            filename,
            originalName: `ai-gen-${prompt.slice(0, 30).replace(/[^a-zA-Z0-9]/g, "-")}${ext}`,
            mimeType,
            sizeBytes,
            storageUrl: finalUrl,
            storageKey,
            storageProvider,
            storageBucket,
            uploadStatus: "READY",
            uploadError: null,
            sourceType: "AI_IMAGE",
            checksum,
            tags: `${visualStyle}, AI Generated, ${aspectRatio}, ${mode}`,
            generationPrompt: prompt.trim(),
            negativePrompt: negativePrompt || null,
            generationSettings: JSON.stringify({ aspectRatio, numInferenceSteps, visualStyle }),
            modelName: result.provider,
            generatedAt: new Date(),
            seed: seed ?? null,
            isDemo: result.isDemo,
            width: dims.width,
            height: dims.height,
          },
        }),
        prisma.usageRecord
          .upsert({
            where: {
              workspaceId_month: {
                workspaceId: workspace.id,
                month: currentMonth,
              },
            },
            create: {
              workspaceId: workspace.id,
              month: currentMonth,
              aiImageGenerations: 1,
            },
            update: {
              aiImageGenerations: { increment: 1 },
            },
          })
          .catch((usageErr) => {
            console.warn("Failed to increment usage record:", usageErr);
          }),
      ]);
      mediaAsset = createdAsset;
    } catch (mediaErr) {
      if (storageKey) {
        await deleteFile(storageKey, finalUrl, { storageProvider, storageBucket });
      }
      throw new Error(
        `Generated image was uploaded but its media record could not be saved: ${mediaErr instanceof Error ? mediaErr.message : "database error"}`,
      );
    }

    return NextResponse.json({
      url: finalUrl,
      aspectRatio: result.aspectRatio,
      prompt: result.prompt,
      style: result.style,
      isDemo: result.isDemo,
      provider: result.provider,
      attribution: result.attribution,
      mode,
      mediaAssetId: mediaAsset?.id,
      storageProvider,
      uploadStatus: "READY",
    });
  } catch (err: any) {
    console.error("AI image generation error:", err);
    if (err instanceof ImageProviderError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          provider: err.provider,
          state: err.state,
          missingEnvVars: err.missingEnvVars,
        },
        { status: err.httpStatus },
      );
    }
    return NextResponse.json(
      { error: err.message || "Image generation failed", code: "IMAGE_GENERATION_FAILED" },
      { status: 400 },
    );
  }
}
