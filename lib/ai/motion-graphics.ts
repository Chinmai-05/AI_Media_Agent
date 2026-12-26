import type { VideoScript } from "@/lib/ai";

export type CompositionFormat = "landscape" | "vertical" | "square";
export type MotionPreset = "kinetic" | "cinematic" | "futuristic" | "minimal" | "glitch";
export type SubtitlePosition = "top" | "center" | "bottom";
export type TextAlignment = "left" | "center" | "right";
export type SubtitleSegment = {
  id: string;
  startSeconds: number;
  endSeconds: number;
  text: string;
  sceneNumber?: number;
  animationPreset?: string;
};

export type MotionGraphicsSettings = {
  format: CompositionFormat;
  frameRate: 24 | 25 | 30 | 60;
  durationSeconds: number;
  preset: MotionPreset;
  backgroundColor: string;
  primaryColor: string;
  accentColor: string;
  fontFamily: string;
  fontSize: number;
  alignment: TextAlignment;
  subtitlePosition: SubtitlePosition;
  animationStyle: "fade" | "slide" | "scale" | "glitch";
  entranceSeconds: number;
  exitSeconds: number;
  transitionSeconds: number;
  backgroundAnimation: boolean;
  decorativeElements: boolean;
  speakingWordsPerMinute: number;
  selectedSceneNumbers: number[];
};

export type MotionGraphicsProject = { settings: MotionGraphicsSettings; subtitles: SubtitleSegment[] };

export const COMPOSITION_DIMENSIONS: Record<CompositionFormat, [number, number]> = {
  landscape: [1920, 1080], vertical: [1080, 1920], square: [1080, 1080],
};

export const MOTION_PRESETS: Record<MotionPreset, {
  label: string; backgroundColor: string; primaryColor: string; accentColor: string; animationStyle: MotionGraphicsSettings["animationStyle"];
}> = {
  kinetic: { label: "Kinetic Typography", backgroundColor: "#10131c", primaryColor: "#ffffff", accentColor: "#a78bfa", animationStyle: "scale" },
  cinematic: { label: "Cinematic", backgroundColor: "#08090d", primaryColor: "#fff7ed", accentColor: "#fbbf24", animationStyle: "fade" },
  futuristic: { label: "Futuristic", backgroundColor: "#050d18", primaryColor: "#e0f2fe", accentColor: "#22d3ee", animationStyle: "slide" },
  minimal: { label: "Minimal", backgroundColor: "#f5f5f4", primaryColor: "#111827", accentColor: "#10b981", animationStyle: "fade" },
  glitch: { label: "Glitch", backgroundColor: "#100b1b", primaryColor: "#fff1f2", accentColor: "#fb7185", animationStyle: "glitch" },
};

export function createDefaultMotionProject(script: VideoScript, durationSeconds: number): MotionGraphicsProject {
  return {
    settings: {
      format: "landscape", frameRate: 30, durationSeconds, preset: "kinetic",
      backgroundColor: MOTION_PRESETS.kinetic.backgroundColor, primaryColor: MOTION_PRESETS.kinetic.primaryColor,
      accentColor: MOTION_PRESETS.kinetic.accentColor, fontFamily: "Arial", fontSize: 72, alignment: "center",
      subtitlePosition: "bottom", animationStyle: "scale", entranceSeconds: 0.35, exitSeconds: 0.25,
      transitionSeconds: 0.4, backgroundAnimation: false, decorativeElements: true, speakingWordsPerMinute: 150,
      selectedSceneNumbers: script.scenes.map((scene) => scene.sceneNumber),
    },
    subtitles: [],
  };
}

