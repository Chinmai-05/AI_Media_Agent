export interface PlatformValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  characterCount: number;
  maxCharacters: number;
}

export const PLATFORM_LIMITS = {
  INSTAGRAM: {
    maxCharacters: 2200,
    mediaRequired: true,
    supportedMediaTypes: ["image/jpeg", "image/png", "video/mp4"],
    label: "Instagram",
    color: "#E1306C",
  },
  FACEBOOK: {
    maxCharacters: 63206,
    mediaRequired: false,
    supportedMediaTypes: ["image/jpeg", "image/png", "video/mp4"],
    label: "Facebook",
    color: "#1877F2",
  },
  LINKEDIN: {
    maxCharacters: 3000,
    mediaRequired: false,
    supportedMediaTypes: ["image/jpeg", "image/png", "video/mp4", "application/pdf"],
    label: "LinkedIn",
    color: "#0A66C2",
  },
  X: {
    maxCharacters: 280,
    mediaRequired: false,
    supportedMediaTypes: ["image/jpeg", "image/png", "video/mp4"],
    label: "X (Twitter)",
    color: "#000000",
  },
  PINTEREST: {
    maxCharacters: 500,
    mediaRequired: true,
    supportedMediaTypes: ["image/jpeg", "image/png"],
    label: "Pinterest",
    color: "#E60023",
  },
  YOUTUBE: {
    maxCharacters: 5000,
    mediaRequired: true,
    supportedMediaTypes: ["video/mp4", "video/quicktime"],
    label: "YouTube",
    color: "#FF0000",
  },
  TELEGRAM: {
    maxCharacters: 4096,
    mediaRequired: false,
    supportedMediaTypes: ["image/jpeg", "image/png"],
    label: "Telegram",
    color: "#229ED9",
  },
} as const;

export function validatePostForPlatform(
  platform: string,
  caption: string,
  mediaUrls: string[] = [],
): PlatformValidationResult {
  const normPlatform = platform.toUpperCase() as keyof typeof PLATFORM_LIMITS;
  const baseConfig = PLATFORM_LIMITS[normPlatform] || {
    maxCharacters: 2000,
    mediaRequired: false,
  };
  const config =
    normPlatform === "TELEGRAM" && mediaUrls.length > 0
      ? { ...baseConfig, maxCharacters: 1024 }
      : baseConfig;

  const errors: string[] = [];
  const warnings: string[] = [];
  const charCount = caption ? caption.length : 0;

  if (charCount > config.maxCharacters) {
    errors.push(
      normPlatform === "TELEGRAM" && mediaUrls.length > 0
        ? `Telegram photo caption exceeds maximum limit of 1024 characters (currently ${charCount}).`
        : `Caption exceeds ${normPlatform} maximum limit of ${config.maxCharacters} characters (currently ${charCount}).`,
    );
  }

  if (config.mediaRequired && mediaUrls.length === 0) {
    errors.push(`${normPlatform} requires at least one image or video attachment.`);
  }

  if (normPlatform === "X" && charCount > 240 && charCount <= 280) {
    warnings.push("Approaching the 280-character limit on X.");
  }

  if (normPlatform === "INSTAGRAM" && mediaUrls.length > 10) {
    errors.push("Instagram carousels support a maximum of 10 media items.");
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    characterCount: charCount,
    maxCharacters: config.maxCharacters,
  };
}
