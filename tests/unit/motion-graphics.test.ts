import { describe, expect, it } from "vitest";
import type { VideoScript } from "@/lib/ai";
import {
  COMPOSITION_DIMENSIONS, MOTION_PRESETS, createDefaultMotionProject, createEstimatedSubtitles,
  estimateLayerCount, generateAfterEffectsJsx, mergeSubtitles, reorderSubtitle, roundToFrame,
  secondsToFrame, splitSubtitle, updateSubtitle, validateMotionProject,
  type MotionGraphicsProject, type SubtitleSegment,
} from "@/lib/ai/motion-graphics";

const script: VideoScript = {
  videoTitle: "Product launch", hook: "A smarter way", scenes: [
    { sceneNumber: 1, startSeconds: 0, endSeconds: 8, durationSeconds: 8, visualDirection: "A product on a desk", cameraDirection: "Slow push", dialogue: "Meet your next favorite tool.", onScreenText: "Made for makers", transition: "Cut" },
    { sceneNumber: 2, startSeconds: 8, endSeconds: 18, durationSeconds: 10, visualDirection: "", cameraDirection: "", dialogue: "Build more with less effort.", onScreenText: "Build more", transition: "Fade" },
  ], completeVoiceOver: "Meet your next favorite tool. Build more with less effort.", callToAction: "Try it today", caption: "Launch day", hashtags: ["#Launch"],
};

function project(): MotionGraphicsProject { return createDefaultMotionProject(script, 18); }
function validSegments(): SubtitleSegment[] { return [{ id: "s1", startSeconds: 0, endSeconds: 2, text: "Meet your next favorite tool.", sceneNumber: 1 }]; }

