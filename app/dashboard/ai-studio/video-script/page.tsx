"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Copy, FileVideo, Loader2, Plus, RefreshCw, Save, Trash2, Wand2 } from "lucide-react";
import { useDemoMode } from "@/components/demo-mode-context";
import { addScriptScene, applyRegeneratedSection, removeScriptScene, reorderScriptScene, updateScriptScene } from "@/lib/ai/video-script-editor";
import { MotionGraphicsStudio } from "@/components/video-script/motion-graphics-studio";
import { createDefaultMotionProject, type MotionGraphicsProject } from "@/lib/ai/motion-graphics";

type Scene = { sceneNumber: number; startSeconds: number; endSeconds: number; durationSeconds: number; visualDirection: string; cameraDirection: string; dialogue: string; onScreenText: string; transition: string };
type Script = { videoTitle: string; hook: string; scenes: Scene[]; completeVoiceOver: string; callToAction: string; caption: string; hashtags: string[] };
type Brief = { topic: string; purpose: string; audience: string; platform: string; durationSeconds: number; tone: string; language: string; callToAction: string; brandDetails: string; keywords: string; instructions: string };
type Draft = { id: string; title: string; platform: string; durationSeconds: number; language: string; tone: string; topic: string; brief: Partial<Brief> & { motionGraphicsProject?: MotionGraphicsProject }; script: Script; updatedAt: string };

const initialBrief: Brief = { topic: "", purpose: "promotional", audience: "", platform: "INSTAGRAM_REELS", durationSeconds: 30, tone: "persuasive", language: "English", callToAction: "Follow for more", brandDetails: "", keywords: "", instructions: "" };
const fieldClass = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary";
const labelClass = "mb-1 block text-xs font-semibold text-muted-foreground";

function formatScript(script: Script) {
  return `${script.videoTitle}\n\nHOOK\n${script.hook}\n\n${script.scenes.map((scene) => `SCENE ${scene.sceneNumber} · ${scene.startSeconds}s–${scene.endSeconds}s (${scene.durationSeconds}s)\nVisual: ${scene.visualDirection}\nCamera: ${scene.cameraDirection}\nDialogue: ${scene.dialogue}\nOn-screen text: ${scene.onScreenText}\nTransition: ${scene.transition}`).join("\n\n")}\n\nCOMPLETE VOICE-OVER\n${script.completeVoiceOver}\n\nCALL TO ACTION\n${script.callToAction}\n\nCAPTION\n${script.caption}\n\nHASHTAGS\n${script.hashtags.join(" ")}`;
}