export function createEstimatedSubtitles(
  script: VideoScript,
  selectedSceneNumbers: number[],
  durationSeconds: number,
  speakingWordsPerMinute = 150,
  source: "spoken" | "onScreenText" = "spoken",
  frameRate = 30,
): SubtitleSegment[] {
  const selected = script.scenes.filter((scene) => selectedSceneNumbers.includes(scene.sceneNumber));
  if (!selected.length) throw new Error("Select at least one scene before generating subtitles.");
  if (source === "onScreenText") {
    const rows = selected.filter((scene) => scene.onScreenText.trim()).sort((a, b) => a.startSeconds - b.startSeconds);
    if (!rows.length) throw new Error("The selected scenes contain no on-screen text to use as subtitles.");
    let previousEnd = 0;
    const segments = rows.map((scene, index) => {
      const startSeconds = roundToFrame(Math.max(previousEnd, 0, scene.startSeconds), frameRate);
      const endSeconds = roundToFrame(Math.min(durationSeconds, scene.endSeconds), frameRate);
      previousEnd = endSeconds;
      return { id: `subtitle-${index + 1}`, startSeconds, endSeconds, text: scene.onScreenText.trim(), sceneNumber: scene.sceneNumber, animationPreset: "fade" };
    }).filter((segment) => segment.endSeconds > segment.startSeconds);
    if (!segments.length) throw new Error("The selected on-screen text falls outside the composition duration.");
    return segments;
  }

  const sceneDialogue = selected.filter((scene) => scene.dialogue.trim()).sort((a, b) => a.startSeconds - b.startSeconds);
  if (sceneDialogue.length) {
    let previousEnd = 0;
    const segments = sceneDialogue.map((scene, index) => {
      const words = countWords(scene.dialogue);
      const estimate = words * 60 / clamp(speakingWordsPerMinute, 60, 240);
      const sceneStart = Math.max(previousEnd, 0, scene.startSeconds);
      const sceneEnd = Math.min(durationSeconds, scene.endSeconds);
      const available = Math.max(0, sceneEnd - sceneStart);
      const length = Math.min(available, Math.max(1, estimate));
      previousEnd = sceneStart + length;
      return {
        id: `subtitle-${index + 1}`, startSeconds: roundToFrame(sceneStart, frameRate),
        endSeconds: roundToFrame(Math.min(durationSeconds, sceneStart + length), frameRate),
        text: scene.dialogue.trim(), sceneNumber: scene.sceneNumber, animationPreset: "fade",
      };
    }).filter((segment) => segment.endSeconds > segment.startSeconds);
    if (!segments.length) throw new Error("The selected dialogue falls outside the composition duration.");
    return segments;
  }

  const voiceOver = script.completeVoiceOver.trim();
  if (!voiceOver) throw new Error("No dialogue or voice-over is available. Add spoken content to the script, or choose on-screen text as the subtitle source.");
  const sentences = voiceOver.match(/[^.!?。！？]+[.!?。！？]?/g)?.map((sentence) => sentence.trim()).filter(Boolean) || [voiceOver];
  let previousSceneEnd = 0;
  const intervals = selected.slice().sort((a, b) => a.startSeconds - b.startSeconds).map((scene) => {
    const start = Math.max(previousSceneEnd, 0, scene.startSeconds);
    const end = Math.min(durationSeconds, scene.endSeconds);
    previousSceneEnd = Math.max(previousSceneEnd, end);
    return { scene, start, end };
  }).filter((span) => span.end > span.start);
  if (!intervals.length) throw new Error("Selected scenes do not overlap the composition duration.");
  let intervalIndex = 0;
  let cursor = intervals[0].start;
  const segments: SubtitleSegment[] = [];
  for (const text of sentences) {
    const estimate = Math.max(0.6, countWords(text) * 60 / clamp(speakingWordsPerMinute, 60, 240));
    while (intervalIndex < intervals.length - 1 && (cursor >= intervals[intervalIndex].end || estimate > intervals[intervalIndex].end - cursor)) {
      intervalIndex++;
      cursor = intervals[intervalIndex].start;
    }
    const interval = intervals[intervalIndex];
    const startSeconds = Math.max(cursor, interval.start);
    const endSeconds = Math.min(interval.end, startSeconds + estimate);
    if (endSeconds > startSeconds) segments.push({
      id: `subtitle-${segments.length + 1}`, startSeconds: roundToFrame(startSeconds, frameRate),
      endSeconds: roundToFrame(endSeconds, frameRate), text, sceneNumber: interval.scene.sceneNumber, animationPreset: "fade",
    });
    cursor = endSeconds + 0.08;
  }
  if (!segments.length) throw new Error("The selected scenes do not have enough duration for estimated subtitles.");
  return segments;
}

function countWords(text: string) { return text.trim().split(/\s+/).filter(Boolean).length; }
function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, value)); }

