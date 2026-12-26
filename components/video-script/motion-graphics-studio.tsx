"use client";

import { useMemo, useState } from "react";
import { Download, Loader2, Plus, RefreshCw, Scissors, Trash2 } from "lucide-react";
import type { VideoScript } from "@/lib/ai";
import {
  COMPOSITION_DIMENSIONS, MOTION_PRESETS, createEstimatedSubtitles, estimateLayerCount,
  generateAfterEffectsJsx, mergeSubtitles, reorderSubtitle, roundToFrame, splitSubtitle,
  updateSubtitle, validateMotionProject,
  type MotionGraphicsProject, type MotionGraphicsSettings, type SubtitleSegment,
} from "@/lib/ai/motion-graphics";

const inputClass = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary";
const labelClass = "mb-1 block text-xs font-semibold text-muted-foreground";
const btnClass = "inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-muted disabled:opacity-40";

function makeId() {
  return globalThis.crypto?.randomUUID?.() || `subtitle-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function MotionGraphicsStudio({ script, project, onChange }: {
  script: VideoScript;
  project: MotionGraphicsProject;
  onChange: (next: MotionGraphicsProject) => void;
}) {
  const [source, setSource] = useState<"spoken" | "onScreenText">("spoken");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [previewTime, setPreviewTime] = useState(0);
  const [jsxSource, setJsxSource] = useState("");
  const settings = project.settings;
  const errors = useMemo(() => validateMotionProject(script, project), [script, project]);
  const [width, height] = COMPOSITION_DIMENSIONS[settings.format];
  const activeSubtitles = project.subtitles.filter((segment) => (segment.sceneNumber === undefined || settings.selectedSceneNumbers.includes(segment.sceneNumber)) && previewTime >= segment.startSeconds && previewTime < segment.endSeconds);

  const updateSettings = <K extends keyof MotionGraphicsSettings>(key: K, value: MotionGraphicsSettings[K]) => {
    const next = { ...project, settings: { ...settings, [key]: value } };
    onChange(next); setJsxSource("");
    if (key === "durationSeconds") setPreviewTime((time) => Math.min(time, Number(value)));
  };
  const updatePreset = (preset: MotionGraphicsSettings["preset"]) => {
    const config = MOTION_PRESETS[preset];
    onChange({ ...project, settings: { ...settings, preset, backgroundColor: config.backgroundColor, primaryColor: config.primaryColor, accentColor: config.accentColor, animationStyle: config.animationStyle } });
    setJsxSource("");
  };
  const updateSegments = (subtitles: SubtitleSegment[]) => { onChange({ ...project, subtitles }); setJsxSource(""); };

  const generateSubtitles = () => {
    setError(""); setNotice("");
    try {
      const subtitles = createEstimatedSubtitles(script, settings.selectedSceneNumbers, settings.durationSeconds, settings.speakingWordsPerMinute, source, settings.frameRate);
      updateSegments(subtitles);
      setNotice(`Created ${subtitles.length} estimated subtitle segment${subtitles.length === 1 ? "" : "s"}. Review and adjust the timing before export.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not generate subtitle estimates."); }
  };

  const exportJsx = () => {
    setError(""); setNotice("");
    if (errors.length) { setError(errors.join(" ")); return; }
    try {
      const sourceText = generateAfterEffectsJsx(script, project);
      setJsxSource(sourceText);
      const blob = new Blob(["\uFEFF", sourceText], { type: "text/javascript;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const safeTitle = script.videoTitle.normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "motion-graphics";
      anchor.href = url; anchor.download = `${safeTitle}-after-effects.jsx`; document.body.appendChild(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("After Effects JSX generated and downloaded. The file builds an editable composition; it does not render the final video.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not generate the After Effects JSX."); }
  };

  return <section className="space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-6">
    <div>
      <div className="inline-flex rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">Motion Graphics Studio</div>
      <h2 className="mt-2 text-lg font-bold">Subtitles and After Effects composition</h2>
      <p className="mt-1 text-sm text-muted-foreground">Uses your current editable script and selected scenes. Subtitle timings are script-based estimates, not speech synchronization.</p>
      <p className="mt-1 text-xs text-muted-foreground">Use the existing Save changes / Save as Draft button above to persist subtitle edits and motion settings with this script.</p>
    </div>
    {error && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</div>}

    <div className="grid gap-5 xl:grid-cols-2">
      <fieldset className="space-y-3 rounded-xl border border-border p-4">
        <legend className="px-1 text-sm font-bold">Subtitle Studio</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className={labelClass}>Subtitle source</span><select className={inputClass} value={source} onChange={(event) => setSource(event.target.value as typeof source)}><option value="spoken">Dialogue / voice-over</option><option value="onScreenText">On-screen text</option></select></label>
          <label><span className={labelClass}>Speaking speed · WPM</span><input className={inputClass} type="number" min={60} max={240} value={settings.speakingWordsPerMinute} onChange={(event) => updateSettings("speakingWordsPerMinute", Number(event.target.value))} /></label>
        </div>
        <p className="text-xs text-muted-foreground">Estimated timings use words per minute and scene boundaries where available. Audio-synchronized timing is not available.</p>
        <button type="button" onClick={generateSubtitles} className={btnClass}><RefreshCw className="h-3.5 w-3.5" />Generate / regenerate subtitles</button>
        {source === "spoken" && !script.scenes.some((scene) => settings.selectedSceneNumbers.includes(scene.sceneNumber) && scene.dialogue.trim()) && !script.completeVoiceOver.trim() && <p className="text-xs text-amber-600">No spoken content is present. Add dialogue or voice-over, or choose on-screen text above.</p>}
        <div className="space-y-3">
          {project.subtitles.map((segment, index) => <article key={segment.id} className="space-y-2 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold">Segment {index + 1}{segment.sceneNumber ? ` · Scene ${segment.sceneNumber}${settings.selectedSceneNumbers.includes(segment.sceneNumber) ? "" : " · excluded from export"}` : ""}</span><div className="flex gap-1">
              <button type="button" aria-label={`Move subtitle ${index + 1} earlier`} className="rounded px-2 py-1 text-xs hover:bg-muted disabled:opacity-40" disabled={index === 0} onClick={() => updateSegments(reorderSubtitle(project.subtitles, index, -1))}>↑</button>
              <button type="button" aria-label={`Move subtitle ${index + 1} later`} className="rounded px-2 py-1 text-xs hover:bg-muted disabled:opacity-40" disabled={index === project.subtitles.length - 1} onClick={() => updateSegments(reorderSubtitle(project.subtitles, index, 1))}>↓</button>
              <button type="button" aria-label={`Split subtitle ${index + 1}`} className="rounded px-2 py-1 text-xs hover:bg-muted" onClick={() => { try { updateSegments(splitSubtitle(project.subtitles, index, makeId(), settings.frameRate)); setError(""); } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not split segment."); } }}><Scissors className="h-3.5 w-3.5" /></button>
              <button type="button" aria-label={`Merge subtitle ${index + 1} with next`} className="rounded px-2 py-1 text-xs hover:bg-muted disabled:opacity-40" disabled={index === project.subtitles.length - 1} onClick={() => updateSegments(mergeSubtitles(project.subtitles, index))}>Merge ↓</button>
              <button type="button" aria-label={`Delete subtitle ${index + 1}`} className="rounded px-2 py-1 text-xs text-destructive hover:bg-destructive/10" onClick={() => updateSegments(project.subtitles.filter((row) => row.id !== segment.id))}><Trash2 className="h-3.5 w-3.5" /></button>
            </div></div>
            <textarea className={inputClass} rows={2} value={segment.text} maxLength={10000} aria-label={`Subtitle ${index + 1} text`} onChange={(event) => updateSegments(updateSubtitle(project.subtitles, segment.id, { text: event.target.value }))} />
            <div className="grid grid-cols-3 gap-2"><label><span className={labelClass}>Start · sec</span><input className={inputClass} type="number" min={0} step={1 / settings.frameRate} value={segment.startSeconds} onChange={(event) => updateSegments(updateSubtitle(project.subtitles, segment.id, { startSeconds: Number(event.target.value) }))} /></label><label><span className={labelClass}>End · sec</span><input className={inputClass} type="number" min={0} step={1 / settings.frameRate} value={segment.endSeconds} onChange={(event) => updateSegments(updateSubtitle(project.subtitles, segment.id, { endSeconds: Number(event.target.value) }))} /></label><label><span className={labelClass}>Scene</span><select className={inputClass} value={segment.sceneNumber ?? ""} onChange={(event) => updateSegments(updateSubtitle(project.subtitles, segment.id, { sceneNumber: event.target.value ? Number(event.target.value) : undefined }))}><option value="">None</option>{script.scenes.map((scene) => <option key={scene.sceneNumber} value={scene.sceneNumber}>{scene.sceneNumber}</option>)}</select></label></div>
          </article>)}
          <button type="button" className={btnClass} onClick={() => updateSegments([...project.subtitles, { id: makeId(), startSeconds: roundToFrame(previewTime, settings.frameRate), endSeconds: roundToFrame(Math.min(settings.durationSeconds, previewTime + 2), settings.frameRate), text: "" }])}><Plus className="h-3.5 w-3.5" />Add subtitle</button>
        </div>
      </fieldset>

      <div className="space-y-4">
        <fieldset className="space-y-3 rounded-xl border border-border p-4">
          <legend className="px-1 text-sm font-bold">Composition and style</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className={labelClass}>Visual preset</span><select className={inputClass} value={settings.preset} onChange={(event) => updatePreset(event.target.value as MotionGraphicsSettings["preset"])}>{Object.entries(MOTION_PRESETS).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select></label>
            <label><span className={labelClass}>Composition format</span><select className={inputClass} value={settings.format} onChange={(event) => updateSettings("format", event.target.value as MotionGraphicsSettings["format"])}><option value="landscape">1920 × 1080 · Landscape</option><option value="vertical">1080 × 1920 · Vertical</option><option value="square">1080 × 1080 · Square</option></select></label>
            <label><span className={labelClass}>Frame rate</span><select className={inputClass} value={settings.frameRate} onChange={(event) => updateSettings("frameRate", Number(event.target.value) as MotionGraphicsSettings["frameRate"])}>{[24, 25, 30, 60].map((fps) => <option key={fps} value={fps}>{fps} fps</option>)}</select></label>
            <label><span className={labelClass}>Composition duration · sec</span><input className={inputClass} type="number" min={1} max={600} step={1 / settings.frameRate} value={settings.durationSeconds} onChange={(event) => updateSettings("durationSeconds", Number(event.target.value))} /></label>
            <label><span className={labelClass}>Font family</span><input className={inputClass} maxLength={100} value={settings.fontFamily} onChange={(event) => updateSettings("fontFamily", event.target.value)} /></label>
            <label><span className={labelClass}>Font size</span><input className={inputClass} type="number" min={12} max={300} value={settings.fontSize} onChange={(event) => updateSettings("fontSize", Number(event.target.value))} /></label>
            <label><span className={labelClass}>Text alignment</span><select className={inputClass} value={settings.alignment} onChange={(event) => updateSettings("alignment", event.target.value as MotionGraphicsSettings["alignment"])}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
            <label><span className={labelClass}>Subtitle position</span><select className={inputClass} value={settings.subtitlePosition} onChange={(event) => updateSettings("subtitlePosition", event.target.value as MotionGraphicsSettings["subtitlePosition"])}><option value="top">Top</option><option value="center">Lower middle</option><option value="bottom">Bottom</option></select></label>
            <label><span className={labelClass}>Text animation</span><select className={inputClass} value={settings.animationStyle} onChange={(event) => updateSettings("animationStyle", event.target.value as MotionGraphicsSettings["animationStyle"])}><option value="fade">Fade</option><option value="slide">Slide</option><option value="scale">Scale</option><option value="glitch">Glitch-like motion</option></select></label>
            <label><span className={labelClass}>Entrance · sec</span><input className={inputClass} type="number" min={0} max={3} step="0.05" value={settings.entranceSeconds} onChange={(event) => updateSettings("entranceSeconds", Number(event.target.value))} /></label>
            <label><span className={labelClass}>Exit · sec</span><input className={inputClass} type="number" min={0} max={3} step="0.05" value={settings.exitSeconds} onChange={(event) => updateSettings("exitSeconds", Number(event.target.value))} /></label>
            <label><span className={labelClass}>Transition · sec</span><input className={inputClass} type="number" min={0} max={5} step="0.05" value={settings.transitionSeconds} onChange={(event) => updateSettings("transitionSeconds", Number(event.target.value))} /></label>
          </div>
          <div className="flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="color" value={settings.backgroundColor} onChange={(event) => updateSettings("backgroundColor", event.target.value)} />Background</label><label className="flex items-center gap-2"><input type="color" value={settings.primaryColor} onChange={(event) => updateSettings("primaryColor", event.target.value)} />Text</label><label className="flex items-center gap-2"><input type="color" value={settings.accentColor} onChange={(event) => updateSettings("accentColor", event.target.value)} />Accent</label></div>
          <div className="flex flex-wrap gap-4 text-xs"><label className="flex items-center gap-2"><input type="checkbox" checked={settings.backgroundAnimation} onChange={(event) => updateSettings("backgroundAnimation", event.target.checked)} />Animate accents</label><label className="flex items-center gap-2"><input type="checkbox" checked={settings.decorativeElements} onChange={(event) => updateSettings("decorativeElements", event.target.checked)} />Add native shape accents</label></div>
        </fieldset>

        <fieldset className="space-y-2 rounded-xl border border-border p-4">
          <legend className="px-1 text-sm font-bold">Include scenes</legend>
          {script.scenes.map((scene) => <label key={scene.sceneNumber} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={settings.selectedSceneNumbers.includes(scene.sceneNumber)} onChange={(event) => updateSettings("selectedSceneNumbers", event.target.checked ? [...settings.selectedSceneNumbers, scene.sceneNumber].sort((a,b) => a-b) : settings.selectedSceneNumbers.filter((number) => number !== scene.sceneNumber))} /><span>Scene {scene.sceneNumber} · {scene.startSeconds}–{scene.endSeconds}s <span className="text-xs text-muted-foreground">{scene.visualDirection || "Typography-focused scene"}</span></span></label>)}
        </fieldset>

        <div className="rounded-xl border border-border p-4">
          <h3 className="text-sm font-bold">Composition preview</h3>
          <div className="mx-auto mt-3 flex w-full max-h-[480px] flex-col items-center justify-center gap-3 rounded-lg px-4 text-center" style={{ aspectRatio: `${width} / ${height}`, maxWidth: settings.format === "vertical" ? 270 : 520, backgroundColor: settings.backgroundColor, color: settings.primaryColor }}>
            <p style={{ color: settings.accentColor, fontSize: "clamp(0.75rem,2vw,1.1rem)" }}>{script.videoTitle}</p>
            <p className="max-w-full break-words" style={{ fontSize: "clamp(0.85rem,3vw,1.6rem)" }}>{activeSubtitles.map((row) => row.text).join(" ") || "No subtitle at this time"}</p>
          </div>
          <label className="mt-3 block"><span className={labelClass}>Preview time · {previewTime.toFixed(2)} sec</span><input className="w-full" type="range" min={0} max={settings.durationSeconds} step={1 / settings.frameRate} value={previewTime} onChange={(event) => setPreviewTime(Number(event.target.value))} /></label>
        </div>
      </div>
    </div>

    <div className="rounded-xl border border-border bg-muted/30 p-4">
      <h3 className="text-sm font-bold">Export summary</h3>
      <p className="mt-1 text-sm text-muted-foreground">{width} × {height} · {settings.frameRate} fps · {roundToFrame(settings.durationSeconds, settings.frameRate)}s · {MOTION_PRESETS[settings.preset]?.label} · {settings.selectedSceneNumbers.length} scenes · {project.subtitles.filter((segment) => segment.sceneNumber === undefined || settings.selectedSceneNumbers.includes(segment.sceneNumber)).length} subtitle segments included · {estimateLayerCount(script, project)} expected layers</p>
      {errors.length > 0 && <ul className="mt-2 list-inside list-disc text-xs text-destructive">{errors.map((message) => <li key={message}>{message}</li>)}</ul>}
      <button type="button" onClick={exportJsx} disabled={errors.length > 0} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-40"><Download className="h-4 w-4" /><Loader2 className="hidden h-4 w-4 animate-spin" />Generate After Effects JSX</button>
      {jsxSource && <details className="mt-4"><summary className="cursor-pointer text-xs font-semibold">View generated JSX source</summary><textarea className={`${inputClass} mt-2 font-mono text-xs`} rows={12} readOnly value={jsxSource} aria-label="Generated After Effects JSX source" /><p className="mt-2 text-xs text-muted-foreground">In After Effects 2023, choose File → Scripts → Run Script File… and select the downloaded `.jsx` file. The script creates editable text, shape, marker, and background layers. It does not render the final video.</p></details>}
      <p className="mt-2 text-xs text-muted-foreground">Fonts are not embedded; the selected font needs to be installed in After Effects. Arial is the fallback. No third-party plugins or generated footage are required.</p>
    </div>
  </section>;
}
