import { NextResponse } from "next/server";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { generateImage } from "@/lib/ai";
import prisma from "@/lib/db/prisma";
import { uploadFile } from "@/lib/storage";

export async function POST(request: Request) {
  try {
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      prompt,
      visualStyle = "Photorealistic",
      aspectRatio = "1:1",
      overlayText,
    } = body;

    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return NextResponse.json(
        { error: "A valid prompt is required for image generation.", code: "INVALID_PROMPT" },
        { status: 400 }
      );
    }

    // Server-side authoritative mode derivation
    const wsData = await prisma.workspace.findUnique({
      where: { id: workspace.id },
      include: { businessProfile: true },
    });
    const isWorkspaceDemo = wsData?.demoMode ?? true;
    const mode = isWorkspaceDemo ? "DEMO" : (body.mode === "DEMO" ? "DEMO" : "LIVE");

    // Pre-flight check for live mode credentials
    if (mode === "LIVE") {
      const provider = (process.env.AI_IMAGE_PROVIDER || "").toLowerCase().trim();
      const apiKey = process.env.AI_IMAGE_API_KEY?.trim();
      if (!provider || provider === "demo" || !apiKey) {
        return NextResponse.json(
          {
            error:
              "Live AI image generation requires AI_IMAGE_API_KEY and AI_IMAGE_PROVIDER (e.g. 'openai') configured in your environment.",
            code: "AI_IMAGE_KEY_MISSING",
          },
          { status: 400 }
        );
      }
    }

    const businessName = wsData?.businessProfile?.businessName || wsData?.name || workspace.name;
    const industry = wsData?.businessProfile?.industry || "cafe";

    const result = await generateImage({
      prompt: prompt.trim(),
      businessName,
      businessCategory: industry,
      industry,
      visualStyle,
      aspectRatio,
      overlayText,
      mode,
    });

    // If imageBuffer was produced (Live generation), persist to storage
    let finalUrl = result.url;
    let storageKey: string | undefined = undefined;
    let sizeBytes = 250000;
    let mimeType = result.mimeType || "image/png";

    if (result.imageBuffer) {
      sizeBytes = result.imageBuffer.length;
      try {
        const ext = mimeType === "image/png" ? ".png" : ".jpg";
        const uploaded = await uploadFile(
          result.imageBuffer,
          `ai-gen-${Date.now()}${ext}`,
          mimeType
        );
        finalUrl = uploaded.url;
        storageKey = uploaded.storageKey;
        sizeBytes = uploaded.sizeBytes;
      } catch (uploadErr) {
        console.warn("Could not save generated image buffer to persistent storage:", uploadErr);
      }
    }

    // Persist to MediaAsset to ensure durability in user's library
    let mediaAsset;
    try {
      const ext = mimeType === "image/png" ? ".png" : ".jpg";
      mediaAsset = await prisma.mediaAsset.create({
        data: {
          workspaceId: workspace.id,
          filename: `ai-gen-${Date.now()}${ext}`,
          originalName: `ai-gen-${prompt.slice(0, 30).replace(/[^a-zA-Z0-9]/g, "-")}${ext}`,
          mimeType,
          sizeBytes,
          storageUrl: finalUrl,
          storageKey,
          tags: `${visualStyle}, AI Generated, ${aspectRatio}, ${mode}`,
          isDemo: result.isDemo,
          width: aspectRatio === "16:9" ? 1792 : 1024,
          height: aspectRatio === "9:16" ? 1792 : (aspectRatio === "4:5" ? 1280 : 1024),
        },
      });
    } catch (mediaErr) {
      console.warn("Could not create MediaAsset record for generated image:", mediaErr);
    }

    // Track usage
    try {
      const currentMonth = new Date().toISOString().slice(0, 7);
      await prisma.usageRecord.upsert({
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
      });
    } catch (usageErr) {
      console.warn("Failed to increment usage record:", usageErr);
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
    });
  } catch (err: any) {
    console.error("AI image generation error:", err);
    return NextResponse.json(
      { error: err.message || "Image generation failed", code: "IMAGE_GENERATION_FAILED" },
      { status: 400 }
    );
  }
}