export default function VideoScriptGeneratorPage() {
  const { isDemoMode } = useDemoMode();
  const [brief, setBrief] = useState(initialBrief);
  const [script, setScript] = useState<Script | null>(null);
  const [motionProject, setMotionProject] = useState<MotionGraphicsProject | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [providerName, setProviderName] = useState("");

  const briefForApi = useMemo(() => ({ ...brief, keywords: brief.keywords.split(",").map((item) => item.trim()).filter(Boolean) }), [brief]);
  const loadDrafts = useCallback(async () => {
    const response = await fetch("/api/video-scripts");
    if (response.ok) setDrafts((await response.json()).drafts || []);
  }, []);
  useEffect(() => { void loadDrafts(); }, [loadDrafts]);

  const updateBrief = (key: keyof Brief, value: string | number) => setBrief((current) => ({ ...current, [key]: value }));
  const generate = async () => {
    setError(""); setNotice(""); setLoading(true);
    try {
      const response = await fetch("/api/ai/video-script/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(briefForApi) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Video script generation failed.");
      setScript(data.script); setDraftId(null); setIdempotencyKey(crypto.randomUUID()); setProviderName(`${data.provider} · ${data.model}`);
      setMotionProject(createDefaultMotionProject(data.script, brief.durationSeconds));
      setNotice("Script generated. Edit any section, then save it as a draft.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Video script generation failed."); }
    finally { setLoading(false); }
  };

  const save = async () => {
    if (!script) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(draftId ? `/api/video-scripts/${draftId}` : "/api/video-scripts", {
        method: draftId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draftId ? { script, brief: { ...briefForApi, motionGraphicsProject: motionProject } } : { ...briefForApi, script, motionGraphicsProject: motionProject, idempotencyKey }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save this script.");
      setDraftId(data.draft.id); setScript(data.draft.script); setIdempotencyKey(data.draft.idempotencyKey || idempotencyKey);
      setNotice(data.reused ? "This draft was already saved; the existing draft is open." : "Video script draft saved.");
      await loadDrafts();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this script."); }
    finally { setSaving(false); }
  };

  const openDraft = async (id: string) => {
    setError(""); setNotice("");
    const response = await fetch(`/api/video-scripts/${id}`); const data = await response.json();
    if (!response.ok) { setError(data.error || "Could not load draft."); return; }
    const draft: Draft = data.draft;
    setDraftId(draft.id); setScript(draft.script); setIdempotencyKey(draft.id);
    setMotionProject(draft.brief.motionGraphicsProject || createDefaultMotionProject(draft.script, draft.durationSeconds));
    setBrief((current) => ({ ...current, ...draft.brief, keywords: Array.isArray(draft.brief.keywords) ? (draft.brief.keywords as unknown as string[]).join(", ") : "", topic: draft.topic, platform: draft.platform, durationSeconds: draft.durationSeconds, language: draft.language, tone: draft.tone, callToAction: draft.script.callToAction }));
    setNotice(`Editing saved draft: ${draft.title}`);
  };

  const removeDraft = async (id: string) => {
    if (!window.confirm("Delete this video script draft? This cannot be undone.")) return;
    const response = await fetch(`/api/video-scripts/${id}`, { method: "DELETE" }); const data = await response.json();
    if (!response.ok) { setError(data.error || "Could not delete draft."); return; }
    if (draftId === id) { setDraftId(null); setScript(null); setMotionProject(null); }
    await loadDrafts(); setNotice("Draft deleted.");
  };

  const regenerateSection = async (section: string, sceneIndex?: number) => {
    if (!script) return;
    const key = sceneIndex === undefined ? section : `scene-${sceneIndex}-${section}`;
    setRegenerating(key); setError(""); setNotice("");
    try {
      const response = await fetch("/api/ai/video-script/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...briefForApi, regenerate: { section: sceneIndex === undefined ? section : `scene ${sceneIndex + 1} ${section}`, sceneIndex, currentScript: script } }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not regenerate this section.");
      const next: Script = data.script;
      setScript((current) => {
        if (!current) return next;
        return applyRegeneratedSection(current, next, section as keyof Script | keyof Scene, sceneIndex);
      });
      setProviderName(`${data.provider} · ${data.model}`); setNotice(`Regenerated ${section}; your other edits were kept.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not regenerate this section."); }
    finally { setRegenerating(null); }
  };

  const updateScript = <K extends keyof Script>(key: K, value: Script[K]) => setScript((current) => current ? { ...current, [key]: value } : current);
  const updateScene = (index: number, key: keyof Scene, value: string | number) => setScript((current) => current ? updateScriptScene(current, index, key, value) : current);
  const reorderScene = (index: number, direction: -1 | 1) => {
    if (!script) return;
    const target = index + direction;
    const next = reorderScriptScene(script, index, direction);
    if (next === script) return;
    const remapSceneNumber = (sceneNumber: number) => {
      const oldIndex = script.scenes.findIndex((scene) => scene.sceneNumber === sceneNumber);
      if (oldIndex < 0) return undefined;
      const nextIndex = oldIndex === index ? target : oldIndex === target ? index : oldIndex;
      return next.scenes[nextIndex]?.sceneNumber;
    };
    setScript(next);
    setMotionProject((current) => current ? {
      ...current,
      settings: { ...current.settings, selectedSceneNumbers: current.settings.selectedSceneNumbers.map(remapSceneNumber).filter((number): number is number => number !== undefined) },
      subtitles: current.subtitles.map((segment) => segment.sceneNumber === undefined ? segment : { ...segment, sceneNumber: remapSceneNumber(segment.sceneNumber) }),
    } : current);
  };
  const addScene = () => setScript((current) => current ? addScriptScene(current) : current);
  const removeScene = (index: number) => {
    if (!script) return;
    const next = removeScriptScene(script, index);
    const removedNumber = script.scenes[index]?.sceneNumber;
    const remapSceneNumber = (sceneNumber: number) => {
      if (sceneNumber === removedNumber) return undefined;
      const oldIndex = script.scenes.findIndex((scene) => scene.sceneNumber === sceneNumber);
      const nextIndex = oldIndex > index ? oldIndex - 1 : oldIndex;
      return oldIndex < 0 ? undefined : next.scenes[nextIndex]?.sceneNumber;
    };
    setScript(next);
    setMotionProject((current) => current ? {
      ...current,
      settings: { ...current.settings, selectedSceneNumbers: current.settings.selectedSceneNumbers.map(remapSceneNumber).filter((number): number is number => number !== undefined) },
      subtitles: current.subtitles.map((segment) => segment.sceneNumber === undefined ? segment : { ...segment, sceneNumber: remapSceneNumber(segment.sceneNumber) }),
    } : current);
  };
  const duplicateDraft = (draft: Draft) => { setDraftId(null); setIdempotencyKey(crypto.randomUUID()); setScript(draft.script); setMotionProject(draft.brief.motionGraphicsProject || createDefaultMotionProject(draft.script, draft.durationSeconds)); setBrief((current) => ({ ...current, ...draft.brief, keywords: Array.isArray(draft.brief.keywords) ? (draft.brief.keywords as unknown as string[]).join(", ") : "", topic: draft.topic, platform: draft.platform, durationSeconds: draft.durationSeconds, language: draft.language, tone: draft.tone, callToAction: draft.script.callToAction })); setNotice("Draft copied. Save it to create a separate draft."); };

  return <div className="space-y-6">
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><div className="mb-1 inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary"><FileVideo className="h-4 w-4" />AI Content Studio</div><h1 className="text-2xl font-extrabold tracking-tight">Video Script Generator</h1><p className="mt-1 text-sm text-muted-foreground">Create, edit, and save platform-ready scripts using your configured text AI.</p></div>
      <Link href="/dashboard/ai-studio" className="text-sm font-semibold text-primary hover:underline">← Campaign Generator</Link>
    </header>
    {isDemoMode && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">Switch the workspace to Live mode to generate scripts. This feature does not create demo scripts.</div>}
    {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</div>}
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <main className="space-y-6">
        <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-bold uppercase tracking-wide">Video brief</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2"><span className={labelClass}>Topic or campaign idea *</span><textarea className={fieldClass} rows={2} maxLength={500} value={brief.topic} onChange={(e) => updateBrief("topic", e.target.value)} placeholder="What is this video about?" /></label>
            <label><span className={labelClass}>Purpose</span><select className={fieldClass} value={brief.purpose} onChange={(e) => updateBrief("purpose", e.target.value)}>{["promotional", "educational", "storytelling", "entertainment", "product showcase", "tutorial", "advertisement"].map((v) => <option key={v}>{v}</option>)}</select></label>
            <label><span className={labelClass}>Platform</span><select className={fieldClass} value={brief.platform} onChange={(e) => updateBrief("platform", e.target.value)}><option value="INSTAGRAM_REELS">Instagram Reels</option><option value="YOUTUBE_SHORTS">YouTube Shorts</option><option value="YOUTUBE_VIDEO">YouTube video</option><option value="FACEBOOK">Facebook</option><option value="OTHER">Other</option></select></label>
            <label><span className={labelClass}>Duration</span><select className={fieldClass} value={[15, 30, 60, 90].includes(brief.durationSeconds) ? String(brief.durationSeconds) : "custom"} onChange={(e) => e.target.value === "custom" ? updateBrief("durationSeconds", 45) : updateBrief("durationSeconds", Number(e.target.value))}><option value="15">15 seconds</option><option value="30">30 seconds</option><option value="60">60 seconds</option><option value="90">90 seconds</option><option value="custom">Custom</option></select>{![15, 30, 60, 90].includes(brief.durationSeconds) && <input className={`${fieldClass} mt-2`} type="number" min={15} max={600} value={brief.durationSeconds} onChange={(e) => updateBrief("durationSeconds", Number(e.target.value))} aria-label="Custom duration in seconds" />}</label>
            <label><span className={labelClass}>Tone</span><select className={fieldClass} value={brief.tone} onChange={(e) => updateBrief("tone", e.target.value)}>{["professional", "casual", "cinematic", "humorous", "emotional", "persuasive", "educational"].map((v) => <option key={v}>{v}</option>)}</select></label>
            <label><span className={labelClass}>Target audience *</span><input className={fieldClass} maxLength={300} value={brief.audience} onChange={(e) => updateBrief("audience", e.target.value)} placeholder="Who should this video reach?" /></label>
            <label><span className={labelClass}>Language</span><input className={fieldClass} maxLength={80} value={brief.language} onChange={(e) => updateBrief("language", e.target.value)} /></label>
            <label><span className={labelClass}>Call to action *</span><input className={fieldClass} maxLength={500} value={brief.callToAction} onChange={(e) => updateBrief("callToAction", e.target.value)} /></label>
            <label><span className={labelClass}>Brand or product details</span><textarea className={fieldClass} maxLength={1500} rows={2} value={brief.brandDetails} onChange={(e) => updateBrief("brandDetails", e.target.value)} /></label>
            <label><span className={labelClass}>Keywords (comma separated)</span><input className={fieldClass} value={brief.keywords} onChange={(e) => updateBrief("keywords", e.target.value)} /></label>
            <label className="sm:col-span-2"><span className={labelClass}>Additional instructions</span><textarea className={fieldClass} rows={2} maxLength={1500} value={brief.instructions} onChange={(e) => updateBrief("instructions", e.target.value)} placeholder="Visual references, required points, or restrictions" /></label>
          </div>
          <button onClick={generate} disabled={loading || isDemoMode} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50 sm:w-auto">{loading ? <><Loader2 className="h-4 w-4 animate-spin" />Generating with configured AI…</> : <><Wand2 className="h-4 w-4" />Generate Video Script</>}</button>
        </section>

        {script && <section className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold">Editable script</h2><p className="text-xs text-muted-foreground">{providerName} · {brief.platform.replaceAll("_", " ")} · {brief.durationSeconds}s</p></div><div className="flex flex-wrap gap-2"><button onClick={() => navigator.clipboard.writeText(formatScript(script))} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-muted"><Copy className="h-4 w-4" />Copy script</button><button onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{draftId ? "Save changes" : "Save as Draft"}</button></div></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label><span className={labelClass}>Video title</span><input className={fieldClass} value={script.videoTitle} onChange={(e) => updateScript("videoTitle", e.target.value)} /></label><div className="flex items-end"><button onClick={() => regenerateSection("videoTitle")} disabled={!!regenerating} className="mb-0.5 inline-flex items-center gap-1 text-xs font-semibold text-primary disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" />{regenerating === "videoTitle" ? "Regenerating…" : "Regenerate title"}</button></div>
            <label className="sm:col-span-2"><span className={labelClass}>Hook</span><textarea className={fieldClass} rows={2} value={script.hook} onChange={(e) => updateScript("hook", e.target.value)} /></label>
          </div>
          <div className="flex items-center justify-between"><h3 className="font-bold">Scenes</h3><button onClick={addScene} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-muted"><Plus className="h-4 w-4" />Add scene</button></div>
          {script.scenes.map((scene, index) => <article key={`${index}-${scene.sceneNumber}`} className="space-y-4 rounded-xl border border-border p-4">
            <div className="flex items-center justify-between"><h4 className="text-sm font-bold">Scene {index + 1}</h4><div className="flex items-center gap-1"><button aria-label="Move scene up" onClick={() => reorderScene(index, -1)} disabled={index === 0} className="rounded p-2 hover:bg-muted disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button><button aria-label="Move scene down" onClick={() => reorderScene(index, 1)} disabled={index === script.scenes.length - 1} className="rounded p-2 hover:bg-muted disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button><button aria-label="Remove scene" onClick={() => removeScene(index)} disabled={script.scenes.length <= 1} className="rounded p-2 text-destructive hover:bg-destructive/10 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button></div></div>
            <div className="grid gap-3 sm:grid-cols-3"><label><span className={labelClass}>Start (sec)</span><input className={fieldClass} type="number" min={0} value={scene.startSeconds} onChange={(e) => updateScene(index, "startSeconds", Number(e.target.value))} /></label><label><span className={labelClass}>End (sec)</span><input className={fieldClass} type="number" min={0} value={scene.endSeconds} onChange={(e) => updateScene(index, "endSeconds", Number(e.target.value))} /></label><label><span className={labelClass}>Duration (sec)</span><input className={fieldClass} type="number" min={1} value={scene.durationSeconds} onChange={(e) => updateScene(index, "durationSeconds", Number(e.target.value))} /></label></div>
            <label><span className={labelClass}>Visual direction</span><textarea className={fieldClass} rows={2} value={scene.visualDirection} onChange={(e) => updateScene(index, "visualDirection", e.target.value)} /></label>
            <div className="grid gap-3 sm:grid-cols-2"><label><span className={labelClass}>Camera angle / movement</span><textarea className={fieldClass} rows={2} value={scene.cameraDirection} onChange={(e) => updateScene(index, "cameraDirection", e.target.value)} /></label><label><span className={labelClass}>Dialogue / voice-over</span><textarea className={fieldClass} rows={2} value={scene.dialogue} onChange={(e) => updateScene(index, "dialogue", e.target.value)} /></label><label><span className={labelClass}>On-screen text</span><textarea className={fieldClass} rows={2} value={scene.onScreenText} onChange={(e) => updateScene(index, "onScreenText", e.target.value)} /></label><label><span className={labelClass}>Suggested transition</span><input className={fieldClass} value={scene.transition} onChange={(e) => updateScene(index, "transition", e.target.value)} /></label></div>
            <div className="flex gap-4"><button onClick={() => regenerateSection("visualDirection", index)} disabled={!!regenerating} className="inline-flex items-center gap-1 text-xs font-semibold text-primary disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" />Regenerate visual</button><button onClick={() => regenerateSection("dialogue", index)} disabled={!!regenerating} className="inline-flex items-center gap-1 text-xs font-semibold text-primary disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" />Regenerate dialogue</button></div>
          </article>)}
          <label className="block"><span className={labelClass}>Complete voice-over script</span><textarea className={fieldClass} rows={5} value={script.completeVoiceOver} onChange={(e) => updateScript("completeVoiceOver", e.target.value)} /></label>
          <label className="block"><span className={labelClass}>Call to action</span><textarea className={fieldClass} rows={2} value={script.callToAction} onChange={(e) => updateScript("callToAction", e.target.value)} /></label>
          <label className="block"><span className={labelClass}>Caption</span><textarea className={fieldClass} rows={3} value={script.caption} onChange={(e) => updateScript("caption", e.target.value)} /></label>
          <label className="block"><span className={labelClass}>Hashtags (comma separated)</span><input className={fieldClass} value={script.hashtags.join(", ")} onChange={(e) => updateScript("hashtags", e.target.value.split(",").map((tag) => tag.trim()).filter(Boolean))} /></label>
          <div className="flex flex-wrap gap-3">{(["hook", "completeVoiceOver", "callToAction", "caption", "hashtags"] as const).map((section) => <button key={section} onClick={() => regenerateSection(section)} disabled={!!regenerating} className="inline-flex items-center gap-1 text-xs font-semibold text-primary disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" />Regenerate {section === "completeVoiceOver" ? "voice-over" : section}</button>)}</div>
        </section>}
        {script && motionProject && <MotionGraphicsStudio script={script} project={motionProject} onChange={setMotionProject} />}
      </main>
      <aside className="rounded-2xl border border-border bg-card p-5"><div className="mb-4 flex items-center justify-between"><div><h2 className="font-bold">Saved video scripts</h2><p className="text-xs text-muted-foreground">Stored in this workspace</p></div><button onClick={() => void loadDrafts()} aria-label="Refresh saved scripts" className="rounded-lg p-2 hover:bg-muted"><RefreshCw className="h-4 w-4" /></button></div>
        {drafts.length === 0 ? <p className="text-sm text-muted-foreground">Your saved scripts will appear here.</p> : <ul className="space-y-3">{drafts.map((draft) => <li key={draft.id} className={`rounded-xl border p-3 ${draftId === draft.id ? "border-primary" : "border-border"}`}><button onClick={() => void openDraft(draft.id)} className="block w-full text-left"><span className="block truncate text-sm font-semibold">{draft.title}</span><span className="mt-1 block text-xs text-muted-foreground">{draft.platform.replaceAll("_", " ")} · {draft.durationSeconds}s · {new Date(draft.updatedAt).toLocaleDateString()}</span></button><div className="mt-2 flex gap-3"><button onClick={() => duplicateDraft(draft)} className="text-xs font-semibold text-primary">Duplicate</button><button onClick={() => void removeDraft(draft.id)} className="inline-flex items-center gap-1 text-xs font-semibold text-destructive"><Trash2 className="h-3 w-3" />Delete</button></div></li>)}</ul>}
      </aside>
    </div>
  </div>;
}
