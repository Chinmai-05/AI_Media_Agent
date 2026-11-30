export interface AIContentRequest {
  businessName?: string;
  businessDescription?: string;
  industry?: string;
  topic: string;
  objective?: string;
  targetAudience?: string;
  platforms: string[]; // e.g. ["INSTAGRAM", "LINKEDIN", "X"]
  contentType: string; // e.g. "Promotional post", "Product announcement", etc.
  tone?: string;
  language?: string;
  captionLength?: "short" | "medium" | "long";
  keywords?: string[];
  hashtags?: string[];
  callToAction?: string;
  offerDetails?: string;
  brandRules?: {
    prohibitedPhrases?: string;
    preferredHashtags?: string;
    writingStyle?: string;
  };
  mode?: string; // "DEMO" | "LIVE"
}

export interface PlatformVariantOutput {
  platform: string;
  caption: string;
  hashtags: string[];
  characterCount: number;
  hook: string;
  callToAction: string;
}

export interface AIContentResponse {
  headline: string;
  hook: string;
  mainMessage: string;
  callToAction: string;
  hashtags: string[];
  imagePrompt: string;
  suggestedPostingTime: string;
  platformVariants: PlatformVariantOutput[];
  isDemo: boolean;
  provider: string;
  model: string;
}

export interface AIImageRequest {
  prompt: string;
  businessName?: string;
  businessCategory?: string;
  industry?: string;
  topic?: string;
  visualStyle: string;
  aspectRatio: "1:1" | "4:5" | "16:9" | "9:16";
  brandColors?: string[];
  overlayText?: string;
  destinationPlatform?: string;
  mode?: string;
}

export interface AIImageResponse {
  url: string;
  aspectRatio: string;
  prompt: string;
  style: string;
  isDemo: boolean;
  provider: string;
  attribution?: string;
  imageBuffer?: Buffer;
  mimeType?: string;
}

// Curated high quality stock imagery for realistic demo mode across categories
const DEMO_IMAGE_COLLECTIONS: Record<string, string[]> = {
  cafe: [
    "https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=1200&q=80",
  ],
  food: [
    "https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1540420773420-3366772f4999?auto=format&fit=crop&w=1200&q=80",
  ],
  ecommerce: [
    "https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1200&q=80",
  ],
  technology: [
    "https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1531403009284-440f080d1e12?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80",
  ],
  agency: [
    "https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1531482615713-2afd69097998?auto=format&fit=crop&w=1200&q=80",
  ],
  general: [
    "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1557804506-669a67965ba0?auto=format&fit=crop&w=1200&q=80",
  ],
};

/**
 * Robust JSON extraction helper that strips code fences and handles pre/postamble text.
 */
export function cleanAndParseJson(text: string): any {
  if (!text || typeof text !== "string") {
    throw new Error("Empty response received from AI provider.");
  }
  let cleaned = text.trim();
  if (cleaned.startsWith("```json")) {
    cleaned = cleaned.replace(/^```json\s*/i, "").replace(/```\s*$/i, "");
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```\s*/, "").replace(/```\s*$/i, "");
  }
  cleaned = cleaned.trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Fallback: extract substring between first '{' and last '}'
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      const extracted = cleaned.substring(start, end + 1);
      return JSON.parse(extracted);
    }
    throw new Error("Failed to parse AI provider response as valid JSON.");
  }
}

export interface WorkspaceAIContext {
  name?: string;
  demoMode?: boolean;
  businessProfile?: {
    businessName?: string;
    description?: string;
    industry?: string;
    targetAudience?: string;
  } | null;
  brandKit?: {
    brandTone?: string;
    prohibitedPhrases?: string;
    preferredHashtags?: string;
    writingStyle?: string;
  } | null;
}

/**
 * Resolves AI campaign parameters by merging request body with workspace business profile and brand kit defaults.
 * Precedence: request body > workspace profile > default/empty.
 */
