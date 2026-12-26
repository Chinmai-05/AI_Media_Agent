import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildVideoScriptPrompt, generateVideoScript } from "@/lib/ai";
import { addScriptScene, applyRegeneratedSection, removeScriptScene, reorderScriptScene, updateScriptScene } from "@/lib/ai/video-script-editor";
import { createDefaultMotionProject } from "@/lib/ai/motion-graphics";

const brief = {
  topic: "New reusable bottle", purpose: "product showcase", audience: "Commuters", platform: "INSTAGRAM_REELS",
  durationSeconds: 30, tone: "cinematic", language: "English", callToAction: "Shop the collection",
  brandDetails: "Ocean Loop, recycled steel", keywords: ["sustainable", "hydration"], instructions: "Show the lid close-up",
};
const script = {
  videoTitle: "Hydration, reimagined", hook: "Meet your new daily essential", scenes: [
    { sceneNumber: 1, startSeconds: 0, endSeconds: 5, durationSeconds: 5, visualDirection: "Bottle on a desk", cameraDirection: "Slow push-in", dialogue: "Meet the bottle built for your commute.", onScreenText: "Made for everyday", transition: "Cut" },
  ], completeVoiceOver: "Meet the bottle built for your commute.", callToAction: "Shop the collection", caption: "A better bottle for every day.", hashtags: ["#Reusable", "#Hydration"],
};

describe("video script generation", () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...originalEnv, AI_TEXT_PROVIDER: "gemini", AI_TEXT_MODEL: "gemini-3.8-flash", AI_TEXT_API_KEY: "test-only" }; });
  afterEach(() => { process.env = originalEnv; vi.restoreAllMocks(); });

  it("uses the configured provider/model and returns every editable script section", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(script) }] } }] }), { status: 200 }));
    const generated = await generateVideoScript(brief);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(generated).toMatchObject({ provider: "Google Gemini", model: "gemini-3.8-flash", script });
    const prompt = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)).contents[0].parts[0].text;
    expect(prompt).toContain("product showcase"); expect(prompt).toContain("30 seconds"); expect(prompt).toContain("Ocean Loop");
  });

  it("uses OpenRouter for editable video scripts and regeneration requests", async () => {
    process.env.AI_TEXT_PROVIDER = "openrouter";
    process.env.AI_TEXT_MODEL = "minimax/minimax-m3.1-flash:free";
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(script) } }] }), { status: 200 }));
    const generated = await generateVideoScript({ ...brief, regenerate: { section: "scene 1 dialogue", sceneIndex: 0, currentScript: script } });
    expect(fetchSpy.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/chat/completions");
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-only" });
    expect(JSON.parse(String(init.body))).toMatchObject({ model: "minimax/minimax-m3.1-flash:free", response_format: { type: "json_object" }, max_tokens: 8192 });
    expect(generated).toMatchObject({ provider: "OpenRouter", model: "minimax/minimax-m3.1-flash:free", script });
  });

  it("uses Groq for editable scripts and keeps its output compatible with motion graphics planning", async () => {
    process.env.AI_TEXT_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "groq-test-only";
    process.env.GROQ_MODEL = "openai/gpt-oss-20b";
    delete process.env.AI_TEXT_API_KEY;
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(script) }, finish_reason: "stop" }],
    }), { status: 200 }));
    const generated = await generateVideoScript(brief);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(String(init.body));
    expect(fetchSpy.mock.calls[0][0]).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(init.headers).toMatchObject({ Authorization: "Bearer groq-test-only" });
    expect(body).toMatchObject({ model: "openai/gpt-oss-20b", response_format: { type: "json_object" }, max_completion_tokens: 8192, stream: false });
    expect(generated).toMatchObject({ provider: "Groq", model: "openai/gpt-oss-20b", script });
    expect(createDefaultMotionProject(generated.script, brief.durationSeconds).settings.selectedSceneNumbers).toEqual([1]);
  });

  it("rejects incomplete provider output rather than filling it with sample content", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ videoTitle: "Only a title" }) }] } }] }), { status: 200 }));
    await expect(generateVideoScript(brief)).rejects.toMatchObject({ code: "INVALID_PROVIDER_RESPONSE" });
  });

  it("refuses to silently use demo mode or a different provider", async () => {
    process.env.AI_TEXT_PROVIDER = "demo";
    await expect(generateVideoScript(brief)).rejects.toThrow(/requires a configured live text provider/);
    process.env.AI_TEXT_PROVIDER = "custom-provider";
    await expect(generateVideoScript(brief)).rejects.toThrow(/will not switch providers automatically/);
  });

  it("builds a section-regeneration prompt with current script context", () => {
    const prompt = buildVideoScriptPrompt({ ...brief, regenerate: { section: "scene 1 dialogue", sceneIndex: 0, currentScript: script } });
    expect(prompt).toContain("regenerate only this section: scene 1 dialogue");
    expect(prompt).toContain("Hydration, reimagined");
  });
});

describe("video script scene editor operations", () => {
  const base = script as any;
  const withTwo = addScriptScene(base);
  it("edits scene fields and adds a timed scene", () => {
    expect(withTwo.scenes).toHaveLength(2);
    expect(withTwo.scenes[1]).toMatchObject({ startSeconds: 5, endSeconds: 10, durationSeconds: 5 });
    expect(updateScriptScene(withTwo, 0, "visualDirection", "Updated visual").scenes[0].visualDirection).toBe("Updated visual");
  });
  it("reorders and renumbers scenes, and removes a scene", () => {
    const moved = reorderScriptScene(withTwo, 1, -1);
    expect(moved.scenes.map((scene: any) => scene.sceneNumber)).toEqual([1, 2]);
    expect(moved.scenes[0].visualDirection).toBe("");
    expect(removeScriptScene(moved, 1).scenes).toHaveLength(1);
    expect(removeScriptScene(base, 0).scenes).toHaveLength(1);
  });
  it("regenerates one selected scene field without replacing user edits elsewhere", () => {
    const current = { ...withTwo, videoTitle: "My edited title", scenes: withTwo.scenes.map((scene: any, i: number) => i === 0 ? { ...scene, dialogue: "My changed line" } : scene) };
    const generated = { ...script, videoTitle: "Provider title", scenes: [{ ...script.scenes[0], dialogue: "New AI line", visualDirection: "New visual" }] } as any;
    const result = applyRegeneratedSection(current, generated, "dialogue", 0);
    expect(result.videoTitle).toBe("My edited title");
    expect(result.scenes[0].dialogue).toBe("New AI line");
    expect(result.scenes[0].visualDirection).toBe(current.scenes[0].visualDirection);
    expect(result.scenes[1]).toEqual(current.scenes[1]);
  });
});
