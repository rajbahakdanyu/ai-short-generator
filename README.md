# Short Studio

Turn a topic into a narrated, captioned portrait video on your Mac. Studio writes the script, illustrates the scenes, generates the voiceover and exports an MP4. The local workflow needs no API key.

## Make your first Short

**1. Install once.** On an Apple Silicon Mac with Homebrew, open Terminal in this repository’s folder. You need Node.js 26.13.1 or newer, pnpm 12, Python 3.12 and FFmpeg. If you need those tools, run:

```sh
brew install node python@3.12 ffmpeg
npm install --global pnpm@12
```

Then install Studio and its local models. The first setup downloads several gigabytes and needs an internet connection. Before downloading, the setup scripts show the applicable model terms and ask you to confirm; downloaded model files are checked against pinned integrity hashes.

```sh
pnpm setup:local
```

**2. Open Studio.** Run this command each time you want to use the app. Leave the terminal running and open [Short Studio](http://127.0.0.1:5173/) in your browser.

```sh
pnpm studio
```

**3. Generate a video.** Click **Start with a topic** in the welcome panel, or choose **Generate → Local generation**. Try “How do fireflies glow?” Choose a target duration and audience, confirm that you will fact-check the narration, then click **Create storyboard to review**. Edit the script, visual prompts, or diagram details before generating media. To keep the previous one-step workflow, choose **Skip review and generate MP4** instead. Local models can state incorrect facts, and Studio does not verify claims, so review the script before you publish. When the render finishes, click **Download MP4**. You can find the result again under **Generate → Generation history**.

Choose a story structure (question, myth, example, or process) and optionally edit its beat guidance before planning. These controls affect new storyboards only; reviewed scenes remain editable and are not changed when you switch or cancel.

For a faster first preview, enable **Quick draft** before planning. It uses animated diagrams and a Compact 540p render instead of generating images. After reviewing the result, open its storyboard and explicitly choose **Upgrade approved storyboard** to generate local illustrations for the reviewed scenes, reuse narration and timing, and render at Standard 1080p. The upgrade uses additional local compute and storage but makes no paid provider requests.

During local storyboard review, generate three opening alternatives with the configured local script model. Compare them with the current opening, then explicitly keep it or choose an alternative before preparing media. Only the opening scene is replaced; if narration changes after generating options, generate a fresh set before continuing.

Local and paid topic planning also accept a total target duration. The planner divides that into editable per-scene budgets; after narration is recorded, Studio compares the measured speech duration with each budget. Budgets are guidance only: recordings are never silently cut off.

Set a shared art direction when planning local or paid visuals, then add a per-scene override in storyboard review or the scene inspector. The shared direction and overrides travel with project exports and are applied when generating or regenerating visuals.

Local and paid storyboard planning accept optional pasted source passages and links. The script model is prompted to cite supplied material in each scene and flag unsupported claims for review; source text and per-scene review status are saved with the project. Studio does not fetch URLs or verify facts. Compare each narration with its sources and mark it verified in the scene inspector; changing its narration, source notes, or shared source material clears that status.

**Want to explore first?** The editor opens with a narrated black-hole sample. Click Play in the preview to watch it, select a scene to edit it, or click **Export MP4** to render the current draft. To try just the editor and sample before downloading models, install Node.js, pnpm and FFmpeg, then run `pnpm install --frozen-lockfile` and `pnpm studio`. The first export may download the rendering browser.

Choose **Generate → System diagnostics** to check Studio's Node.js, FFmpeg, Remotion browser cache, and the dependencies and model files configured for local generation. Diagnostics only inspect availability; they do not install packages, download models, change settings, or contact paid providers. Review and confirm any suggested setup action yourself before running it.

**Generate → Generation history** shows configured model sizes, caches, job intermediates, and final video/subtitle sizes separately. Deletion confirmations name the exact app-managed folder and its measured size; Studio does not delete configured model files or browser-saved projects and media-library data from this screen.

Choose **Generate → Job queue** to review waiting work, move jobs up or down, or cancel them. Studio runs one generation/export job at a time; submitting while another job is active adds it to the queue. Local generation and exports can resume automatically after a Studio restart. Paid jobs keep their provider/model choices but never save API keys; after a restart, open the queue and explicitly re-enter the required credentials before that job can continue.

### Make an animated developer explainer

Choose **Generate → Local generation → Video format → Animated explainer**. Enter a prompt such as “Explain how a request travels from a browser through a load balancer to a server” and click **Generate MP4**. The local writer plans the narration, diagram labels and connections. Moving shapes show sequences, branching or merging while Kokoro narrates. Each scene is saved as a video clip, so you can reopen the prepared project in Studio.

From the terminal:

```sh
pnpm generate --local-topic "Explain how a load balancer routes requests" --format animated
```

## Where to go next

- [Edit scenes, captions and audio](#edit-a-short-in-studio)
- [Generate from the terminal or switch local models](#generate-from-the-terminal)
- [Use your own script and visuals](#make-a-short-with-chatgpt-and-local-narration)
- [Configure optional paid providers](#generate-from-a-topic-with-paid-providers)
- [Implementation roadmap](ROADMAP.md)

## Edit a Short in Studio

- Add, rename, reorder, or delete scenes. Drop a still image or MP4 into each scene's **Visual** field.
- For MP4 clips, set in/out points and playback speed in **Scene details**, then choose whether the clip loops or freezes on its last frame. These settings are saved with the project and shared by preview and export.
- Pick a **Local voice** for each scene, then use **Generate voice** and **Play** to audition it. Heart is the default. Narration or voice edits mark the recording as outdated and keep the old edit in undo history. Voice replacement resets cue timing after confirmation. Upload your own recording or edit duration and individual cues in **Scene details**. Install Kokoro with `pnpm setup:voice` if it is missing. The bundled sample can preview and export without installing Kokoro.
- Select **Full Short** in the preview to play and scrub across scenes, or **Scene** to focus on the selected shot. The preview uses the same Remotion composition as export and plays available narration and the optional soundtrack.
- Use **Export MP4** to render and download the video. The saved project and MP4 live under `output/studio-*/`. Use the soundtrack volume control to set its level in preview and export.
- Completed jobs show measured elapsed time and stage durations. Paid preflight and local generation can show typical and observed timing ranges from matching completed jobs; local estimates match the hardware and generation settings. These historical estimates are guides, not guarantees, and appear only after matching runs exist.
- Set **Export quality** in the Scenes panel: Compact uses a 540-pixel short edge, while Standard and High quality use 1080 pixels at different H.264 quality settings. Custom lets you choose a 540-, 720-, or 1080-pixel short edge and a CRF from 14 to 32. Lower CRF retains more detail. These saved settings leave the preview, subtitles, and video duration unchanged.
- After exporting, choose **Edit cover** to pick a rendered frame, zoom and position the crop, and add optional text. **Download cover PNG** saves a separate still at the MP4's resolution. You can reopen completed exports from Generation history to make another cover without re-rendering.
- Turn off **Burn captions into MP4** in the Scenes panel for a clean video. This saved project setting affects both preview and export without deleting captions. The preview's caption icon still hides captions only in the preview.
- Set a scene's **Transition in** to Cut, Fade from black, or Crossfade. A crossfade blends the incoming visual over a still of the previous scene's final frame. The first scene fades from black instead. Transitions use the incoming scene's existing frames, so narration, subtitle timestamps, and total duration stay in place.
- Expand **Caption appearance** to choose Classic, Documentary, Bold social, or Minimal subtitles. Adjust the system font, size, text colour, outline, and position for the whole project. Styles are saved with projects and editable drafts and are shared by preview and export. Choosing another preset resets the overrides; **Reset caption appearance** restores the original look.
- Choose **Project → Brand kits** to save and reuse a colour palette, logo, caption appearance, and optional title/end cards. Applying a kit changes only project-wide branding and caption styling; scenes, narration, media, and timing stay untouched. Kits are saved locally in this browser. Applied settings travel with prepared projects and editable drafts; the logo is embedded in the exported project. PNG, JPEG, and WebP logos up to 10 MB and 4096 pixels per side are accepted and normalized for export. Cards overlay up to two seconds of the opening and closing scenes (split when a project has only one scene), without extending the video or shifting audio and subtitles. Fonts use the existing sans-serif, serif, and monospace system stacks; custom font files are not bundled.
- Open **Safe-area guide settings** beside the preview caption button to show a guide and adjust its four margins. Guides follow the video in fullscreen and never appear in exports.
- Use **Pronunciations** in the Scenes panel to add spoken aliases without rewriting the script. Review the spoken preview and the warning about affected recordings before applying changes.
- Enable **Audio mix** below the soundtrack controls to adjust narration volume, duck music during speech, and protect the combined signal from clipping. Switch it off to bypass this additional processing.
- Expand **Captions** in the scene inspector and open **Waveform timeline** to inspect the original recording, select a cue, and drag its start/end timing handles. Arrow keys provide 0.01-second precision; each gesture is undoable from **Project** after closing the window.

**Project → Open project folder** opens a folder containing `storyboard.json` or a prepared `project.json` and `assets/`. For a prepared project, Studio reuses the narration, captions, and scene lengths when exporting. For a storyboard, put the referenced stills and clips inside the selected folder.

Use **Project → Save a copy** to keep a named copy in the browser. Studio also saves a recovery copy before replacing the active draft. Open those copies from **Saved projects**, or use **Download editable draft** and **Open editable draft** to move a project with its media between browsers. Undo and redo are available from the Project menu.

Use **Media library** in a scene's Visual controls to save or reuse local images and MP4 clips. Search by name, tags, attribution, or licence; each stored file is limited to 100 MB. Reusing an item copies it into the project with its rights notes, so deleting the library copy does not affect the project. Project and editable-draft exports carry those notes with the media. The library itself stays in this browser; it does not upload media.

For paid generation, start with **Generate → Paid generation → Storyboard only**. Open the storyboard from the result dialog, review the claims, and add references in **Sources and verification notes**. Return to the generation dialog to prepare the current storyboard or generate its MP4. Choose still illustrations or cinematic portrait clips through [fal WAN 2.7](https://fal.ai/models/fal-ai/wan/v2.7/text-to-video/api). Video generation uses the entered fal key or `FAL_KEY`. The dialog shows the number of generation requests and can enforce a spending estimate based on rates you enter. Studio records attempted generation requests and checks the estimated limit again on retries. You can raise the total estimate limit before resuming. Actual billing comes from the provider.

Before a paid run starts, **Review preflight** resolves the selected providers and models, identifies each local or remote destination, and lists the operations and whether this new run can reuse media. It makes no provider calls; credentials are not included in the result. Review the cost estimate separately: entered rates are assumptions, and provider billing may differ. Local generation also shows a preflight summary of script, scene-media, narration, cache reuse, and MP4 work; it does not estimate local processing time or resource use.

Custom API endpoints require an explicit key when entered in Studio and must use HTTPS outside loopback. Asset downloads from providers require public HTTPS. Keys entered in Studio are kept in tab memory and excluded from job and project files. Leave fields blank to use `.env` settings or provider defaults. Paid queue entries require keys to be re-entered after restart, even when `.env` defaults are configured.

**Generate → Generation history** shows job status and disk size and lets you reopen or explicitly delete output. A job's status separates request attempts from token usage reported by providers, when available, and from charge estimates based on rates you entered. Studio cannot confirm provider billing; token counts and estimates are not bills. The bounded provider activity list records stage, provider, model, outcome, and duration, but not prompts, credentials, or raw provider errors. Failed or stopped paid jobs can resume from their saved storyboard and reuse completed assets. Local generation saves the reviewed storyboard before media preparation, then resumes only per-scene images, diagrams, and narration whose settings, model-file signatures, processing code, and saved content hashes still match. Compatible local outputs are also reused across jobs; enable **Force regenerate local media** to bypass that shared cache. **Clear reusable cache** in Generation history deletes only those shared cache files, not saved jobs or their recovery stages. Failed local exports can retry rendering once the prepared project exists. Re-enter any tab-only provider settings after a reload. Stopping an active job halts local processing and new requests; cancelling a queued job removes it without starting it. Work already accepted by the provider may finish and incur charges. If Studio stops while a fal video request is being submitted, the next resume stops before sending the request again because the first attempt may already be billed. Check your fal dashboard, then resume again to submit a new request.

Studio listens on loopback. The editor and local MP4 export make no paid API calls. Studio accepts up to 256 MB per upload and 64 MB per file. Visuals support up to 4096 pixels per side. Prepared projects support up to 100 scenes, two minutes per scene, and ten minutes total.

For a production frontend build, run `pnpm build` followed by `pnpm studio:preview`.

### Caption appearance

Classic preserves the original larger, warm-coloured opening caption until you override its size or text colour. The other presets use one appearance throughout. Colours should be checked against each scene; documentary and minimal presets include a dark backing, while bold captions use an outline.

Sizes and edge distances are measured on the 1080 x 1920 output canvas. Fonts use sans-serif, serif, or monospace system stacks, so no font download is needed; exact glyphs can vary between operating systems. Caption line breaks are preserved and long words wrap. Word-by-word karaoke highlighting is deferred until audio alignment supplies word timings.

The same optional `captionStyle` object works in CLI storyboards and prepared projects:

```json
{
  "captionStyle": {
    "preset": "documentary",
    "fontFamily": "serif",
    "fontSize": 64,
    "color": "#ffffff",
    "outlineWidth": 2,
    "outlineColor": "#03050c",
    "position": "bottom",
    "edgeOffset": 300
  }
}
```

All fields are optional. Font sizes support 28-120 pixels, outlines 0-8 pixels, and edge offsets 0-800 pixels. Position is `top`, `middle`, or `bottom`; the edge offset is ignored for `middle`. SRT/VTT files remain plain caption text with timing rather than carrying the video's appearance.

### Waveform caption timing

Waveforms are decoded locally in the browser only when the editor is opened. They show the original recording, not the mixed soundtrack. The display follows the scene's duration: longer recordings are cropped visually and any time after the recording ends is silent. Loading or decoding failures show an explicit error and Retry rather than an empty waveform.

Select a caption cue and adjust its two timing handles against the waveform. Dragging previews the change; releasing saves one undoable edit. Boundaries cannot cross another cue or leave the scene, and the untouched boundary, caption text, recording, and scene length are preserved. **Play selected cue** auditions that part of the original recording. Opening the waveform pauses the main video preview; closing it stops the audition.

Timing edits use the existing saved caption cues, so they survive reload, editable drafts, project imports, and MP4/SRT/VTT export. Exact numeric timing fields remain available in the caption editor. Outdated recordings must be regenerated first; invalid caption text or timing must be corrected before using the waveform handles. This is a manual timing aid, not automatic audio alignment.

### Regeneration and asset reuse

Changing narration or the selected local voice marks an existing recording outdated without deleting it. The outdated recording and its old caption timings remain available for undo, but are excluded from preview and export. Replacing the recording resets its old timing. Pronunciation edits invalidate only scenes whose spoken text changes and do not rewrite their displayed narration. Visual prompts and media are independent: editing a prompt leaves the current visual in place, and replacing a visual does not invalidate narration or captions. Caption edits, scene timing, caption appearance, and audio-mix settings do not invalidate source recordings.

Select a range in a scene's narration and choose **Rewrite selection** to request a rewrite from the configured local script model. Add an optional instruction, compare the original with the suggestion, and explicitly apply it; only the selected range is replaced. If the narration changes before applying, the suggestion is marked stale. Applying a rewrite is undoable.

Use **Regenerate** beside a scene visual to create alternatives using its reviewed visual prompt. For images, choose two or three candidates; Studio makes that many sequential provider requests, discloses the request count and uncertain provider billing, then lets you compare the results and explicitly choose one. The current image is preserved until selection; closing the comparison discards the unselected temporary candidates. Clip regeneration remains a single request and applies only after a successful response. Clip generation uses fal and needs `FAL_KEY` or a key entered for that request. Cancellation after provider submission may still incur a charge.

For image regeneration, attach one PNG, JPEG, or WebP reference up to 10 MB when using a selected Google Gemini image-generation model. Before sending, Studio displays the provider, privacy, ownership, size, and billing limits and requires approval. It re-encodes the image locally to JPEG, strips metadata, and deletes the temporary upload after the request; reference images are not saved in the project. Studio does not estimate provider-specific image prices.

Use **Scene history** to save up to five complete snapshots before making changes, compare a saved snapshot with the current scene, and restore it as one undoable edit. Snapshots keep private copies of their image/video and narration in this browser's IndexedDB so they remain restorable after those assets change. Delete individual versions or clear the history to free storage. Deleting a scene also clears its saved versions; undoing scene deletion does not restore that separate history.

### Audio mixing

Mixing is opt-in. Projects without an enabled `audioMix` setting keep their existing playback and export behavior. Narration volume supports 0-200% (100% is unchanged; 0% mutes narration). The existing soundtrack volume control sets the music's base level.

With **Duck music during speech** enabled, the actual recording drives a compressor that lowers music under audible narration and recovers during pauses. It does not use caption timings. Muted or silent narration does not duck music. The mix keeps music looping and fading over the full timeline, including when previewing a single scene.

An enabled mix includes a lookahead limiter with 2 dB of headroom before encoding. It prevents boosted or combined tracks from exceeding the mix ceiling without shifting caption timing; it cannot repair a recording that was already clipped. Bypassing the mix restores the existing tracks and levels, not an unprocessed version of speech that was normalized when generated.

Preview and export use the same local FFmpeg processing, with no extra model or dependency. Changing audio, duration, or mix settings briefly pauses the preview while a new mix is prepared. Caption-only edits do not restart mixing. Errors offer **Retry audio mix** rather than silently playing an unprocessed substitute. Generation and export wait for preview processing to finish.

Original recordings are kept. Missing or outdated voices remain silent in preview; regenerate them to audition the finished mix. Export regenerates those voices before mixing. Mix settings survive browser saves, editable drafts, folder/job imports, and exports; temporary mixed tracks are rebuilt rather than replacing the source recordings.

CLI storyboards and prepared projects accept the same optional settings:

```json
{
  "audioMix": { "enabled": true, "narrationVolume": 0.8, "duckMusic": true },
  "musicVolume": 0.15
}
```

Use the existing `--music` option to add a soundtrack when preparing a CLI storyboard. `narrationVolume` defaults to 1 and `duckMusic` to true when mixing is enabled; set `enabled` to false to bypass the mix while retaining its settings.

### Pronunciation dictionary

The optional project-level `pronunciations` array maps written terms to plain spoken aliases:

```json
{
  "pronunciations": [{ "text": "SQL", "sayAs": "sequel" }, { "text": "C++", "sayAs": "C plus plus" }]
}
```

Matching ignores case, respects word boundaries (so `SQL` does not match inside `MySQL`), and treats punctuation literally. Phrases use their exact spacing. The leftmost, longest matching phrase wins; replacements never trigger other rules. Up to 50 entries are supported, with 80 characters of written text and 200 characters per alias. Expanded spoken narration must still fit 4,000 characters per scene.

Kokoro and the configured paid speech providers receive the substituted text; scripts and newly generated captions keep the original written narration. These are spelling/spoken-text hints, not IPA or SSML support, so the provider still determines the exact pronunciation. Existing recordings are not altered just by rendering a prepared project.

In Studio, applying changes marks only affected recordings out of date, including uploaded recordings. The dialog explains that regeneration or export uses the selected local Kokoro voice and rebuilds captions from the original narration, replacing manual caption edits. The old audio remains in the draft until replaced; **Project → Undo** restores the previous draft. Unaffected scenes keep their recordings and timing.

The dictionary survives browser saves, editable drafts, folder/job imports, and exports. CLI storyboards and reviewed local/paid storyboards also accept it. Add it before preparing a paid storyboard's voices: resuming a job after its spoken text changes fails before further paid requests, rather than silently reusing or replacing checkpointed speech. Script-generation models do not invent dictionary entries.

### Safe-area guides

Guides are off by default. Each margin supports 0-45% of the video width or height, keeping a non-empty safe region even at the largest settings. The suggested margins are a starting point, not official TikTok, Reels, or Shorts specifications: platform controls, caption lengths, and layouts change. Check your intended publishing app before relying on a placement.

These are temporary preview preferences, independent of the project and its caption appearance. They reset on reload and are not saved in project files or editable drafts. Guides scale with the video, including fullscreen, and do not block playback controls.

### Download subtitles

Prepared projects offer **Download SRT** and **Download VTT** in the generation/export dialog, including projects reopened through **Generation history**. Subtitle files use the final saved scene durations and caption cues on the full video timeline. They remain available when caption burn-in is off, and the exported video player can display the VTT as an optional caption track. Storyboard-only jobs need to be prepared first.

Every successful render also writes `short.srt` and `short.vtt` beside `short.mp4`, including CLI renders. To disable burn-in when using `--storyboard` or `--render`, add `"showCaptions": false` at the top level of the storyboard or prepared project's JSON file. Files without this setting keep captions enabled.

These exports do not improve estimated timing: review the cues before publishing. Times are rounded to milliseconds; blank cues or timings too short to represent produce an explicit error rather than silently disappearing.

VTT preserves literal markup such as `<b>` as caption text. SRT is written as plain text, but some SRT players interpret HTML-style tags; use VTT when that distinction matters.

## Generate from the terminal

The same local workflow runs from the terminal:

```sh
pnpm generate --local-topic "How do fireflies glow?"
```

The CLI prints the output path. Use `--target-duration 60 --scenes 4 --style "Watercolour" --kokoro-voice bf_emma` to customise generation, or add `--prepare-only` to stop before rendering.
Use `--story-template myth --story-beats "State the claim. Check the evidence. Explain the correction."` to guide its outline.
Paid CLI planning also accepts `--art-direction "Watercolor with a muted blue palette"`; local planning uses `--style` for its shared illustration direction.

### Switch models on your Mac

Open **Generate → Local model settings**. Enter paths to models you have downloaded. Absolute paths, paths starting with `~/`, and paths relative to the repository work. Studio remembers the model selections in this browser. Clear a path and leave the field to restore its bundled default.

Use **Generate → Model manager** to inspect the bundled Gemma, SD-Turbo, and Kokoro files, their expected sizes, capabilities, sources, pinned revisions, licences, and current usage. Downloads require reviewing and accepting the linked terms, are never automatic, and are verified before installation. Removal warns when a model is configured and deletes only files that still match the manager's pinned checksums. The manager handles model files; use `pnpm setup:local` for the local runtimes and packages.

The **Local models** settings tab also shows a starting-point suggestion based on the detected platform, architecture, logical processor count, and installed memory. The documented Apple Silicon setup gets the SD-Turbo catalog/three-scene suggestion; lower-memory, low-thread-count, or undocumented platforms are directed toward animated diagrams, with the illustration trade-off shown. Suggestions never change settings until you choose **Apply suggestion**, and every setting remains manually editable. This is a conservative heuristic, not a GPU benchmark or a guarantee; matching completed-run timing estimates are more useful for actual performance.

| Stage         | What to select                                                                                                                                                                                                                                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Script        | A llama.cpp-compatible instruction model in GGUF format with an embedded chat template. Select a larger quantisation or model that fits your Mac.                                                                                                                                                                                            |
| Illustrations | A complete local Diffusers text-to-image folder with `model_index.json`, tokenizer, configuration, and safetensors weights. Choose **SD-Turbo** for the bundled model (2 steps), **Standard Stable Diffusion** for a conventional SD model (25 steps, 512 × 768), or **Standard SDXL** for a conventional SDXL model (25 steps, 768 × 1024). |
| Narration     | A Kokoro-compatible ONNX model and matching voice bank containing your chosen voice.                                                                                                                                                                                                                                                         |

The same choices are available on the CLI. For example, after downloading the corresponding files:

```sh
pnpm generate --local-topic "How prisms split light" \
  --script-model ~/Models/writer.gguf \
  --image-model ~/Models/sdxl-base --image-preset sdxl
```

Use `--voice-model` and `--voice-bank` for custom Kokoro weights. Each run records its model selections in `local-storyboard.json`.

## Try a local demo

```sh
pnpm generate --demo
```

The demo mixes three bundled black hole illustrations and a moving accretion-disk visualization with bundled neural narration, estimated phrase-level caption timing, and a locally synthesized ambient bed. The narration was generated locally with [Kokoro ONNX](https://github.com/thewh1teagle/kokoro-onnx) using its `af_heart` voice. Running the demo requires neither the model files nor an API key.

## Make a Short with ChatGPT and local narration

1. Run `pnpm setup:voice` once. It uses Python 3.12 and downloads about 340 MB of Kokoro model and voice files into the ignored `.kokoro/` directory.
2. Ask ChatGPT for a script split into scenes and a portrait illustration or clip for each scene. For a roughly 45-second Short, ask for about 100 spoken words across six to eight scenes.
3. Save the images or MP4 clips and a `storyboard.json` together. Visual paths are relative to the storyboard file. Each scene supplies its exact spoken text and either an `image` or a `video`.

```json
{
  "title": "Why do black holes look bright?",
  "scenes": [
    {
      "narration": "If light can't escape a black hole, what is that glowing ring?",
      "image": "scene-1.png"
    },
    {
      "narration": "It's hot gas orbiting outside the event horizon.",
      "video": "scene-2.mp4"
    }
  ]
}
```

```sh
pnpm generate --storyboard path/to/storyboard.json
```

Narration sets the scene length. Clips are cropped to fill the vertical frame and play muted under the narration. A longer clip is trimmed to fit, and a shorter clip loops. Stills retain their pan and zoom.

Append `--music /path/to/track.mp3` to mix a local track under the narration. The final export is a 1080 × 1920, 30 fps H.264 MP4 with AAC audio.

Each run prints a unique directory under `output/` containing the source storyboard, `project.json`, the prepared visuals and narration in `assets/`, and, after rendering, `short.mp4`, `short.srt`, and `short.vtt`. Caption timing is estimated from each scene's narration length. Add `--prepare-only` to stop after creating `project.json` and the media files. You can edit captions in `project.json` and rerender without regenerating narration, or open that folder in Studio.

```sh
pnpm generate --render output/your-project-directory
pnpm check
```

### Local narration voices

The existing Kokoro download includes Heart (`af_heart`), Bella (`af_bella`), Michael (`am_michael`), Fenrir (`am_fenrir`), Emma (`bf_emma`), and George (`bm_george`). Heart remains the default. Emma and George speak British English. The others use American English.

Set `"kokoroVoice": "bf_emma"` on individual scenes in `storyboard.json`, or override the voice for the whole run:

```sh
pnpm generate --storyboard path/to/storyboard.json --kokoro-voice bf_emma
```

## Generate from a topic with paid providers

Copy `.env.example` to `.env`. Set `PAID_PROVIDER` to use a single provider for all three stages, or use `SCRIPT_PROVIDER`, `IMAGE_PROVIDER`, and `VOICE_PROVIDER` to mix providers. Stage settings take precedence. With no provider settings, the CLI uses the existing OpenAI defaults and `OPENAI_API_KEY`.

For example, use OpenRouter for the storyboard, fal for the illustrations, and Kokoro on your Mac for narration:

```dotenv
SCRIPT_PROVIDER=openrouter
OPENROUTER_API_KEY=your_openrouter_key
SCRIPT_MODEL=anthropic/claude-sonnet-4.6

IMAGE_PROVIDER=fal
FAL_KEY=your_fal_key
IMAGE_MODEL=xai/grok-imagine-image

VOICE_PROVIDER=kokoro
```

Studio and the CLI also support editable question, myth, example, and process beat structures for topic-based storyboard planning. Changing the selected structure does not modify an existing reviewed storyboard.

Run `pnpm setup:voice` once for Kokoro, then generate the Short:

```sh
pnpm generate --paid-topic "Why does the Moon look bigger near the horizon?"
```

### Providers by stage

| Provider value                                                                              | Stages               | API key / configuration                                                                                                                                     |
| ------------------------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openai`                                                                                    | Script, image, voice | `OPENAI_API_KEY`                                                                                                                                            |
| `openrouter`                                                                                | Script, image, voice | `OPENROUTER_API_KEY`. Select models listed for the respective Chat, Image, and Speech APIs.                                                                 |
| `google`                                                                                    | Script, image, voice | `GOOGLE_API_KEY` or `GEMINI_API_KEY`. Use Gemini text, Gemini image or Imagen, and Gemini TTS models.                                                       |
| `xai`                                                                                       | Script, image, voice | `XAI_API_KEY`. The native xAI speech endpoint uses `VOICE` as the voice ID.                                                                                 |
| `azure`                                                                                     | Script, image, voice | `AZURE_OPENAI_API_KEY` and `AZURE_OPENAI_BASE_URL` ending in `/openai/v1`. Use deployment names and enable the relevant endpoint.                           |
| `anthropic`                                                                                 | Script               | `ANTHROPIC_API_KEY`                                                                                                                                         |
| `bedrock`                                                                                   | Script               | `AWS_BEARER_TOKEN_BEDROCK` and `AWS_REGION`. Use a Converse model or inference profile ID.                                                                  |
| `mistral`, `groq`, `deepseek`, `perplexity`, `fireworks`, `deepinfra`, `cerebras`, `cohere` | Script               | `MISTRAL_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `PERPLEXITY_API_KEY`, `FIREWORKS_API_KEY`, `DEEPINFRA_API_KEY`, `CEREBRAS_API_KEY`, `COHERE_API_KEY` |
| `gateway`                                                                                   | Script               | `AI_GATEWAY_API_KEY` for Vercel AI Gateway                                                                                                                  |
| `together`                                                                                  | Script, image        | `TOGETHER_API_KEY`                                                                                                                                          |
| `fal`                                                                                       | Image                | `FAL_KEY` and a text-to-image endpoint ID returning an `images` array                                                                                       |
| `replicate`                                                                                 | Image                | `REPLICATE_API_TOKEN` and a model ID in `owner/model` form returning an image URL                                                                           |
| `elevenlabs`                                                                                | Voice                | `ELEVENLABS_API_KEY`, model ID, and voice ID                                                                                                                |
| `kokoro`                                                                                    | Voice                | Local model installed with `pnpm setup:voice`                                                                                                               |
| `compatible`                                                                                | Script, image, voice | An OpenAI-compatible API URL and key for the endpoints you use                                                                                              |

Set `SCRIPT_MODEL`, `IMAGE_MODEL`, and `VOICE_MODEL` to models that support each stage. Set `VOICE` to the provider's voice name or ID for remote narration. Kokoro defaults to Heart. In Studio, select **Kokoro (local)** to pick a different voice, or pass `--kokoro-voice ID` in the CLI when `VOICE_PROVIDER=kokoro`. The same OpenRouter or Google API key can cover multiple stages, with a different model for each.

For custom endpoints, use `<STAGE>_BASE_URL` and `<STAGE>_API_KEY`, replacing `<STAGE>` with `SCRIPT`, `IMAGE`, or `VOICE`. Existing `OPENAI_BASE_URL` and `OPENAI_API_KEY` setups still work with the default provider. Image tuning accepts `IMAGE_SIZE` for compatible APIs, `IMAGE_ASPECT_RATIO` where supported, and optional JSON `IMAGE_OPTIONS` for model-specific parameters. OpenRouter speech defaults to MP3. Use `VOICE_FORMAT` for a compatible model's supported format.

Add `--plan-only` to call only the script provider and write a storyboard with image prompts:

```sh
pnpm generate --paid-topic "Why does the Moon look bigger near the horizon?" --plan-only
```

Add `--target-duration 60`, `--story-template process`, and optional `--story-beats "Starting point. Key stages. Result."` to guide a paid storyboard. Studio exposes the same controls before submitting the script request.

Add your own images or MP4 clips to that storyboard and finish with `--storyboard` or open the folder in Studio. Add `--prepare-only` to the full paid command to generate images and narration and stop before rendering. The CLI paid route generates still illustrations. To recover a paid CLI run with a saved storyboard, use `pnpm generate --resume-paid output/your-project` with the original provider settings. Captions and rendering run locally in every mode. Studio only calls paid APIs when you submit **Generate from topic**. The demo, storyboard, and rerender commands make no paid API calls.

## Code checks

Run `pnpm check` for Biome linting, import organisation, formatting checks, and TypeScript type checking. Use `pnpm lint` to run only the linter or `pnpm format` to format files in place. Run `pnpm exec biome check --write .` to also organise imports and apply safe fixes.

Run `pnpm test` for caption, project format, provider, and Studio recovery tests with mocked paid calls. The integration test uses local FFmpeg. Run `pnpm generate --demo` to exercise the full MP4 render.

Run `pnpm exec playwright install chromium` once, then `pnpm test:e2e` for the deterministic browser journey covering import, editing, narration replacement, save/reopen, and MP4 export. It uses no paid endpoints and retains a Playwright trace on failure.

Biome uses its recommended rules and enforces React hook checks, type-only imports, unused code checks, and explicit `node:` imports. Generated output, render caches, and local model files are excluded.

### Demo illustration prompts

The four bundled JPEGs in `demo/` were created with the built-in ImageGen tool. Each prompt used vertical, full-bleed cinematic science-documentary framing with natural film grain and a quiet lower quarter for captions. The palette used deep navy, black, and white-hot amber, with no lettering or logos.

1. A tilted close-up of a stellar black hole with a bright asymmetric amber disk bent over and under the dark shadow.
2. A side-on close-up of turbulent incandescent gas, with intricate copper and ivory filaments in orbital flow.
3. A distant black hole warping a cool-blue background starfield into slender, duplicated arcs around the shadow.
4. A deep-space wide shot with a thin, asymmetric golden arc and a vast field of cold stars.

The moving demo shot is adapted from NASA Goddard Space Flight Center and Jeremy Schnittman’s [Black Hole Accretion Disk Visualization](https://svs.gsfc.nasa.gov/13326/).

## Licensing

Studio uses [Remotion](https://www.remotion.dev/) to preview and render video. Remotion has its own license, and some companies need a paid company license. Read the [Remotion license terms](https://www.remotion.dev/license) before you use Short Studio commercially.