export function resolveWorkspaceAIParams(
  body: Partial<AIContentRequest> & { mode?: string },
  wsData?: WorkspaceAIContext | null
): AIContentRequest {
  const isWorkspaceDemo = wsData?.demoMode ?? true;
  const effectiveMode = isWorkspaceDemo
    ? "DEMO"
    : body.mode === "DEMO"
    ? "DEMO"
    : "LIVE";

  const businessName =
    (body.businessName && String(body.businessName).trim()) ||
    wsData?.businessProfile?.businessName ||
    wsData?.name ||
    "Our Business";

  const businessDescription =
    (body.businessDescription && String(body.businessDescription).trim()) ||
    wsData?.businessProfile?.description ||
    undefined;

  const industry =
    (body.industry && String(body.industry).trim()) ||
    wsData?.businessProfile?.industry ||
    "General";

  const targetAudience =
    (body.targetAudience && String(body.targetAudience).trim()) ||
    wsData?.businessProfile?.targetAudience ||
    "General Audience";

  const tone =
    (body.tone && String(body.tone).trim()) ||
    wsData?.brandKit?.brandTone ||
    "Friendly, modern, energetic";

  const brandRules = {
    prohibitedPhrases: wsData?.brandKit?.prohibitedPhrases || undefined,
    preferredHashtags: wsData?.brandKit?.preferredHashtags || undefined,
    writingStyle: wsData?.brandKit?.writingStyle || undefined,
  };

  const platforms = Array.isArray(body.platforms) && body.platforms.length > 0
    ? body.platforms
    : ["INSTAGRAM", "LINKEDIN", "X"];

  return {
    ...body,
    topic: (body.topic || "").trim().slice(0, 500),
    contentType: body.contentType || "Promotional post",
    businessName,
    businessDescription,
    industry,
    targetAudience,
    tone,
    brandRules,
    platforms,
    mode: effectiveMode,
  };
}

/**
 * Builds structured campaign prompt ensuring platform constraints are respected.
 */
export function buildCampaignPrompt(req: AIContentRequest): string {
  const platforms = req.platforms?.length ? req.platforms : ["INSTAGRAM", "LINKEDIN", "X"];
  const business = req.businessName || "Our Business";

  return `You are a world-class social media strategist, brand architect, and copywriter for Social.ai.
Generate a structured, high-converting multi-platform social media campaign strictly as valid JSON.

Business Context:
- Business Name: ${business}
${req.businessDescription ? `- Business Description: ${req.businessDescription}` : ""}
- Industry: ${req.industry || "General"}
- Target Audience: ${req.targetAudience || "General"}
- Brand Voice Tone: ${req.tone || "Friendly, modern, energetic"}
${req.brandRules?.writingStyle ? `- Writing Style: ${req.brandRules.writingStyle}` : ""}
${req.brandRules?.prohibitedPhrases ? `- Prohibited Words/Phrases: ${req.brandRules.prohibitedPhrases}` : ""}
${req.brandRules?.preferredHashtags ? `- Preferred Hashtags: ${req.brandRules.preferredHashtags}` : ""}

Campaign Parameters:
- Campaign Topic: ${req.topic}
- Content Type: ${req.contentType || "Promotional post"}
- Primary Objective: ${req.objective || "Engagement & Growth"}
- Call to Action (CTA): ${req.callToAction || "Visit our website or link in bio"}
${req.offerDetails ? `- Offer Details / Incentive: ${req.offerDetails}` : ""}
${req.keywords?.length ? `- Keywords to Include: ${req.keywords.join(", ")}` : ""}

Channel Constraints & Rules:
${platforms
  .map((p) => {
    switch (p.toUpperCase()) {
      case "X":
        return "- X (Twitter): Short, punchy hook, concise body, STRICT MAXIMUM 280 characters total (including hashtags and spaces).";
      case "INSTAGRAM":
        return "- INSTAGRAM: Engaging scroll-stopping hook, well-spaced paragraphs, rich visual context, relevant hashtags, clear CTA (maximum 2200 characters).";
      case "LINKEDIN":
        return "- LINKEDIN: Professional perspective, thought leadership or business lesson hook, structured bullet points, clear value-add and professional CTA (maximum 3000 characters).";
      case "FACEBOOK":
        return "- FACEBOOK: Community-focused, conversational, friendly question to drive comments, clear CTA (maximum 2000 characters).";
      case "PINTEREST":
        return "- PINTEREST: Inspiring idea, actionable description, keyword-rich (maximum 500 characters).";
      default:
        return `- ${p}: Tailored copy appropriate for the platform.`;
    }
  })
  .join("\n")}

Respond strictly with valid JSON with the following structure (do NOT include markdown code fences, backticks, or explanation):
{
  "headline": "Punchy campaign headline",
  "hook": "Primary scroll-stopping hook",
  "mainMessage": "Core campaign narrative",
  "callToAction": "Direct action step",
  "hashtags": ["#tag1", "#tag2", "#tag3"],
  "imagePrompt": "Detailed visual prompt for generating a matching high-resolution commercial photograph",
  "suggestedPostingTime": "Best day and time to post, e.g. Tomorrow at 10:30 AM",
  "platformVariants": [
    ${platforms
      .map(
        (p) => `{
      "platform": "${p.toUpperCase()}",
      "hook": "Platform-specific hook",
      "caption": "Complete ready-to-post caption including hook, body, and CTA",
      "hashtags": ["#tag1", "#tag2"],
      "characterCount": 150,
      "callToAction": "Platform-specific CTA"
    }`
      )
      .join(",\n    ")}
  ]
}`;
}

