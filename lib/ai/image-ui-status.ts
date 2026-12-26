import type { ImageProviderStatus } from "./image-providers";

export interface ImageStudioPresentation {
  badgeLabel: string;
  badgeVariant: "demo" | "ready" | "warning" | "error";
  infoMessage: string;
  generateButtonLabel: string;
  generatingLabel: string;
  canGenerate: boolean;
  showSwitchToDemo: boolean;
  showRecheck: boolean;
}

/**
 * Computes consistent UI badges, status messages, and button states for AI Image Studio.
 * Keeps Colab-specific messaging hidden when another provider (e.g., OpenAI) is selected.
 */
export function buildImageStudioPresentation(params: {
  isDemoMode: boolean;
  status: ImageProviderStatus | null;
  statusLoading?: boolean;
  lastError?: string | null;
  generationPhase?: "waiting" | "acquired" | null;
}): ImageStudioPresentation {
  const { isDemoMode, status, statusLoading, lastError, generationPhase } = params;

  if (isDemoMode) {
    return {
      badgeLabel: "Demo Creative Engine Active",
      badgeVariant: "demo",
      infoMessage:
        "Demo Mode: Zero API costs. Generates high-resolution commercial demo photography safely.",
      generateButtonLabel: "Generate Demo Visual",
      generatingLabel: "Rendering Curated Visual...",
      canGenerate: true,
      showSwitchToDemo: false,
      showRecheck: false,
    };
  }

  if (statusLoading && !status) {
    return {
      badgeLabel: "Checking Live Provider...",
      badgeVariant: "warning",
      infoMessage: "Checking configured live image provider status on the server...",
      generateButtonLabel: "Generate Live AI Image",
      generatingLabel: "Generating Live AI Image...",
      canGenerate: true,
      showSwitchToDemo: false,
      showRecheck: false,
    };
  }

  if (!status) {
    return {
      badgeLabel: "Live Mode Active",
      badgeVariant: "warning",
      infoMessage: "Live AI image generation uses the active server-configured image provider.",
      generateButtonLabel: "Generate Live AI Image",
      generatingLabel: "Generating Live AI Image...",
      canGenerate: true,
      showSwitchToDemo: Boolean(lastError),
      showRecheck: true,
    };
  }

  if (status.state === "ready") {
    const hfWaitingText =
      generationPhase === "acquired"
        ? "GPU acquired · Generating image on Hugging Face ZeroGPU..."
        : generationPhase === "waiting"
        ? "Waiting for GPU · Requesting Hugging Face ZeroGPU slice..."
        : null;

    return {
      badgeLabel: `Live Mode Active (${status.displayName})`,
      badgeVariant: "ready",
      infoMessage:
        hfWaitingText ||
        (status.provider === "huggingface"
          ? `Connected / available (${status.displayName}). ZeroGPU allocates on demand during generation and uploads to Supabase Storage.`
          : `Live AI Image Generation available (${status.displayName}). Generated images upload automatically to Supabase Storage.`),
      generateButtonLabel: "Generate Live AI Image",
      generatingLabel:
        status.provider === "huggingface"
          ? generationPhase === "acquired"
            ? "GPU Acquired · Generating..."
            : "Waiting for GPU..."
          : `Generating with ${status.shortLabel}...`,
      canGenerate: true,
      showSwitchToDemo: Boolean(lastError),
      showRecheck: status.provider === "colab" || status.provider === "huggingface",
    };
  }

  if (status.state === "quota_exhausted") {
    return {
      badgeLabel: `${status.shortLabel} Quota Exhausted`,
      badgeVariant: "error",
      infoMessage: status.message,
      generateButtonLabel: "Generate Live AI Image",
      generatingLabel: `Waiting for ${status.shortLabel}...`,
      canGenerate: false,
      showSwitchToDemo: true,
      showRecheck: true,
    };
  }

  if (status.state === "offline" || status.state === "error") {
    return {
      badgeLabel:
        status.state === "error"
          ? `${status.shortLabel} Error`
          : status.provider === "huggingface"
          ? "Space Unavailable"
          : `${status.shortLabel} Offline`,
      badgeVariant: "error",
      infoMessage: status.message,
      generateButtonLabel: "Generate Live AI Image",
      generatingLabel: `Connecting to ${status.shortLabel}...`,
      canGenerate: false,
      showSwitchToDemo: true,
      showRecheck: true,
    };
  }

  if (status.state === "invalid_auth") {
    return {
      badgeLabel: `${status.shortLabel} Auth Error`,
      badgeVariant: "error",
      infoMessage: status.message,
      generateButtonLabel: "Generate Live AI Image",
      generatingLabel: `Generating with ${status.shortLabel}...`,
      canGenerate: false,
      showSwitchToDemo: true,
      showRecheck: true,
    };
  }

  // missing_config or unsupported
  const missingDetail =
    status.missingEnvVars.length > 0
      ? `Missing server setting(s): ${status.missingEnvVars.join(", ")}.`
      : "";
  const combinedMessage = [status.message, status.hint, missingDetail]
    .filter(Boolean)
    .join(" ");

  return {
    badgeLabel:
      status.provider === "unconfigured"
        ? "Live Provider Not Configured"
        : `${status.shortLabel} Needs Setup`,
    badgeVariant: "warning",
    infoMessage: combinedMessage,
    generateButtonLabel: "Generate Live AI Image",
    generatingLabel: "Generating Live AI Image...",
    canGenerate: false,
    showSwitchToDemo: true,
    showRecheck: true,
  };
}
