import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCampaignPrompt, generateContent } from "@/lib/ai";

const request = {
  topic: "Spring launch promotion", contentType: "Promotional post", objective: "Increase signups",
  targetAudience: "Local founders", tone: "Warm and direct", callToAction: "Register today",
  platforms: ["INSTAGRAM", "LINKEDIN"], mode: "LIVE",
};
const validGeminiResponse = {
  candidates: [{ content: { parts: [{ text: JSON.stringify({
    headline: "Spring launch", hook: "Build something new", mainMessage: "Join our spring launch.",
    callToAction: "Register today", hashtags: ["#Launch"], imagePrompt: "A spring event",
    suggestedPostingTime: "Friday morning", platformVariants: [
      { platform: "INSTAGRAM", hook: "Build something new", caption: "Join our spring launch. Register today", hashtags: ["#Launch"], characterCount: 40, callToAction: "Register today" },
      { platform: "LINKEDIN", hook: "Build something new", caption: "Join our spring launch. Register today", hashtags: ["#Launch"], characterCount: 40, callToAction: "Register today" },
    ],
  }) }] } }],
};
const validOpenRouterCampaign = {
  headline: "Spring launch", hook: "Build something new", mainMessage: "Join us.", callToAction: "Register today",
  hashtags: ["#Launch"], imagePrompt: "Spring event", suggestedPostingTime: "Friday",
  platformVariants: [
    { platform: "INSTAGRAM", hook: "Build", caption: "Join us.", hashtags: ["#Launch"], characterCount: 8, callToAction: "Register today" },
    { platform: "LINKEDIN", hook: "Build", caption: "Join us.", hashtags: ["#Launch"], characterCount: 8, callToAction: "Register today" },
  ],
};
const openRouterOk = (content: unknown, completion: Record<string, unknown> = {}) => new Response(JSON.stringify({
  choices: [{ message: { role: "assistant", content, ...completion }, finish_reason: "stop" }],
  usage: { completion_tokens: 160, completion_tokens_details: { reasoning_tokens: 0 } },
}), { status: 200 });