/**
 * Normalizes raw LLM output into a strict AIContentResponse adhering to platform limits.
 */
function normalizeAIContentOutput(
  raw: any,
  req: AIContentRequest,
  provider: string,
  model: string
): AIContentResponse {
  const headline = String(raw.headline || `Campaign: ${req.topic}`);
  const hook = String(raw.hook || raw.headline || "Discover something new today!");
  const mainMessage = String(raw.mainMessage || hook);
  const callToAction = String(raw.callToAction || req.callToAction || "Learn more today!");
  const hashtags = Array.isArray(raw.hashtags)
    ? raw.hashtags.map((h: any) => (String(h).startsWith("#") ? String(h) : `#${h}`))
    : ["#SocialAI", "#Trending"];
  const imagePrompt = String(
    raw.imagePrompt || `Professional commercial photograph representing ${req.topic}`
  );
  const suggestedPostingTime = String(
    raw.suggestedPostingTime || "Tomorrow at 10:30 AM (Peak Audience Time)"
  );

  const requestedPlatforms = req.platforms?.length ? req.platforms : ["INSTAGRAM", "LINKEDIN", "X"];
  const rawVariants: any[] = Array.isArray(raw.platformVariants) ? raw.platformVariants : [];

  const platformVariants: PlatformVariantOutput[] = requestedPlatforms.map((plat) => {
    const normPlat = plat.toUpperCase();
    const found = rawVariants.find((v) => String(v.platform).toUpperCase() === normPlat);

    let caption = found?.caption || `${hook}\n\n${mainMessage}\n\n${callToAction}`;
    let vHook = found?.hook || hook;
    let vCta = found?.callToAction || callToAction;
    let vHashtags = Array.isArray(found?.hashtags)
      ? found.hashtags.map((h: any) => (String(h).startsWith("#") ? String(h) : `#${h}`))
      : hashtags;

    // Platform-specific character length safety
    if (normPlat === "X" && caption.length > 280) {
      const tagStr = vHashtags.slice(0, 2).join(" ");
      const maxBodyLen = 275 - tagStr.length;
      if (maxBodyLen > 50) {
        caption = `${caption.slice(0, maxBodyLen).trim()}... ${tagStr}`;
      } else {
        caption = caption.slice(0, 280);
      }
    } else if (normPlat === "INSTAGRAM" && caption.length > 2200) {
      caption = caption.slice(0, 2197) + "...";
    } else if (normPlat === "LINKEDIN" && caption.length > 3000) {
      caption = caption.slice(0, 2997) + "...";
    }

    return {
      platform: normPlat,
      hook: vHook,
      caption,
      hashtags: vHashtags,
      characterCount: caption.length,
      callToAction: vCta,
    };
  });

  return {
    headline,
    hook,
    mainMessage,
    callToAction,
    hashtags,
    imagePrompt,
    suggestedPostingTime,
    platformVariants,
    isDemo: false,
    provider,
    model,
  };
}