export function roundToFrame(seconds: number, frameRate: number): number {
  return Math.round(seconds * frameRate) / frameRate;
}

export function secondsToFrame(seconds: number, frameRate: number): number {
  return Math.round(seconds * frameRate);
}

export function validateMotionProject(script: VideoScript, project: MotionGraphicsProject): string[] {
  const errors: string[] = [];
  const settings: any = project && typeof project === "object" ? (project as any).settings : null;
  const scenes: any[] = script && Array.isArray((script as any).scenes) ? (script as any).scenes : [];
  if (!scenes.length) errors.push("The video script must contain at least one scene.");
  const sceneNumbers = new Set<number>();
  for (const scene of scenes) {
    if (!scene || !Number.isFinite(scene.sceneNumber) || sceneNumbers.has(scene.sceneNumber)) errors.push("Script scenes must have unique numeric identifiers.");
    else sceneNumbers.add(scene.sceneNumber);
    if (!scene || !Number.isFinite(scene.startSeconds) || scene.startSeconds < 0 || !Number.isFinite(scene.endSeconds) || scene.endSeconds <= scene.startSeconds) errors.push("Script scene timing must have a non-negative start and an end after its start.");
  }
  if (!settings || typeof settings !== "object" || !Object.prototype.hasOwnProperty.call(COMPOSITION_DIMENSIONS, settings.format)) errors.push("Choose a supported composition format.");
  if (!settings || ![24, 25, 30, 60].includes(settings.frameRate)) errors.push("Frame rate must be 24, 25, 30, or 60 fps.");
  if (!settings || !Number.isFinite(settings.durationSeconds) || settings.durationSeconds < 1 || settings.durationSeconds > 600) errors.push("Composition duration must be between 1 and 600 seconds.");
  if (!settings || typeof settings.preset !== "string" || !Object.prototype.hasOwnProperty.call(MOTION_PRESETS, settings.preset)) errors.push("Choose a supported motion preset.");
  if (settings && (![settings.backgroundColor, settings.primaryColor, settings.accentColor].every((color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)))) errors.push("Colors must use six-digit hexadecimal values.");
  if (settings && (typeof settings.fontFamily !== "string" || !settings.fontFamily.trim() || settings.fontFamily.length > 100)) errors.push("Enter a font family of up to 100 characters.");
  if (settings && (!Number.isFinite(settings.fontSize) || settings.fontSize < 12 || settings.fontSize > 300)) errors.push("Font size must be between 12 and 300 pixels.");
  if (settings && !["left", "center", "right"].includes(settings.alignment)) errors.push("Choose a supported text alignment.");
  if (settings && !["top", "center", "bottom"].includes(settings.subtitlePosition)) errors.push("Choose a supported subtitle position.");
  if (settings && !["fade", "slide", "scale", "glitch"].includes(settings.animationStyle)) errors.push("Choose a supported text animation.");
  if (settings && (typeof settings.backgroundAnimation !== "boolean" || typeof settings.decorativeElements !== "boolean")) errors.push("Background animation and decorative element settings must be on or off.");
  if (settings && (!Number.isFinite(settings.entranceSeconds) || settings.entranceSeconds < 0 || settings.entranceSeconds > 3 || !Number.isFinite(settings.exitSeconds) || settings.exitSeconds < 0 || settings.exitSeconds > 3 || !Number.isFinite(settings.transitionSeconds) || settings.transitionSeconds < 0 || settings.transitionSeconds > 5)) errors.push("Animation and transition durations are outside the supported range.");
  if (settings && (!Number.isFinite(settings.speakingWordsPerMinute) || settings.speakingWordsPerMinute < 60 || settings.speakingWordsPerMinute > 240)) errors.push("Speaking speed must be between 60 and 240 words per minute.");
  if (settings && (!Array.isArray(settings.selectedSceneNumbers) || !settings.selectedSceneNumbers.length || new Set(settings.selectedSceneNumbers).size !== settings.selectedSceneNumbers.length || settings.selectedSceneNumbers.some((number: number) => !scenes.some((scene) => scene.sceneNumber === number)))) errors.push("Select one or more unique scenes from this script.");
  const subtitles = project && typeof project === "object" ? (project as any).subtitles : undefined;
  if (!Array.isArray(subtitles)) errors.push("Subtitle segments must be a list.");
  else {
    if (subtitles.length > 500) errors.push("A project can contain up to 500 subtitle segments.");
    const ids = new Set<string>();
    const ordered = subtitles.filter((segment) => segment && typeof segment === "object").sort((a, b) => Number(a.startSeconds) - Number(b.startSeconds));
    for (const segment of subtitles) {
      if (!segment || typeof segment.id !== "string" || !segment.id.trim() || ids.has(segment.id)) errors.push("Each subtitle must have a unique identifier.");
      else ids.add(segment.id);
      if (!segment || typeof segment.text !== "string" || !segment.text.trim()) errors.push("Subtitle text cannot be empty.");
      else if (segment.text.length > 10000) errors.push("Subtitle text cannot exceed 10,000 characters per segment.");
      if (segment?.animationPreset !== undefined && !["fade", "slide", "scale", "glitch"].includes(segment.animationPreset)) errors.push("A subtitle uses an unsupported animation preset.");
      if (!segment || !Number.isFinite(segment.startSeconds) || segment.startSeconds < 0 || !Number.isFinite(segment.endSeconds) || segment.endSeconds <= segment.startSeconds) errors.push("Each subtitle needs non-negative start time and an end time after its start.");
      if (settings && segment && Number.isFinite(segment.endSeconds) && roundToFrame(segment.endSeconds, settings.frameRate) > roundToFrame(settings.durationSeconds, settings.frameRate)) errors.push("Subtitle segments must fit within the composition duration.");
      if (settings && segment && Number.isFinite(segment.startSeconds) && Number.isFinite(segment.endSeconds) && roundToFrame(segment.endSeconds, settings.frameRate) <= roundToFrame(segment.startSeconds, settings.frameRate)) errors.push("Each subtitle must cover at least one frame at the selected frame rate.");
      if (segment?.sceneNumber !== undefined && !scenes.some((scene) => scene.sceneNumber === segment.sceneNumber)) errors.push("A subtitle refers to a scene that no longer exists.");
    }
    if (settings) for (let index = 1; index < ordered.length; index++) {
      if (roundToFrame(ordered[index].startSeconds, settings.frameRate) < roundToFrame(ordered[index - 1].endSeconds, settings.frameRate)) {
        errors.push("Subtitle timing overlaps. Adjust the times so segments do not overlap."); break;
      }
    }
  }
  return Array.from(new Set(errors));
}