describe("motion graphics project utilities", () => {
  it("estimates subtitle timing from scene dialogue and configured speaking rate", () => {
    const slower = createEstimatedSubtitles(script, [1, 2], 18, 60, "spoken", 24);
    const faster = createEstimatedSubtitles(script, [1, 2], 18, 120, "spoken", 24);
    expect(slower).toHaveLength(2);
    expect(slower[0]).toMatchObject({ startSeconds: 0, endSeconds: 5, sceneNumber: 1, text: script.scenes[0].dialogue });
    expect(faster[0].endSeconds).toBeLessThan(slower[0].endSeconds);
    expect(slower.every((segment) => segment.startSeconds >= 0 && segment.endSeconds <= 18)).toBe(true);
    expect(slower[1].startSeconds).toBeGreaterThanOrEqual(slower[0].endSeconds);
    expect(slower.every((segment) => Math.round(segment.startSeconds * 24) === segment.startSeconds * 24)).toBe(true);
  });

  it("estimates voice-over-only subtitles across selected scene boundaries", () => {
    const voOnly = { ...script, scenes: script.scenes.map((scene) => ({ ...scene, dialogue: "" })) };
    const subtitles = createEstimatedSubtitles(voOnly, [1, 2], 18, 150);
    expect(subtitles.length).toBeGreaterThan(0);
    expect(subtitles.map((segment) => segment.sceneNumber)).toContain(1);
    expect(subtitles.every((segment) => segment.endSeconds > segment.startSeconds)).toBe(true);
  });

  it("does not invent spoken content and allows on-screen text as an explicit source", () => {
    const silent = { ...script, completeVoiceOver: "", scenes: script.scenes.map((scene) => ({ ...scene, dialogue: "" })) };
    expect(() => createEstimatedSubtitles(silent, [1], 18)).toThrow(/No dialogue or voice-over/);
    expect(createEstimatedSubtitles(silent, [1], 18, 150, "onScreenText")[0].text).toBe("Made for makers");
    const noScreenText = { ...silent, scenes: silent.scenes.map((scene) => ({ ...scene, onScreenText: "" })) };
    expect(() => createEstimatedSubtitles(noScreenText, [2], 18, 150, "onScreenText")).toThrow(/no on-screen text/);
  });

  it("edits, reorders, splits, merges, and validates subtitle segments", () => {
    const segments = [{ ...validSegments()[0], text: "Meet your next favorite tool today" }, { id: "s2", startSeconds: 3, endSeconds: 5, text: "Build more", sceneNumber: 2 }];
    const edited = updateSubtitle(segments, "s1", { text: "Meet your tool" });
    expect(edited[0]).toMatchObject({ id: "s1", text: "Meet your tool" });
    const reordered = reorderSubtitle(segments, 0, 1);
    expect(reordered.map((segment) => segment.id)).toEqual(["s2", "s1"]);
    expect(reordered.map((segment) => segment.startSeconds)).toEqual([0, 3]);
    const split = splitSubtitle(segments, 0, "s1b");
    expect(split).toHaveLength(3);
    expect(split[0].endSeconds).toBe(split[1].startSeconds);
    expect(mergeSubtitles(split, 0)).toHaveLength(2);

    const motion = project(); motion.subtitles = validSegments();
    expect(validateMotionProject(script, motion)).toEqual([]);
    motion.subtitles.push({ id: "s2", startSeconds: 1, endSeconds: 3, text: "Overlap" });
    expect(validateMotionProject(script, motion)).toContain("Subtitle timing overlaps. Adjust the times so segments do not overlap.");
    motion.subtitles[1] = { id: "s2", startSeconds: -1, endSeconds: 22, text: "Out of range" };
    expect(validateMotionProject(script, motion).join(" ")).toMatch(/non-negative start time/);
    expect(validateMotionProject(script, motion).join(" ")).toMatch(/fit within the composition duration/);
  });

  it("validates composition format, frame rate, duration, presets, and invalid project data", () => {
    expect(COMPOSITION_DIMENSIONS).toEqual({ landscape: [1920, 1080], vertical: [1080, 1920], square: [1080, 1080] });
    expect(Object.keys(MOTION_PRESETS)).toEqual(["kinetic", "cinematic", "futuristic", "minimal", "glitch"]);
    const motion = project(); motion.settings.frameRate = 29 as 24;
    expect(validateMotionProject(script, motion)).toContain("Frame rate must be 24, 25, 30, or 60 fps.");
    motion.settings.frameRate = 30; motion.settings.durationSeconds = 0;
    expect(validateMotionProject(script, motion)).toContain("Composition duration must be between 1 and 600 seconds.");
    expect(validateMotionProject(script, {} as MotionGraphicsProject).length).toBeGreaterThan(0);
  });

  it("rounds timestamps consistently to frames", () => {
    expect(roundToFrame(1.016, 24)).toBe(1);
    expect(secondsToFrame(1.5, 30)).toBe(45);
    const fractional = project(); fractional.settings.durationSeconds = 18.016;
    const generated = generateAfterEffectsJsx(script, fractional);
    const data = JSON.parse(generated.match(/var data = (\{[\s\S]*?\});\n  var project/)![1]);
    expect(data.duration).toBe(18);
  });

  it("generates structured ExtendScript with editable layers, markers, timing, and safely escaped Unicode text", () => {
    const motion = project();
    motion.settings.format = "vertical"; motion.settings.frameRate = 25; motion.settings.preset = "futuristic";
    motion.settings.backgroundColor = MOTION_PRESETS.futuristic.backgroundColor;
    motion.settings.primaryColor = MOTION_PRESETS.futuristic.primaryColor;
    motion.settings.accentColor = MOTION_PRESETS.futuristic.accentColor;
    motion.settings.animationStyle = "slide"; motion.settings.selectedSceneNumbers = [1, 2];
    motion.subtitles = [{ id: "u1", startSeconds: 1.2, endSeconds: 3.6, text: `Quote: "it's \\ ready\nこんにちは — café 🚀`, sceneNumber: 1 }];
    const source = generateAfterEffectsJsx(script, motion);
    const dataMatch = source.match(/var data = (\{[\s\S]*?\});\n  var project/);
    expect(dataMatch).not.toBeNull();
    const data = JSON.parse(dataMatch![1]);
    expect(data).toMatchObject({ width: 1080, height: 1920, fps: 25, duration: 18, preset: "Futuristic" });
    expect(data.subtitles[0].text).toContain("こんにちは");
    expect(source).toContain("app.beginUndoGroup");
    expect(source).toContain("project.items.addComp");
    expect(source).toContain("comp.layers.addText");
    expect(source).toContain("comp.layers.addSolid");
    expect(source).toContain("comp.layers.addShape");
    expect(source).toContain("comp.markerProperty.setValueAtTime");
    expect(source).toContain("Scene \" + sceneNumber + \" · native transition");
    expect(source).toContain("function animate(property, fromValue, toValue, start, end)");
    expect(source).toContain("new KeyframeEase(0, 70)");
    expect(source).toContain("A Social.ai composition with this title already exists");
    expect(source).not.toMatch(/eval\s*\(/);
    expect(() => new Function(source)).not.toThrow();
    expect(estimateLayerCount(script, motion)).toBe(2 + 1 + 2 + 2 + 2 + 1 + 1);

    motion.subtitles[0].text = "Long text 🙂 ".repeat(400);
    const longSource = generateAfterEffectsJsx(script, motion);
    const longData = JSON.parse(longSource.match(/var data = (\{[\s\S]*?\});\n  var project/)![1]);
    expect(longData.subtitles[0].text).toBe(motion.subtitles[0].text);
  });

  it("refuses to generate JSX for invalid segment timing or empty text", () => {
    const motion = project(); motion.subtitles = [{ id: "bad", startSeconds: 3, endSeconds: 2, text: "" }];
    expect(() => generateAfterEffectsJsx(script, motion)).toThrow(/Subtitle text cannot be empty/);
    expect(() => generateAfterEffectsJsx(script, motion)).toThrow(/end time after its start/);
  });

  it("exports only selected scenes and their subtitle segments", () => {
    const motion = project();
    motion.settings.selectedSceneNumbers = [2];
    motion.subtitles = [
      { id: "first", startSeconds: 1, endSeconds: 2, text: "Scene one", sceneNumber: 1 },
      { id: "second", startSeconds: 9, endSeconds: 10, text: "Scene two", sceneNumber: 2 },
    ];
    const source = generateAfterEffectsJsx(script, motion);
    const data = JSON.parse(source.match(/var data = (\{[\s\S]*?\});\n  var project/)![1]);
    expect(data.scenes.map((scene: any) => scene.number)).toEqual([2]);
    expect(data.subtitles.map((segment: any) => segment.id)).toEqual(["second"]);
    expect(estimateLayerCount(script, motion)).toBe(2 + 1 + 1 + 1 + 1 + 1);
  });
});