export async function generateContent(
  req: AIContentRequest
): Promise<AIContentResponse> {
  const mode = req.mode || "DEMO";

  if (mode === "LIVE") {
    const provider = (process.env.AI_TEXT_PROVIDER || "").toLowerCase().trim();
    const apiKey = process.env.AI_TEXT_API_KEY?.trim();

    if (!provider || provider === "demo" || !apiKey) {
      throw new Error(
        "Live AI generation requires AI_TEXT_API_KEY and AI_TEXT_PROVIDER (e.g. 'gemini' or 'openai') configured in server environment."
      );
    }

    if (provider === "gemini") {
      return await generateGeminiContent(req, apiKey);
    }

    if (provider === "openai") {
      return await generateOpenAIContent(req, apiKey);
    }

    throw new Error(
      `Unsupported live AI text provider: '${provider}'. Supported providers are 'gemini' and 'openai'.`
    );
  }

  // Realistic Demo AI Content Generation Engine
  // Never calls paid external AI APIs in Demo mode
  return generateDemoContent(req);
}

function generateDemoContent(req: AIContentRequest): AIContentResponse {
  const business = req.businessName || "Demo Business";
  const topic = req.topic || "Demo Campaign Topic";
  const tone = req.tone || "Friendly, modern, and energetic";
  const audience = req.targetAudience || "Students and young professionals";
  const platforms = req.platforms?.length ? req.platforms : ["INSTAGRAM", "LINKEDIN", "X"];

  const headline = `Experience the Craft at ${business}: ${topic}`;
  const hook = `Ever wondered what happens when artisanal passion meets your morning routine? ☕✨`;
  const mainMessage = `At ${business}, we believe every sip tells a story. Whether you need an energetic kickstart for deep work or a cozy corner to connect with friends, our new ${topic} is crafted specifically for ${audience}. Made fresh with ethically sourced beans and roasted to perfection.`;
  const callToAction = req.callToAction || `Visit us today or tap the link in bio to explore our secret menu!`;

  const commonHashtags = [
    `#${business.replace(/[^a-zA-Z0-9]/g, "")}`,
    "#ArtisanCraft",
    "#WeekendVibes",
    "#LocalFavorites",
    "#CommunityFirst",
  ];
  if (req.hashtags?.length) {
    commonHashtags.push(...req.hashtags);
  }

  const platformVariants: PlatformVariantOutput[] = platforms.map((plat) => {
    switch (plat.toUpperCase()) {
      case "INSTAGRAM":
        return {
          platform: "INSTAGRAM",
          hook: `✨ Stop scrolling — your caffeine upgrade has arrived at ${business}!`,
          caption: `✨ Stop scrolling — your caffeine upgrade has arrived!\n\n${mainMessage}\n\n📍 Drop by our Bengaluru cafe or tap the link in our bio for today's special pour!\n\nWhat’s your go-to weekend order? Let us know in the comments below! 👇`,
          hashtags: [...commonHashtags, "#InstaCoffee", "#CafeLife", "#BengaluruEats", "#CoffeeCulture"],
          characterCount: 380,
          callToAction: "Tap link in bio",
        };
      case "X":
        return {
          platform: "X",
          hook: `Fresh brew alert from ${business}.`,
          caption: `Fresh brew alert! ☕\n\n${topic} is now officially pouring at ${business}. Built for ${audience} who take their coffee seriously.\n\nDrop in today or order via link below. What's in your cup? 👇`,
          hashtags: commonHashtags.slice(0, 3),
          characterCount: 215,
          callToAction: "Visit link below",
        };
      case "LINKEDIN":
        return {
          platform: "LINKEDIN",
          hook: `Building community through quality and craft: Lessons from ${business}.`,
          caption: `Building community through quality and craft: Lessons from ${business}.\n\nWhen we conceptualized "${topic}", our objective wasn't just another offering — it was creating a third space for ${audience} to recharge, innovate, and connect.\n\nGreat work requires great fuel. Here is to mindful productivity and sustainable local craftsmanship.\n\n${callToAction}`,
          hashtags: ["#Entrepreneurship", "#CommunityBuilding", "#LocalBusiness", "#WorkplaceWellness"],
          characterCount: 460,
          callToAction: "Connect and visit us",
        };
      case "FACEBOOK":
        return {
          platform: "FACEBOOK",
          hook: `Looking for your new favorite weekend hangout? ${business} has you covered!`,
          caption: `Looking for your new favorite hangout? ${business} has you covered!\n\n${mainMessage}\n\nTag a friend who can't survive without their daily brew! ☕❤️\n\n${callToAction}`,
          hashtags: commonHashtags.slice(0, 4),
          characterCount: 340,
          callToAction: "Learn More",
        };
      case "PINTEREST":
        return {
          platform: "PINTEREST",
          hook: `Aesthetic cafe vibes and artisanal coffee guide at ${business}`,
          caption: `Aesthetic cafe vibes and artisanal coffee guide.\n\n${mainMessage}\n\nSave this pin for your next cafe hopping tour in the city!`,
          hashtags: ["#CafeAesthetics", "#CoffeeInspo", "#FoodieFinds", "#CoffeeGuide"],
          characterCount: 220,
          callToAction: "Save Pin",
        };
      default:
        return {
          platform: plat,
          hook,
          caption: `${hook}\n\n${mainMessage}\n\n${callToAction}`,
          hashtags: commonHashtags,
          characterCount: 320,
          callToAction,
        };
    }
  });

  return {
    headline,
    hook,
    mainMessage,
    callToAction,
    hashtags: commonHashtags,
    imagePrompt: `A warm, beautifully lit commercial food photograph of ${topic} inside ${business}, natural morning sunlight streaming across a wooden table with latte art, shallow depth of field, 8k resolution, cinematic lighting`,
    suggestedPostingTime: "Tomorrow at 10:30 AM (Peak Audience Active Time)",
    platformVariants,
    isDemo: true,
    provider: "Social.ai-SmartEngine-Demo",
    model: "Social.ai-SmartEngine-v1",
  };
}