export function updateSubtitle(segments: SubtitleSegment[], id: string, patch: Partial<SubtitleSegment>): SubtitleSegment[] {
  return segments.map((segment) => segment.id === id ? { ...segment, ...patch, id: segment.id } : segment);
}

export function reorderSubtitle(segments: SubtitleSegment[], index: number, direction: -1 | 1): SubtitleSegment[] {
  const target = index + direction;
  if (index < 0 || target < 0 || index >= segments.length || target >= segments.length) return segments;
  const next = [...segments];
  const current = next[index]; const other = next[target];
  next[index] = { ...other, startSeconds: current.startSeconds, endSeconds: current.endSeconds };
  next[target] = { ...current, startSeconds: other.startSeconds, endSeconds: other.endSeconds };
  return next;
}

export function splitSubtitle(segments: SubtitleSegment[], index: number, newId: string, frameRate = 30): SubtitleSegment[] {
  const original = segments[index];
  if (!original) return segments;
  const words = original.text.trim().split(/\s+/);
  if (words.length < 2) throw new Error("Add at least two words before splitting a subtitle.");
  const middle = Math.ceil(words.length / 2);
  const splitAt = roundToFrame(original.startSeconds + (original.endSeconds - original.startSeconds) / 2, frameRate);
  if (splitAt <= original.startSeconds || splitAt >= original.endSeconds) throw new Error("This subtitle is too short to split at the current frame rate.");
  const next = [...segments];
  next.splice(index, 1,
    { ...original, text: words.slice(0, middle).join(" "), endSeconds: splitAt },
    { ...original, id: newId, text: words.slice(middle).join(" "), startSeconds: splitAt },
  );
  return next;
}