describe("text provider resilience", () => {
  const originalEnv = process.env;
  beforeEach(() => {
    process.env = { ...originalEnv, AI_TEXT_PROVIDER: "gemini", AI_TEXT_MODEL: "gemini-3.8-flash", AI_TEXT_API_KEY: "test-key" };
  });
  afterEach(() => { process.env = originalEnv; vi.restoreAllMocks(); });

  it("retries a temporary Gemini 503 and returns the structured campaign", async () => {
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Temporary overload", status: "UNAVAILABLE" } }), { status: 503, headers: { "Retry-After": "0" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(validGeminiResponse), { status: 200 }));
    const result = await generateContent(request);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(result.platformVariants.map((variant) => variant.platform)).toEqual(["INSTAGRAM", "LINKEDIN"]);
    expect(result.callToAction).toBe("Register today");
    expect(fetchSpy.mock.calls[0][0]).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
  });

  it("selects OpenRouter and sends the configured model and structured campaign request", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    process.env.AI_TEXT_MODEL = "minimax/minimax-m3.1-flash:free";
    const campaign = validOpenRouterCampaign;
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(openRouterOk(JSON.stringify(campaign)));
    const result = await generateContent(request);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(String(init.body));
    expect(fetchSpy.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-key" });
    expect(body).toMatchObject({ model: "minimax/minimax-m3.1-flash:free", response_format: { type: "json_object" }, temperature: 0.7 });
    expect(body.stream).toBe(false);
    expect(body.messages[1].content).toContain("Local founders");
    expect(result).toMatchObject({ provider: "OpenRouter", model: "minimax/minimax-m3.1-flash:free", callToAction: "Register today" });
    expect(result.platformVariants.map((variant) => variant.platform)).toEqual(["INSTAGRAM", "LINKEDIN"]);
  });

  it("uses Groq with its server-only key, configured model, and JSON completion settings", async () => {
    process.env.AI_TEXT_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "groq-test-key";
    process.env.GROQ_MODEL = "openai/gpt-oss-20b-test-override";
    delete process.env.AI_TEXT_API_KEY;
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(validOpenRouterCampaign) }, finish_reason: "stop" }],
    }), { status: 200 }));

    const result = await generateContent(request);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(String(init.body));
    expect(fetchSpy.mock.calls[0][0]).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(init.headers).toMatchObject({ Authorization: "Bearer groq-test-key" });
    expect(body).toMatchObject({ model: "openai/gpt-oss-20b-test-override", response_format: { type: "json_object" }, temperature: 0.7, max_completion_tokens: 8192, stream: false });
    expect(body.messages[1].content).toContain("Local founders");
    expect(result).toMatchObject({ provider: "Groq", model: "openai/gpt-oss-20b-test-override", callToAction: "Register today" });
  });

  it("uses the currently supported Groq default when GROQ_MODEL is not set", async () => {
    process.env.AI_TEXT_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "groq-test-key";
    delete process.env.GROQ_MODEL;
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(validOpenRouterCampaign) }, finish_reason: "stop" }],
    }), { status: 200 }));
    const result = await generateContent(request);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)).model).toBe("openai/gpt-oss-20b");
    expect(result.provider).toBe("Groq");
  });

  it("requires GROQ_API_KEY and does not substitute another provider key", async () => {
    process.env.AI_TEXT_PROVIDER = "groq";
    process.env.AI_TEXT_API_KEY = "other-provider-key";
    delete process.env.GROQ_API_KEY;
    const fetchSpy = vi.spyOn(global, "fetch");
    await expect(generateContent(request)).rejects.toThrow(/requires GROQ_API_KEY/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not retry Groq authentication errors or fall back to another provider", async () => {
    process.env.AI_TEXT_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "groq-test-key";
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Invalid API key" } }), { status: 401 }));
    await expect(generateContent(request)).rejects.toThrow(/Invalid or unauthorized Groq API key.*GROQ_API_KEY/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe("https://api.groq.com/openai/v1/chat/completions");
  });

  it("retries a transient Groq rate limit and does not retry malformed model JSON", async () => {
    process.env.AI_TEXT_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "groq-test-key";
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Rate limit reached" } }), { status: 429, headers: { "Retry-After": "0" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validOpenRouterCampaign) } }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: "not valid JSON" } }] }), { status: 200 }));
    expect((await generateContent(request)).provider).toBe("Groq");
    await expect(generateContent(request)).rejects.toMatchObject({ code: "INVALID_PROVIDER_RESPONSE" });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("retries a transient Groq network failure within the shared attempt limit", async () => {
    process.env.AI_TEXT_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "groq-test-key";
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockRejectedValueOnce(new TypeError("connection reset"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validOpenRouterCampaign) } }] }), { status: 200 }));
    expect((await generateContent(request)).provider).toBe("Groq");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("does not retry OpenRouter authentication errors", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Invalid API key" } }), { status: 401 }));
    process.env.AI_TEXT_PROVIDER = "openrouter";
    await expect(generateContent(request)).rejects.toThrow(/Invalid or unauthorized OpenRouter API key/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("retries a temporary OpenRouter 503 and then returns campaign content", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const campaign = { headline: "Spring", hook: "Hook", mainMessage: "Message", callToAction: "Register today", hashtags: [], imagePrompt: "Image", suggestedPostingTime: "Friday", platformVariants: [] };
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Temporary overload" } }), { status: 503, headers: { "Retry-After": "0" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(campaign) } }] }), { status: 200 }));
    const result = await generateContent(request);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(result.provider).toBe("OpenRouter");
  });

  it("honors a transient OpenRouter 429 retry without treating it as exhausted quota", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const campaign = { headline: "Spring", hook: "Hook", mainMessage: "Message", callToAction: "Register today", hashtags: [], imagePrompt: "Image", suggestedPostingTime: "Friday", platformVariants: [] };
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Too many requests" } }), { status: 429, headers: { "Retry-After": "0" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(campaign) } }] }), { status: 200 }));
    const result = await generateContent(request);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(result.provider).toBe("OpenRouter");
  });

  it("reports an unavailable OpenRouter model without retrying", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Model not found" } }), { status: 404 }));
    await expect(generateContent(request)).rejects.toThrow(/could not find or access model .*Verify AI_TEXT_MODEL/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("accepts OpenRouter string and array-based text content", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(openRouterOk(JSON.stringify(validOpenRouterCampaign)))
      .mockResolvedValueOnce(openRouterOk([
        { type: "text", text: JSON.stringify(validOpenRouterCampaign).slice(0, 80) },
        { type: "text", text: JSON.stringify(validOpenRouterCampaign).slice(80) },
      ]));
    expect((await generateContent(request)).headline).toBe("Spring launch");
    expect((await generateContent(request)).headline).toBe("Spring launch");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("returns actionable output-limit diagnostics and does not retry exhausted reasoning", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({
      choices: [{ message: { content: null, reasoning: "internal reasoning omitted" }, finish_reason: "length", native_finish_reason: "max_tokens" }],
      usage: { completion_tokens: 8192, completion_tokens_details: { reasoning_tokens: 8192 } },
    }), { status: 200 }));
    await expect(generateContent(request)).rejects.toMatchObject({
      code: "OUTPUT_TOKEN_LIMIT", retryable: false, attempts: 1,
      message: expect.stringMatching(/reasoning consumed the output budget.*finish_reason=length.*reasoning_present=true/),
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("distinguishes null content and retries a transient empty response before success", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: null }, finish_reason: null }] }), { status: 200 }))
      .mockResolvedValueOnce(openRouterOk(JSON.stringify(validOpenRouterCampaign)));
    expect((await generateContent(request)).headline).toBe("Spring launch");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("stops after bounded retries for persistent empty responses", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const empty = () => new Response(JSON.stringify({ choices: [{ message: { content: null }, finish_reason: "error" }] }), { status: 200 });
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty());
    await expect(generateContent(request)).rejects.toMatchObject({ code: "EMPTY_PROVIDER_RESPONSE", retryable: true, attempts: 3 });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("distinguishes HTTP-200 provider errors and malformed JSON", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 400, message: "Invalid generation request", metadata: { provider_name: "MiniMax" } } }), { status: 200 }))
      .mockResolvedValueOnce(new Response("not-json", { status: 200 }));
    await expect(generateContent(request)).rejects.toMatchObject({ code: "PROVIDER_RESPONSE_ERROR", retryable: false });
    await expect(generateContent(request)).rejects.toMatchObject({ code: "MALFORMED_PROVIDER_JSON", retryable: false });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("diagnoses malformed raw HTTP bodies safely without retrying", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const secretishBody = '{ "error": "gateway failed", "prompt": "private campaign details"';
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(secretishBody, {
      status: 200, headers: { "Content-Type": "application/json; charset=utf-8" },
    }));
    let caught: any;
    try { await generateContent(request); } catch (error) { caught = error; }
    expect(caught).toMatchObject({
      code: "MALFORMED_PROVIDER_JSON", status: 200, attempts: 1,
      message: expect.stringMatching(/stage=raw_http_body.*Content-Type=application\/json.*body_empty=false.*body_format=json-like.*attempt=1\/3/),
    });
    expect(caught.message).not.toContain("private campaign details");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("distinguishes an HTML gateway response and an unexpected SSE response", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response("<!doctype html><html><body>private diagnostic</body></html>", {
        status: 200, headers: { "Content-Type": "text/html" },
      }))
      .mockResolvedValueOnce(new Response("event: message\ndata: private generated text\n\n", {
        status: 200, headers: { "Content-Type": "text/event-stream" },
      }));
    await expect(generateContent(request)).rejects.toMatchObject({ code: "UNEXPECTED_PROVIDER_CONTENT_TYPE", status: 200 });
    await expect(generateContent(request)).rejects.toMatchObject({ code: "UNEXPECTED_STREAM_RESPONSE", status: 200 });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("reports an empty successful HTTP body separately", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response("", { status: 200 }));
    await expect(generateContent(request)).rejects.toMatchObject({
      code: "EMPTY_HTTP_RESPONSE", status: 200, attempts: 1,
      message: expect.stringMatching(/body_empty=true.*body_format=empty/),
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("does not retry exhausted quota errors", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "Quota exceeded for this project", status: "RESOURCE_EXHAUSTED" } }), { status: 429 })
    );
    await expect(generateContent(request)).rejects.toMatchObject({
      name: "AIProviderError", status: 429, code: "QUOTA_EXHAUSTED", retryable: false, attempts: 1,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("stops after three total attempts for a persistent retryable 5xx", async () => {
    const overloaded = () => new Response(JSON.stringify({ error: { message: "Service unavailable", status: "UNAVAILABLE" } }), { status: 503, headers: { "Retry-After": "0" } });
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(overloaded()).mockResolvedValueOnce(overloaded()).mockResolvedValueOnce(overloaded());
    await expect(generateContent(request)).rejects.toMatchObject({ status: 503, code: "PROVIDER_UNAVAILABLE", retryable: true, attempts: 3 });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("includes campaign goal, voice, audience, CTA, content type and selected platforms in the provider prompt", () => {
    const prompt = buildCampaignPrompt(request);
    expect(prompt).toContain("Spring launch promotion");
    expect(prompt).toContain("Promotional post");
    expect(prompt).toContain("Warm and direct");
    expect(prompt).toContain("Local founders");
    expect(prompt).toContain("Increase signups");
    expect(prompt).toContain("Register today");
    expect(prompt).toContain('"platform": "INSTAGRAM"');
    expect(prompt).toContain('"platform": "LINKEDIN"');
  });
});