export async function generateGeminiContent(
  req: AIContentRequest,
  apiKey: string
): Promise<AIContentResponse> {
  const model = process.env.AI_TEXT_MODEL || "gemini-3.8-flash";
  const prompt = buildCampaignPrompt(req);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.7,
            maxOutputTokens: 8192,
          },
        }),
      }
    );

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error("Invalid or unauthorized Gemini API key. Please check your AI_TEXT_API_KEY.");
      }
      if (res.status === 429) {
        throw new Error("Gemini API rate limit exceeded or quota exhausted. Please try again shortly.");
      }
      const errorBody = await res.json().catch(() => ({}));
      throw new Error(
        errorBody.error?.message || `Gemini API request failed with status ${res.status}.`
      );
    }

    const data = await res.json();
    const candidate = data?.candidates?.[0];
    if (!candidate || !candidate.content?.parts?.[0]?.text) {
      throw new Error("Gemini API returned an empty generation response.");
    }

    const text = candidate.content.parts[0].text;
    const parsed = cleanAndParseJson(text);

    return normalizeAIContentOutput(parsed, req, "Google Gemini", model);
  } catch (err: any) {
    if (err.name === "AbortError") {
      throw new Error("Gemini generation request timed out after 25 seconds. Please try again.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function generateOpenAIContent(
  req: AIContentRequest,
  apiKey: string
): Promise<AIContentResponse> {
  const model = process.env.AI_TEXT_MODEL || "gpt-4o-mini";
  const prompt = buildCampaignPrompt(req);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content:
              "You are an elite social media director and copywriter for Social.ai. Output strictly valid JSON.",
          },
          {
            role: "user",
            content: prompt,
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0.7,
      }),
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error("Invalid or unauthorized OpenAI API key. Please check your AI_TEXT_API_KEY.");
      }
      if (res.status === 429) {
        throw new Error("OpenAI API rate limit or quota exceeded. Please try again shortly.");
      }
      const errorBody = await res.json().catch(() => ({}));
      throw new Error(
        errorBody.error?.message || `OpenAI API request failed with status ${res.status}.`
      );
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("OpenAI API returned an empty generation response.");
    }

    const parsed = cleanAndParseJson(content);
    return normalizeAIContentOutput(parsed, req, "OpenAI", model);
  } catch (err: any) {
    if (err.name === "AbortError") {
      throw new Error("OpenAI generation request timed out after 25 seconds. Please try again.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateImage(
  req: AIImageRequest
): Promise<AIImageResponse> {
  const mode = req.mode || "DEMO";

  if (!req.prompt || !req.prompt.trim()) {
    throw new Error("A valid prompt is required for image generation.");
  }

  if (mode === "LIVE") {
    const provider = (process.env.AI_IMAGE_PROVIDER || "").toLowerCase().trim();
    const apiKey = process.env.AI_IMAGE_API_KEY?.trim();

    if (!provider || provider === "demo" || !apiKey) {
      throw new Error(
        "Live AI image generation requires AI_IMAGE_API_KEY and AI_IMAGE_PROVIDER (e.g. 'openai') configured in environment."
      );
    }

    if (provider === "openai") {
      const model = process.env.AI_IMAGE_MODEL || "dall-e-3";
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
            throw new Error("Invalid or unauthorized OpenAI API key. Please check your AI_IMAGE_API_KEY.");
          }
          if (res.status === 429) {
            throw new Error("OpenAI API rate limit or quota exceeded for image generation. Please try again shortly.");
          }
          const errorData = await res.json().catch(() => ({}));
          throw new Error(
            errorData.error?.message || `OpenAI DALL-E error: ${res.statusText}`
          );
        }

        const data = await res.json();
        const item = data.data?.[0];
        if (!item) {
          throw new Error("OpenAI returned an empty image generation response.");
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
          provider: `OpenAI ${model.toUpperCase()}`,
          imageBuffer: buffer,
          mimeType,
        };
      } catch (err: any) {
        if (err.name === "AbortError") {
          throw new Error("OpenAI image generation request timed out after 60 seconds. Please try again.");
        }
        throw err;
      } finally {
        clearTimeout(timeout);
      }
    }

    throw new Error(`Unsupported live AI image provider: '${provider}'. Supported provider is 'openai'.`);
  }

  // Realistic Demo Image Provider using curated high-res photo assets
  // Never calls paid live image providers in Demo mode
  const category = (req.businessCategory || "cafe").toLowerCase();
  const pool = DEMO_IMAGE_COLLECTIONS[category] || DEMO_IMAGE_COLLECTIONS.cafe;
  const selectedUrl = pool[Math.floor(Math.random() * pool.length)];

  return {
    url: selectedUrl,
    aspectRatio: req.aspectRatio,
    prompt: req.prompt,
    style: req.visualStyle,
    isDemo: true,
    provider: "Social.ai-CreativeCanvas-Demo",
    attribution: "Demo Mode Asset (Unsplash Social Commercial License)",
  };
}
