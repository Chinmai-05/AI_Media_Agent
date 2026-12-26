import { VideoScript, VideoScriptScene } from "@/lib/ai";

export function updateScriptScene(script: VideoScript, index: number, field: keyof VideoScriptScene, value: string | number): VideoScript {
  return { ...script, scenes: script.scenes.map((scene, i) => i === index ? { ...scene, [field]: value } : scene) };
}

export function reorderScriptScene(script: VideoScript, index: number, direction: -1 | 1): VideoScript {
  const target = index + direction;
  if (index < 0 || index >= script.scenes.length || target < 0 || target >= script.scenes.length) return script;
  const scenes = [...script.scenes];
  [scenes[index], scenes[target]] = [scenes[target], scenes[index]];
  return { ...script, scenes: scenes.map((scene, i) => ({ ...scene, sceneNumber: i + 1 })) };
}

export function addScriptScene(script: VideoScript): VideoScript {
  const start = script.scenes.at(-1)?.endSeconds || 0;
  const scene: VideoScriptScene = { sceneNumber: script.scenes.length + 1, startSeconds: start, endSeconds: start + 5, durationSeconds: 5, visualDirection: "", cameraDirection: "", dialogue: "", onScreenText: "", transition: "Cut" };
  return { ...script, scenes: [...script.scenes, scene] };
}

export function removeScriptScene(script: VideoScript, index: number): VideoScript {
  if (script.scenes.length <= 1 || index < 0 || index >= script.scenes.length) return script;
  return { ...script, scenes: script.scenes.filter((_, i) => i !== index).map((scene, i) => ({ ...scene, sceneNumber: i + 1 })) };
}

export function applyRegeneratedSection(current: VideoScript, generated: VideoScript, section: keyof VideoScript | keyof VideoScriptScene, sceneIndex?: number): VideoScript {
  if (sceneIndex !== undefined) {
    const updatedScene = generated.scenes[sceneIndex];
    if (!updatedScene || !current.scenes[sceneIndex]) return current;
    const field = section as keyof VideoScriptScene;
    const updated = { ...current.scenes[sceneIndex], [field]: updatedScene[field] };
    return { ...current, scenes: current.scenes.map((scene, index) => index === sceneIndex ? updated : scene) };
  }
  const field = section as keyof VideoScript;
  return { ...current, [field]: generated[field] };
}
