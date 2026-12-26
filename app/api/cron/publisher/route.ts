import { NextResponse } from "next/server";
import { getCurrentWorkspace } from "@/lib/auth/session";
import { processDueJobs } from "@/lib/scheduling/queue";
import { isAuthorizedPublisherRequest } from "@/lib/scheduling/auth";

async function runPublisher(request: Request) {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  let workspaceId: string | undefined;
  if (!isAuthorizedPublisherRequest(request)) {
    if (request.headers.has("authorization") && configuredSecret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const workspace = await getCurrentWorkspace();
    if (!workspace) {
      return NextResponse.json({
        error: configuredSecret
          ? "Unauthorized"
          : "Publisher cron is not configured. Set a CRON_SECRET of at least 32 characters.",
      }, { status: configuredSecret ? 401 : 503 });
    }
    // Dashboard-triggered runs are restricted to the signed-in workspace.
    workspaceId = workspace.id;
  }

  try {
    const outcome = await processDueJobs(workspaceId);
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...outcome,
    });
  } catch (err: any) {
    console.error("Cron publisher error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to process due jobs" },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return runPublisher(request);
}

export async function POST(request: Request) {
  return runPublisher(request);
}