export function mergeSubtitles(segments: SubtitleSegment[], index: number): SubtitleSegment[] {
  if (index < 0 || index + 1 >= segments.length) return segments;
  const left = segments[index]; const right = segments[index + 1];
  const next = [...segments];
  next.splice(index, 2, { ...left, text: `${left.text.trim()} ${right.text.trim()}`.trim(), endSeconds: Math.max(left.endSeconds, right.endSeconds), sceneNumber: left.sceneNumber === right.sceneNumber ? left.sceneNumber : undefined });
  return next;
}

export function estimateLayerCount(script: VideoScript, project: MotionGraphicsProject): number {
  const selected = script.scenes.filter((scene) => project.settings.selectedSceneNumbers.includes(scene.sceneNumber));
  const outputDuration = roundToFrame(project.settings.durationSeconds, project.settings.frameRate);
  const activeScenes = selected.filter((scene) => Math.max(0, scene.startSeconds) < outputDuration && Math.min(outputDuration, scene.endSeconds) > Math.max(0, scene.startSeconds));
  const subtitles = project.subtitles.filter((segment) => segment.sceneNumber === undefined || project.settings.selectedSceneNumbers.includes(segment.sceneNumber));
  const hookLayer = script.hook && script.hook !== script.videoTitle ? 1 : 0;
  const transitionLayers = project.settings.transitionSeconds > 0 ? selected.filter((scene, index) => index > 0 && activeScenes.includes(scene)).length : 0;
  return 2 + hookLayer + activeScenes.length + activeScenes.filter((scene) => scene.onScreenText.trim()).length
    + (project.settings.decorativeElements ? activeScenes.length : 0) + transitionLayers + subtitles.length;
}

