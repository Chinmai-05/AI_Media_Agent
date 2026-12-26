# Video Script Generator

Open **AI Content Studio → Video Script Generator**, or select **Video Script Generator** in the dashboard. Enter a topic and audience, configure platform, purpose, duration, tone, language, CTA, and optional brand/keyword/instruction details. This feature uses the existing `AI_TEXT_PROVIDER` selector. Gemini, OpenAI, and OpenRouter use `AI_TEXT_MODEL` and `AI_TEXT_API_KEY`; Groq uses the server-only `GROQ_API_KEY` and optional `GROQ_MODEL`. It requires workspace Live mode and never returns a sample or demo script.

OpenRouter is supported as a text provider alongside Gemini and OpenAI. Configure `AI_TEXT_PROVIDER="openrouter"`, `AI_TEXT_API_KEY`, and `AI_TEXT_MODEL` in the server environment to use it for initial generation and regeneration. The OpenRouter MiniMax free model may be retired or rate limited; choose an available model in `AI_TEXT_MODEL` when needed.

OpenRouter campaign and script calls use an 8,192-token output cap and do not opt into reasoning output. Empty responses are retried at most three times only when the finish metadata does not indicate that the output limit was reached. Limit-exhausted responses include finish and usage diagnostics so the request can be shortened or the configured model's output limit reviewed.

Groq uses the Chat Completions API. Configure `AI_TEXT_PROVIDER="groq"`, `GROQ_API_KEY`, and optionally `GROQ_MODEL`; the default is `openai/gpt-oss-20b`. Check [Groq's current model catalogue](https://console.groq.com/docs/models) when choosing another model. Requests use JSON mode, a bounded 8,192-token output cap, and non-streaming responses. Groq errors are reported directly; Social.ai does not switch providers automatically. Groq text generation is separate from the Colab Stable Diffusion image-generation provider.

The generated title, hook, scene timing, visual/camera direction, dialogue, on-screen text, transitions, complete voice-over, CTA, caption and hashtags are editable. Add/remove/reorder scenes, regenerate selected sections, copy the assembled script, and save it. Save creates a persistent workspace draft; later edits update the same record. Saved scripts can be loaded, duplicated, and deleted from the Video Script Drafts list, which is also linked from Posts & Drafts. The creator can edit/delete their draft; workspace owners and admins can manage drafts from other members. Workspace viewers cannot create, edit, or delete drafts.

## Database

The SQLite schema adds a `VideoScriptDraft` table with workspace and creator relations, idempotency key, brief metadata, serialized structured script, caption, hashtags and timestamps. Apply the additive migration to an existing database with:

```powershell
npx prisma db execute --file prisma/migrations/20261020153000_create_video_script_drafts/migration.sql --schema prisma/schema.prisma
npm run db:generate
```

The current project database has received this migration. It preserves existing post and media records. The project configures SQLite; `schema.postgresql.prisma` mirrors the new model for the optional PostgreSQL setup.

## Motion Graphics Studio

Open or generate a script in the existing Video Script Generator, edit its scenes and spoken text, then continue to **Motion Graphics Studio** below the editor. Select the scenes to include. Subtitle generation uses selected scene dialogue when present, otherwise it divides the existing complete voice-over into sentence segments. Choose **On-screen text** explicitly when no spoken content exists; Social.ai does not invent dialogue. Regenerating subtitles changes only the subtitle list.

The script-based timing is an estimate based on speaking words per minute and scene durations. It is not synchronized to recorded speech, and this iteration does not perform audio transcription or alignment. Edit segment text and times, add/remove/reorder segments, split a segment at its midpoint, or merge adjacent segments. Segment times and composition duration snap to the nearest frame at the selected frame rate during JSX generation. Overlaps and segments shorter than one output frame are rejected before export.

Choose one of the Kinetic Typography, Cinematic, Futuristic, Minimal, or Glitch presets, then adjust composition format, frame rate, duration, colors, font, alignment, subtitle placement, animation durations, and decorative elements. Select scenes and subtitles remain editable. Settings and subtitle edits are saved within the existing `VideoScriptDraft.briefJson` field with the script; no additional database model or migration is needed. Older drafts without motion settings open with defaults.

Kinetic Typography uses scale entrances and bold purple accents; Cinematic uses soft fades and warm highlights; Futuristic uses sliding entrances and cyan accents; Minimal uses restrained fades and a light neutral canvas; Glitch uses a short offset entrance with rose accents, built with native layer motion rather than a plugin effect. Preset selection applies its initial palette and text motion, which can then be customized.

The export summary reports composition dimensions, frame rate, duration, preset, included scenes and subtitle segments, and expected layer count. **Generate After Effects JSX** creates and downloads a `.jsx` file locally without another AI request. The ExtendScript creates a new composition with native background solids, text layers, shape accents, keyframe animation, and scene markers. It prompts before creating a second composition with the same generated title. It does not create footage or render the final video.

In Adobe After Effects 2023, use **File → Scripts → Run Script File…** and choose the downloaded JSX. The composition can then be edited in the After Effects timeline and rendered using After Effects. Text uses the selected font if installed, with Arial as the intended fallback; font files are not embedded. No paid third-party plugins are used. If a font is substituted, install it or choose a locally available family. Exported JSX has not been executed inside After Effects as part of this project validation.

### Troubleshooting and limitations

- An export blocked by validation needs a selected scene, supported frame rate/format, valid colors, and non-overlapping subtitle times within the composition duration.
- Empty spoken content requires adding script dialogue/voice-over or selecting on-screen text as the subtitle source.
- Long subtitle text may extend beyond the visible composition area; split it into shorter segments and review the generated composition.
- Scene visual directions become marker descriptions and typography-focused graphics. The exporter does not synthesize or attach video footage.
- Audio-synchronized subtitles require a future audio alignment/transcription implementation; estimated timestamps must be aligned to the actual recording by the editor.

