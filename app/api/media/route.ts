import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getCurrentUser, getCurrentWorkspaceLite } from "@/lib/auth/session";
import {
  computeBufferChecksum,
  deleteFile,
  normalizeMimeType,
  resolveActiveStorageProvider,
  uploadFile,
} from "@/lib/storage";

export async function GET(request: Request) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type"); // "image" | "video" | "all"
    const search = searchParams.get("search")?.trim();
    const status = searchParams.get("status")?.trim().toUpperCase();
    const rawLimit = Number(searchParams.get("limit") || 100);
    const take = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 100;

    const where: any = {
      workspaceId: workspace.id,
    };

    if (type === "image") {
      where.mimeType = { startsWith: "image/" };
    } else if (type === "video") {
      where.mimeType = { startsWith: "video/" };
    }

    if (status && status !== "ALL") {
      where.uploadStatus = status;
    }

    if (search) {
      where.OR = [
        { filename: { contains: search } },
        { originalName: { contains: search } },
        { tags: { contains: search } },
        { generationPrompt: { contains: search } },
      ];
    }

    const media = await prisma.mediaAsset.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
    });

    return NextResponse.json({ media });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch media" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const workspace = await getCurrentWorkspaceLite();
    if (!user || !workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const contentType = (request.headers.get("content-type") || "").toLowerCase();

    let buffer: Buffer | null = null;
    let originalName = `media-${Date.now()}.jpg`;
    let mimeType = "image/jpeg";
    let tags: string | null = null;
    let postId: string | undefined = undefined;
    let sourceType = "UPLOAD";
    let externalUrl: string | null = null;

    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => null);
      if (!body || typeof body.url !== "string" || !body.url.trim()) {
        return NextResponse.json({ error: "A valid media URL or file is required." }, { status: 400 });
      }
      const rawUrl = body.url.trim();
      tags = typeof body.tags === "string" ? body.tags : null;
      postId = typeof body.postId === "string" && body.postId.trim() ? body.postId.trim() : undefined;
      sourceType = typeof body.sourceType === "string" ? body.sourceType : "AI_IMAGE";
      originalName = typeof body.filename === "string" && body.filename.trim() ? body.filename.trim() : originalName;

      if (rawUrl.startsWith("data:")) {
        const match = rawUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (!match) {
          return NextResponse.json({ error: "Malformed base64 data URL." }, { status: 400 });
        }
        mimeType = normalizeMimeType(match[1], originalName) || "image/png";
        buffer = Buffer.from(match[2], "base64");
      } else {
        externalUrl = rawUrl;
        mimeType = normalizeMimeType(body.mimeType || "", originalName) || "image/jpeg";
      }
    } else {
      const formData = await request.formData();
      const file = formData.get("file") as File | null;
      tags = (formData.get("tags") as string | null) || null;
      const rawPostId = formData.get("postId") as string | null;
      postId = rawPostId && rawPostId.trim() ? rawPostId.trim() : undefined;
      const rawSource = formData.get("sourceType") as string | null;
      if (rawSource) sourceType = rawSource;

      if (!file) {
        return NextResponse.json({ error: "No file provided" }, { status: 400 });
      }

      originalName = file.name || originalName;
      mimeType = normalizeMimeType(file.type, originalName);
      const bytes = await file.arrayBuffer();
      buffer = Buffer.from(bytes);
    }

    if (postId) {
      const ownedPost = await prisma.post.findFirst({
        where: { id: postId, workspaceId: workspace.id },
        select: { id: true },
      });
      if (!ownedPost) {
        return NextResponse.json({ error: "Referenced post does not belong to this workspace." }, { status: 403 });
      }
    }

    // Handle external URL registration (e.g. demo photo or verified CDN asset)
    if (externalUrl && !buffer) {
      const asset = await prisma.mediaAsset.create({
        data: {
          workspaceId: workspace.id,
          uploadedById: user.id,
          filename: originalName,
          originalName,
          mimeType,
          sizeBytes: 0,
          storageUrl: externalUrl,
          storageProvider: "EXTERNAL_URL",
          uploadStatus: "READY",
          sourceType,
          tags: tags || undefined,
          isDemo: workspace.demoMode ?? false,
        },
      });
      return NextResponse.json({ success: true, asset });
    }

    if (!buffer) {
      return NextResponse.json({ error: "Media file buffer is empty." }, { status: 400 });
    }

    const activeProvider = resolveActiveStorageProvider();
    const checksum = computeBufferChecksum(buffer);

    // Avoid unnecessary duplicate uploads when the exact same file already exists cleanly in storage
    const existingDuplicate = await prisma.mediaAsset.findFirst({
      where: {
        workspaceId: workspace.id,
        checksum,
        uploadStatus: "READY",
        storageProvider: activeProvider,
      },
      orderBy: { createdAt: "desc" },
    });

    if (existingDuplicate && existingDuplicate.storageUrl) {
      return NextResponse.json({
        success: true,
        deduplicated: true,
        asset: existingDuplicate,
      });
    }

    const uploaded = await uploadFile(buffer, originalName, mimeType, {
      userId: user.id,
      workspaceId: workspace.id,
      postId,
      checksum,
    });

    let asset;
    try {
      asset = await prisma.mediaAsset.create({
        data: {
          workspaceId: workspace.id,
          uploadedById: user.id,
          filename: uploaded.filename,
          originalName,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          storageUrl: uploaded.url,
          storageKey: uploaded.storageKey,
          storageProvider: uploaded.storageProvider,
          storageBucket: uploaded.storageBucket,
          uploadStatus: "READY",
          uploadError: null,
          sourceType,
          checksum: uploaded.checksum,
          tags: tags || undefined,
        },
      });
    } catch (dbErr: any) {
      await deleteFile(uploaded.storageKey, uploaded.url, {
        storageProvider: uploaded.storageProvider,
        storageBucket: uploaded.storageBucket,
      });
      throw new Error(`Media uploaded to storage, but database record failed: ${dbErr?.message || "database error"}`);
    }

    return NextResponse.json({ success: true, asset });
  } catch (err: any) {
    console.error("[Media Upload] Error:", err?.message || err);
    const status = typeof err?.status === "number" && err.status >= 400 && err.status < 500
      ? err.status
      : err?.code === "SUPABASE_CONFIG_MISSING" || err?.code === "SUPABASE_CONFIG_INVALID"
      ? 503
      : 400;
    return NextResponse.json(
      {
        error: err?.message || "Upload failed",
        code: err?.code || "MEDIA_UPLOAD_FAILED",
      },
      { status },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const workspace = await getCurrentWorkspaceLite();
    if (!workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await request.json();
    if (typeof id !== "string" || !id.trim()) {
      return NextResponse.json({ error: "Media asset ID is required" }, { status: 400 });
    }

    const asset = await prisma.mediaAsset.findFirst({
      where: { id, workspaceId: workspace.id },
    });

    if (!asset) {
      return NextResponse.json({ error: "Asset not found" }, { status: 404 });
    }

    // Only delete object from backing storage if no other record in this workspace references the same key
    let sharedReferences = 0;
    if (asset.storageKey) {
      sharedReferences = await prisma.mediaAsset.count({
        where: {
          workspaceId: workspace.id,
          storageKey: asset.storageKey,
          id: { not: asset.id },
        },
      });
    }

    if (sharedReferences === 0) {
      await deleteFile(asset.storageKey || undefined, asset.storageUrl, {
        storageProvider: asset.storageProvider,
        storageBucket: asset.storageBucket,
      });
    }

    await prisma.mediaAsset.delete({ where: { id } });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to delete media asset" },
      { status: 500 },
    );
  }
}