export function generateAfterEffectsJsx(script: VideoScript, project: MotionGraphicsProject): string {
  const errors = validateMotionProject(script, project);
  if (errors.length) throw new Error(errors.join(" "));
  const settings = project.settings;
  const [width, height] = COMPOSITION_DIMENSIONS[settings.format];
  const selectedScenes = script.scenes.filter((scene) => settings.selectedSceneNumbers.includes(scene.sceneNumber));
  const payload = {
    title: script.videoTitle, hook: script.hook, duration: roundToFrame(settings.durationSeconds, settings.frameRate), fps: settings.frameRate,
    width, height, preset: MOTION_PRESETS[settings.preset].label, presetKey: settings.preset,
    colors: { background: settings.backgroundColor, primary: settings.primaryColor, accent: settings.accentColor },
    font: settings.fontFamily, fontSize: settings.fontSize, alignment: settings.alignment,
    subtitlePosition: settings.subtitlePosition, animation: settings.animationStyle,
    entrance: settings.entranceSeconds, exit: settings.exitSeconds, transition: settings.transitionSeconds,
    backgroundAnimation: settings.backgroundAnimation, decorative: settings.decorativeElements,
    scenes: selectedScenes.map((scene) => ({ number: scene.sceneNumber, start: scene.startSeconds, end: scene.endSeconds, title: `Scene ${scene.sceneNumber}`, onScreenText: scene.onScreenText, visualDirection: scene.visualDirection })),
    subtitles: project.subtitles.filter((segment) => segment.sceneNumber === undefined || settings.selectedSceneNumbers.includes(segment.sceneNumber)).sort((a, b) => a.startSeconds - b.startSeconds).map((segment) => ({ id: segment.id, start: segment.startSeconds, end: segment.endSeconds, text: segment.text, sceneNumber: segment.sceneNumber, animation: segment.animationPreset || settings.animationStyle })),
  };
  const data = JSON.stringify(payload).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `/* Social.ai Motion Graphics Studio — Adobe After Effects 2023 ExtendScript */
(function () {
  var data = ${data};
  var project = app.project;
  var undoOpen = false;
  function color(hex) { return [parseInt(hex.substr(1,2),16)/255, parseInt(hex.substr(3,2),16)/255, parseInt(hex.substr(5,2),16)/255]; }
  function frameTime(seconds) { return Math.round(seconds * data.fps) / data.fps; }
  function safeTime(seconds) { return Math.max(0, Math.min(data.duration, frameTime(seconds))); }
  function easeKeys(property) {
    try { for (var i = 1; i <= property.numKeys; i++) { var dims = property.value instanceof Array ? property.value.length : 1; var incoming = []; var outgoing = []; for (var d = 0; d < dims; d++) { incoming.push(new KeyframeEase(0, 70)); outgoing.push(new KeyframeEase(0, 70)); } property.setTemporalEaseAtKey(i, incoming, outgoing); } } catch (ignore) {}
  }
  function animate(property, fromValue, toValue, start, end) {
    var a = safeTime(start); var b = safeTime(end);
    if (b <= a) { property.setValue(toValue); return; }
    property.setValueAtTime(a, fromValue); property.setValueAtTime(b, toValue); easeKeys(property);
  }
  function addText(comp, name, value, start, end, y, size, hex, alignment, style) {
    var inTime = safeTime(start); var outTime = safeTime(end);
    if (!value || outTime <= inTime) return null;
    var layer = comp.layers.addText(value); layer.name = name; layer.inPoint = inTime; layer.outPoint = outTime;
    var textProp = layer.property("ADBE Text Properties").property("ADBE Text Document");
    var doc = textProp.value; try { doc.font = data.font; } catch (fontError) { doc.font = "ArialMT"; } doc.fontSize = size; doc.fillColor = color(hex); doc.applyFill = true;
    doc.justification = alignment === "left" ? ParagraphJustification.LEFT_JUSTIFY : alignment === "right" ? ParagraphJustification.RIGHT_JUSTIFY : ParagraphJustification.CENTER_JUSTIFY;
    textProp.setValue(doc);
    var tr = layer.property("ADBE Transform Group"); var pos = tr.property("ADBE Position"); var opacity = tr.property("ADBE Opacity");
    var center = [data.width / 2, y]; var enter = Math.min(data.entrance, (end - start) / 2); var leave = Math.min(data.exit, (end - start) / 2);
    if (style === "slide") { animate(pos, [center[0], center[1] + 48], center, start, start + enter); }
    else if (style === "scale") { animate(tr.property("ADBE Scale"), [75,75], [100,100], start, start + enter); }
    else if (style === "glitch") { animate(pos, [center[0] - 14, center[1]], center, start, start + enter); }
    animate(opacity, 0, 100, start, start + enter);
    if (leave > 0) animate(opacity, 100, 0, end - leave, end);
    return layer;
  }
  function addAccent(comp, name, time, index) {
    var outTime = safeTime(Math.min(data.duration, time + Math.max(1, data.transition * 3)));
    if (outTime <= safeTime(time)) return null;
    var layer = comp.layers.addShape(); layer.name = name; layer.inPoint = safeTime(time); layer.outPoint = outTime;
    var root = layer.property("ADBE Root Vectors Group"); var group = root.addProperty("ADBE Vector Group"); group.name = "Accent geometry";
    var vectors = group.property("ADBE Vectors Group"); var rect = vectors.addProperty("ADBE Vector Shape - Rect");
    rect.property("ADBE Vector Rect Size").setValue([data.width * 0.72, Math.max(3, data.height * 0.003)]);
    rect.property("ADBE Vector Rect Roundness").setValue(data.presetKey === "minimal" ? 0 : 10);
    var fill = vectors.addProperty("ADBE Vector Graphic - Fill"); fill.property("ADBE Vector Fill Color").setValue(color(data.colors.accent));
    layer.property("ADBE Transform Group").property("ADBE Position").setValue([data.width/2, data.height * (index % 2 ? 0.27 : 0.73)]);
    animate(layer.property("ADBE Transform Group").property("ADBE Opacity"), 0, 65, time, Math.min(layer.outPoint, time + Math.max(0.1, data.transition)));
    if (data.backgroundAnimation) animate(layer.property("ADBE Transform Group").property("ADBE Rotation"), -2, 2, time, layer.outPoint);
    return layer;
  }
  function addSceneTransition(comp, time, sceneNumber) {
    if (data.transition <= 0 || time >= data.duration) return;
    var outTime = safeTime(Math.min(data.duration, time + data.transition));
    if (outTime <= safeTime(time)) return;
    var layer = comp.layers.addSolid(color(data.colors.accent), "Scene " + sceneNumber + " · native transition", data.width, data.height, 1, data.duration);
    layer.inPoint = safeTime(time); layer.outPoint = outTime;
    animate(layer.property("ADBE Transform Group").property("ADBE Opacity"), 28, 0, time, time + data.transition);
  }
  function marked(comp, time, label) { try { comp.markerProperty.setValueAtTime(safeTime(time), new MarkerValue(label)); } catch (ignore) {} }
  function findExisting(name) {
    for (var i = 1; i <= project.numItems; i++) { var item = project.item(i); if (item instanceof CompItem && item.name === name && item.comment === "Generated by Social.ai Motion Graphics Studio") return item; }
    return null;
  }
  app.beginUndoGroup("Create Social.ai Motion Graphics"); undoOpen = true;
  try {
    if (!project) { app.newProject(); project = app.project; }
    var baseName = "Social.ai — " + data.title; var compName = baseName; var existing = findExisting(baseName);
    if (existing) { if (!confirm("A Social.ai composition with this title already exists. Create a new copy?")) return; var suffix = 2; while (findExisting(baseName + " (" + suffix + ")")) suffix++; compName = baseName + " (" + suffix + ")"; }
    var comp = project.items.addComp(compName, data.width, data.height, 1, data.duration, data.fps);
    comp.comment = "Generated by Social.ai Motion Graphics Studio";
    comp.bgColor = color(data.colors.background);
    var background = comp.layers.addSolid(color(data.colors.background), "Background · " + data.preset, data.width, data.height, 1, data.duration);
    if (data.backgroundAnimation) animate(background.property("ADBE Transform Group").property("ADBE Scale"), [100,100], [103,103], 0, data.duration);
    addText(comp, "Video title", data.title, 0, Math.min(data.duration, Math.max(2, data.duration * 0.24)), data.height * 0.36, data.fontSize * 1.25, data.colors.primary, data.alignment, data.animation);
    if (data.hook && data.hook !== data.title) addText(comp, "Opening hook", data.hook, Math.min(0.2, data.duration/4), Math.min(data.duration, Math.max(3, data.duration * 0.3)), data.height * 0.46, data.fontSize * 0.72, data.colors.accent, data.alignment, data.animation);
    for (var s = 0; s < data.scenes.length; s++) {
      var scene = data.scenes[s]; var start = Math.max(0, Math.min(data.duration, scene.start)); var end = Math.max(start, Math.min(data.duration, scene.end));
      marked(comp, start, scene.title + (scene.visualDirection ? " — " + scene.visualDirection.substring(0, 100) : ""));
      if (end <= start) continue;
      if (s > 0) addSceneTransition(comp, start, scene.number);
      addText(comp, "Scene " + scene.number + " · title", scene.title, start, end, data.height * 0.2, data.fontSize * 0.65, data.colors.primary, data.alignment, data.animation);
      if (scene.onScreenText) addText(comp, "Scene " + scene.number + " · on-screen text", scene.onScreenText, start, end, data.height * 0.56, data.fontSize * 0.82, data.colors.primary, data.alignment, data.animation);
      if (data.decorative) addAccent(comp, "Scene " + scene.number + " · accent", start, s);
      marked(comp, end, "End Scene " + scene.number);
    }
    var subY = data.subtitlePosition === "top" ? data.height * 0.12 : data.subtitlePosition === "center" ? data.height * 0.78 : data.height * 0.9;
    for (var i = 0; i < data.subtitles.length; i++) {
      var sub = data.subtitles[i]; var subStart = Math.max(0, Math.min(data.duration, sub.start)); var subEnd = Math.max(subStart, Math.min(data.duration, sub.end));
      addText(comp, "Subtitle " + (i + 1) + (sub.sceneNumber ? " · Scene " + sub.sceneNumber : ""), sub.text, subStart, subEnd, subY, data.fontSize * 0.55, data.colors.primary, "center", sub.animation || data.animation);
    }
    marked(comp, data.duration, "Composition end");
    comp.openInViewer();
    alert("Created editable composition: " + comp.name + " (" + data.width + "×" + data.height + " · " + data.fps + " fps · " + data.duration + " sec). Text and shape layers are native After Effects elements.");
  } catch (error) {
    alert("Social.ai could not create the composition: " + error.toString());
  } finally {
    if (undoOpen) app.endUndoGroup();
  }
}());
`;
}
