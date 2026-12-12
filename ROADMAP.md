# Short Studio implementation roadmap

This is a multi-release plan for the 50 proposed improvements, not a commitment
to implement them all in one change. Numbers below match the original idea list.
Deliver independently useful milestones and keep the existing local-first
workflow working throughout.

**Current delivery scope: Phase 4 is complete; Phase 5 is underway.** Later phases remain planned.

## First milestone: subtitle delivery

**Completed: #3, SRT/VTT export and optional caption burn-in.**

- Serialize saved caption cues onto the full video's timeline using scene frame
  counts, including gaps and scenes without captions.
- Download SRT and WebVTT from prepared Studio jobs; save sidecars beside rendered
  MP4s for both Studio and CLI workflows.
- Add a persistent project setting controlling burned-in captions, separate from
  the existing preview-only visibility control.
- Preserve that setting through preview, export, reopening, editable drafts,
  browser saves, and CLI storyboard/project workflows.
- Keep captions on when older files omit the setting. Disabling burn-in must not
  delete caption text or timing.
- Test timestamps, text escaping, file/API output, import/export round trips, and
  rendered output with and without captions.

This milestone reuses existing caption timings. It does **not** add speech
recognition or claim to improve alignment accuracy.

Verification includes subtitle serialization tests, API/file checks, prepared
project round trips, and comparing actual rendered frames with burn-in disabled
and with the legacy default. Browser checks cover saved-setting persistence,
editable-draft round trips, reopening/re-exporting, download responses, and
native WebVTT parsing. Lint/type checks and the production build pass.
The Snyk scan could not run because its tool and CLI are unavailable.

## Caption appearance

**Completed: #2's preset and appearance-control step.**

Classic preserves the existing default; Documentary, Bold social, and Minimal
add project-wide styles with font, size, colour, outline, and position overrides.
Persistence covers prepared projects, storyboards, editable drafts, browser saves,
and exports. Preview and rendering use the same appearance resolver.

Fonts use local system stacks; custom font packaging belongs to brand kits.
Word-by-word karaoke is explicitly deferred to the #1 alignment work: the current
phrase cues do not supply trustworthy word timestamps. This follow-up remains
part of #2 rather than being considered delivered by the preset controls.

Verification covers legacy opening emphasis, validated overrides, project
round trips, and different actual rendered frames for custom styles. Browser
checks cover keyboard controls, wrapping, persistence after reload, and editable
draft-to-export round trips.

## Safe-area guides

**Completed: #23, configurable preview-only guides.**

An opt-in overlay follows the preview canvas, including fullscreen. Four
percentage margins can be adjusted and reset; the default margins are suggestions,
not official platform specifications. Guide settings are temporary preview state,
not project metadata, and reset on reload. The export composition remains separate
from the browser-only overlay.

Verification covers the render-tree boundary, keyboard adjustments and reset,
non-empty maximum-margin bounds, 320px-wide controls, both preview scopes,
fullscreen alignment, playback, and reset after reload. The same frame from two
actual MP4 exports, made with guides off and on, is identical.

## Pronunciation dictionary

**Completed: #4, project-wide spoken aliases.**

Local and paid speech generation use a validated dictionary while keeping the
written narration and generated caption text unchanged. Studio previews the spoken
text and warns before invalidating affected recordings and their caption timing.
Unchanged scenes retain their assets; existing recordings remain available to undo.
Paid resume rejects changed spoken inputs before any further provider requests.

Verification covers Unicode boundaries, literal punctuation, non-cascading phrase
matching, validation limits, persistence, and paid-resume preflight including
legacy voice caches. Browser checks cover editing, Cancel/Undo/Redo, reload,
editable-draft round trips, a 320px-wide modal, and discarding a voice response
after the dictionary changes. Real Kokoro generation receives the observed
substituted input; prepared projects and exported subtitles retain the original
written words. An actual MP4 export, lint/type checks, and production build pass.

## Audio mixing

**Completed: #5, opt-in project-wide audio mixing.**

Uses the existing FFmpeg engine for narration gain, signal-driven music ducking,
and clipping protection. Preview and export share that processor; single-scene
preview uses the corresponding section of the full mix. Original recordings and
settings are preserved, with bypass and unchanged defaults for older projects.

Verification includes 21 focused tests, lint/type checks, and a production build.
Actual audio checks cover ducking, pauses, silence, gain, frame-exact duration,
limiter peaks, and preview/export parity. A boosted test MP4 had no full-scale
samples and differed from preview RMS by less than 0.04%. Browser checks cover
errors/retry, stale-response rejection, bypass, both scopes, 320px-wide controls,
reload, editable drafts, and prepared folder/job round trips. Caption-only edits
and scope changes reuse the existing mix.

**Deferred decision:** #1 audio alignment still needs engine/model approval.
WhisperX with a local English alignment model is the proposed option; no new
alignment dependencies or model downloads have been installed. Karaoke remains
dependent on that work.

## Waveform timeline

**Completed: #10, recording inspection and caption timing edits.**

Decodes the selected scene's original recording locally in the browser, without
new dependencies. The waveform follows the scene boundary, trimming longer audio
or padding with silence. Timing handles support 0.01-second keyboard adjustments,
stay within neighbouring cues, preserve untouched data, and commit one undoable
change per gesture. Opening the editor pauses the main preview; closing it stops
cue audition.

Verification includes 28 focused tests, lint/type checks, and a production build.
Browser checks cover errors/retry, cancellation and stale decoding after a source
replacement, Undo/Redo, keyboard and drag editing, audition cleanup, empty cues,
outdated recordings, 320px layouts with long text, and reuse of an existing audio
mix. Timing survives reload, editable drafts, and prepared-project round trips.
Actual MP4 frames before, during, and after edited cues agree with the saved
timings, which are also preserved in exported SRT/VTT.

Phase 1's automatic alignment and dependent karaoke remain deferred pending
engine/model approval; they are not considered complete.

Later milestone status is recorded under each phase.

## Delivery rules

- Defaults and existing project files remain compatible; introduce explicit
  migrations if a future change cannot be additive.
- Keep paid requests opt-in. Retries, variants, batches, and upgrades must explain
  possible charges and must not silently repeat an ambiguous paid submission.
- Preserve original assets and user edits; show what regeneration invalidates.
- Validate the actual output, not only the UI or a successful HTTP response.
- Do not store provider secrets in project files, caches, logs, or export bundles.
- Each milestone includes directly related docs and focused regression tests.
- Use existing tooling first. New models, services, dependencies, and distribution
  frameworks require an explicit choice at the relevant milestone.
- Do not begin multiple large milestones in the same patch.

## Foundation track: run alongside every phase

These are delivery safeguards, not features to postpone until the end.

| Idea | Work                               | Completion criteria                                                                                                                                       |
| ---- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #46  | Browser end-to-end tests           | Deterministic import, edit, voice replacement, save/reopen, and export journeys run without real paid requests; failures include useful diagnostics.      |
| #47  | Visual/render regression tests     | Fixed media and selected frames detect caption, framing, and layout regressions; intentional changes have reviewable baselines.                           |
| #48  | Project-format compatibility tests | Fixtures from supported older formats reopen without losing metadata, media, or settings; incompatible versions receive explicit errors.                  |
| #49  | Failure-injection tests            | Cancellation, timeouts, partial writes, invalid checkpoints, and interrupted paid submissions demonstrate safe recovery and no silent duplicate charging. |

Start with tests directly required by the first milestone. Select a permanent
browser test runner before expanding #46; do not add a broad test platform merely
to finish the subtitle change.

**Completed: #48, project-format compatibility tests.** Fixtures cover
unversioned projects/storyboards and version 1 prepared projects. Import tests
verify that source notes, captions, transitions, rights metadata, and media
bytes survive, while unsupported versions and missing prepared assets are
rejected.

**Completed: #47, visual/render regression tests.** A deterministic four-colour
card now checks sampled pixels from a rendered landscape MP4 and verifies its
1920x1080 output. Existing fixed-media render tests also exercise caption
appearance, focal framing, transitions, and motion at selected frames.

**Completed: #49, failure-injection tests.** Tests cover job cancellation before
slot release, provider timeouts without credential leakage, malformed recovery
checkpoints, failed atomic writes without temporary-file residue, and ambiguous
fal submissions that must not be retried automatically.

**Completed: #46, browser end-to-end tests.** Playwright runs a deterministic
import, edit, narration replacement, save/reopen, and MP4-export journey without
paid endpoints. Failures retain a browser trace for diagnosis.

## Phase 1: captions, narration, and finishing quality

Depends on existing prepared-project timing and the foundation track.

| Idea | Work                        | Completion criteria                                                                                                                                                                                                      |
| ---- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #3   | Subtitle delivery           | First-milestone criteria above pass; completed outputs and legacy prepared projects can supply valid SRT/VTT.                                                                                                            |
| #2   | Caption presets and styling | Styles are saved with the project and match preview/export; font loading, wrapping, contrast, and safe placement are tested.                                                                                             |
| #23  | Platform safe-area guides   | Configurable guides overlay preview only; users can adjust margins without baking guides into the video.                                                                                                                 |
| #1   | Audio-aligned captions      | A selected alignment engine processes the actual recording, preserves reviewed wording where supported, and produces validated ordered timings. Benchmark representative recordings before choosing a quality threshold. |
| #4   | Pronunciation dictionary    | Per-project pronunciation overrides affect generated speech without silently changing displayed captions; unsupported providers explain their limits.                                                                    |
| #5   | Audio mixing                | Narration loudness controls and music ducking match preview/export; clipping and silence are handled and users can bypass processing.                                                                                    |
| #10  | Waveform timeline           | Users can inspect recordings and edit cue timing against waveforms; edits remain valid and undoable.                                                                                                                     |

Suggested sequence: #3, #2/#23, choose the #1 engine, then #4/#5/#10.
Alignment needs a decision about local engine, model download size, licensing,
languages, hardware support, and whether remote alignment is ever allowed.

## Phase 2: selective regeneration and recovery

Depends on project compatibility tests. Design asset identity and invalidation
before exposing more regeneration buttons.

**Compatibility gate: baseline tests added.** Committed unversioned prepared-project
and storyboard fixtures are imported with their assets and checked for preserved
captions, timing, and narration. Version 1 defaults remain accepted; unsupported
versions are rejected. Add further fixtures when changing project formats.

**Completed: #26, dependency-aware regeneration rules.** A shared scene-patch
helper marks the existing recording stale only when narration or the selected
local voice changes; the previous recording, captions, and visual remain intact
for undo. Tests confirm caption-only and visual changes reuse audio and timing,
and narration changes no longer export the stale timing. Pronunciation edits
continue to invalidate only affected spoken inputs. Rules are documented in the
README. No new regeneration controls, scene history, or artifact cache were
introduced; those remain separate work.

**Completed: #16, per-scene visual regeneration.** Single-scene image or clip
generation uses the reviewed prompt and selected provider, requires explicit
charge approval, shares Studio's generation lock, and applies the new asset only
after a successful response. Failed generation leaves the existing visual
untouched.

**Completed: #27, scene version history.** Explicit snapshots retain complete
scene metadata and self-contained media, with a five-version per-scene limit,
comparison, restore, and deletion. Deleting a scene clears its history. Restore
is one undoable draft edit and preserves voice invalidation when a pronunciation
change made the current recording stale. Browser validation confirms saved media
remains available after its source changes.

**Completed: #30, granular local recovery.** Studio persists the reviewed board
before direct media preparation, checkpoints each completed visual and narration
stage, and resumes only when settings, model-file signatures, processing
sources, and artifact hashes match. Visual and raw narration outputs are written
atomically, so interrupted work does not promote partial files.

**Completed: #35, generation cache.** Local visuals and narration are reused
across jobs when their reviewed content, settings, model-file signatures,
dependency manifests, pinned local-runtime setup, processing sources, and
relevant FFmpeg version match. Cached artifacts are content-verified and restored
atomically. Users can bypass the shared cache while retaining same-job recovery,
or explicitly clear only the reusable cache; the clear action shares Studio's
generation lock. Tests cover cache integrity, replacement, cleanup boundaries,
API authorization, and lock behavior.
The Snyk scan could not run because its tool and CLI are unavailable.

**Recovery hardening:** Replacing a visual also clears clip edits that may not
fit the new media. Completed job state becomes visible only after its final
status is saved, while the shared generation slot remains held; this avoids
reporting completion while a competing request can still receive a transient
busy response.

| Idea | Work                          | Completion criteria                                                                                                                                |
| ---- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| #26  | Dependency-aware regeneration | Narration, voice, timing, visual, and style changes have documented invalidation rules; unrelated valid assets are reused.                         |
| #16  | Per-scene visual regeneration | A scene can replace its image or clip without changing narration or other scenes; failure leaves the previous visual usable.                       |
| #27  | Scene version history         | Users can compare and restore coherent versions of narration, prompts, media, and timings; retained assets have clear ownership and cleanup rules. |
| #30  | Granular local recovery       | Valid completed local stages survive cancellation/restart; incomplete or incompatible artifacts are detected instead of reused blindly.            |
| #35  | Generation cache              | Cache identity includes content, settings, model/version, and relevant processing versions; force-regenerate and cache cleanup are explicit.       |

Checkpoint formats and asset fingerprints are shared by #26, #30, and #35.
Paid interruption tests cover fal submissions that may have been accepted before
an interruption; preserve this no-automatic-resubmit behavior.

## Phase 3: editing, branding, and output formats

Depends on Phase 1's style persistence and Phase 2's invalidation rules.

**Completed: #6, clip trimming and playback.** Scene video settings persist
in/out points, speed, and loop-or-freeze behavior. Input duration is checked
before the export project is saved; clip edits do not change narration duration,
captions, or the project timeline. Preview and export share the Remotion video
playback path, and the prepared project keeps the editable settings. Legacy clips
retain their original full-scene behavior. Tests verify the exported frames use
the selected segment, playback speed, looping, and the final frozen frame.
The Snyk scan could not run because its tool and CLI are unavailable.

**Completed: #21, reusable brand kits.** Users can save and apply browser-local
kits containing a colour palette, image logo, caption appearance, and optional
title/end cards. Applied branding persists in editable drafts and prepared
projects; logos are embedded as a portable project asset. Cards overlay the
opening and closing scenes without changing scene duration, narration, or
subtitle timing. Applying a kit leaves scene-specific content and edits intact.
Caption fonts use the existing system stacks; custom font files are not
distributed. Focused tests cover schema validation, project/storyboard imports,
scene-preserving application, and actual rendered opening/end-card frames.
Browser checks cover kit save/apply/delete, draft persistence, and prepared
project export/import. The Snyk scan could not run because its tool and CLI are
unavailable.

**Completed: shared layout/timeline foundation.** A single model defines the
portrait, square, and landscape canvas dimensions and assigns contiguous
frame-based scene ranges. Preview seeking, Remotion composition timing,
render-duration metadata, and subtitle offsets use these shared calculations.
The existing portrait canvas and output duration remain unchanged; this
foundation does not yet expose aspect-ratio controls. Focused layout tests and
the existing subtitle and rendered-video checks pass.

**Completed: #22, multiple aspect ratios.** Projects and editable drafts persist
portrait, square, or landscape output. The selected canvas is shared by the
preview player and Remotion export, while legacy projects default to portrait.
Browser checks verified all three preview shapes and persistence; rendered
output metadata verifies square exports at 1080x1080.

**Completed: #7, crop/focal-point editing.** Each scene can save a horizontal
and vertical focal point, shared by preview and export for images and video.
Controls reset cleanly to centered framing, and replacing a visual clears its
crop. Schema/import/export tests cover valid and invalid ranges; rendered
fixtures verify that changing the focal point preserves different subjects at
portrait, square, and landscape ratios.

**Completed: #8, pan-and-zoom editing.** Each scene can keep the legacy
automatic movement, disable motion, or save custom start/end pan and zoom with
an intensity setting. The same frame-based transform drives preview and export,
and validated settings survive project/storyboard imports and export requests.
Rendered tests cover custom and no-motion behavior at all three output ratios.

**Completed: #9, transitions.** Cuts are the default. Fades start from black,
and crossfades blend over the previous scene's final visual frame. The first
scene has no outgoing frame and fades from black instead. Both effects run inside
the incoming scene; they do not overlap scene audio, shorten the project, or
shift subtitles. Single-scene preview uses the same visual without adding the
previous scene to its seekable timeline. One-frame transitions behave as cuts.

**Completed: #24, export quality presets.** Compact, Standard, High quality,
and Custom expose output dimensions and H.264 CRF. Settings survive project
and draft round trips, keep the chosen aspect ratio, and do not affect timing.
The Studio export test checks actual MP4 dimensions, codec, and CRF.

**Completed: #25, cover editor.** Completed Studio exports can supply any
rendered frame for a cover. The editor previews the crop and optional text,
and downloads a separate PNG at the MP4's dimensions. A browser check verified
frame selection, crop and text changes, and PNG dimensions.

| Idea | Work                       | Completion criteria                                                                                                                     |
| ---- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| #6   | Clip trimming and playback | In/out points, speed, looping, and freeze behavior validate against media duration and match the rendered clip.                         |
| #7   | Crop/focal-point editing   | Saved framing preserves the selected subject at each supported output ratio and matches preview/export.                                 |
| #8   | Pan-and-zoom editing       | Start/end framing and motion intensity are saved per scene; a no-motion option is supported.                                            |
| #9   | Transitions                | Cuts, fades, and crossfades have defined overlap rules; duration, audio, and global subtitle timing remain consistent.                  |
| #21  | Brand kits                 | Reusable fonts, colours, logos, caption styling, and title/end cards can be applied without silently overwriting scene-specific edits.  |
| #22  | Multiple aspect ratios     | Portrait, square, and landscape compositions use a shared layout model; preview, crop tools, exports, and captions agree.               |
| #24  | Export quality presets     | Presets expose their resolution/encoding settings, preserve an advanced override path, and are verified against actual output metadata. |
| #25  | Cover editor               | Users select a frame, crop it, add text, and download a correctly sized cover without altering the video.                               |

Before #9/#22, define a shared timeline/layout model. Do not independently compute
transition overlaps or output geometry in the preview, renderer, and subtitle
exporter. Font and artwork redistribution must respect their licences.

## Phase 4: storytelling and reusable visuals

Depends on storyboard review, Phase 2 scene versions, and spending controls for
paid variants. One-off scene comparisons are capped and require explicit
request-count and billing disclosure; #37's ledger should precede paid batch or
unattended multi-candidate generation.

**Completed: #12, editable story structures.** Local and paid topic planning
offer question-to-explanation, myth-to-evidence, example-to-lesson, and
process-in-sequence templates, plus bounded editable beat guidance in Studio and
the CLI. Structure instructions guide new scripts rather than supplying fixed
copy; generated storyboards remain editable, and changing or cancelling the
planning controls does not rewrite a reviewed storyboard.

**Completed: #13, per-scene duration budgets.** Local and paid topic planning
divide a chosen total duration into editable scene budgets. The measured speech
duration is stored separately from timeline length, so Studio can compare it
with the budget without changing or truncating the recording. Budgets and
measurements persist through storyboard, editable-draft, and prepared-project
imports/exports; outdated recordings suppress stale comparisons.

**Completed: #17, shared art direction.** Local and paid storyboards retain a
shared visual direction alongside scene-specific overrides. Review and scene
editing expose both levels, and paid visual generation, local illustration,
and per-scene regeneration apply the effective direction. Project and draft
imports/exports preserve the settings; changing direction does not replace
existing media automatically.

**Completed: #14, selected-text rewrites.** Studio can rewrite a selected
narration excerpt with the configured local script model and an optional
instruction. The original and suggestion are compared before an explicit apply;
only the selected range is replaced, and edits made while generation runs make
the suggestion stale rather than overwriting newer narration.

**Completed: #11, local hook alternatives.** Local storyboard review can generate
three distinct openings with the configured script model. Users compare them
with the current opening and explicitly keep it or choose an alternative before
media generation; only scene one's narration changes, and later-scene narration
changes invalidate stale options.

**Completed: #15, source-to-storyboard.** Local and paid planners accept pasted
source passages and links; source text and per-scene review status persist
through drafts, imports, and exports. Models are prompted to cite supplied
material and flag unsupported claims. Editing narration or source notes clears
verification. Studio intentionally does not fetch URLs or verify facts.

**Completed: #18, reference images.** Scene-level image regeneration accepts one
PNG, JPEG, or WebP reference up to 10 MB for selected Google Gemini
image-generation models. The UI discloses provider transfer, ownership, privacy,
and per-request billing before explicit consent. Studio strips image metadata
through local JPEG normalization, discards the temporary upload, and does not
save references in projects. Other provider integrations and automatic price
estimates are not included.

**Completed: #19, visual candidate comparison.** Image regeneration asks users
to approve two or three sequential provider requests, states that Studio cannot
estimate provider-specific prices, and preserves the existing scene image while
they compare results. Choosing a candidate applies only that image; closing the
comparison keeps the original and releases unselected object URLs. Clip
regeneration remains a single request.

**Completed: #20, reusable media library.** The browser-local library stores
independent copies of scene images and MP4 clips with searchable name, tag,
attribution, and licence metadata. Reusing an item copies it into the project;
deleting a library entry does not remove a project's copy. Project and editable
draft exports preserve the media and its rights notes. Library contents are not
uploaded or automatically transferred to another browser.

| Idea | Work                        | Completion criteria                                                                                                                               |
| ---- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| #11  | Hook alternatives           | Users compare several openings, keep the existing story, and approve the chosen variant before generating media.                                  |
| #12  | Story structure templates   | Templates define editable beat structures, not rigid finished scripts; user content survives switching or cancelling.                             |
| #13  | Duration budgeting          | Planned scene budgets are compared with measured speech duration; shortening or extending requires an explicit action.                            |
| #14  | Selected-text rewrites      | Rewrites affect only selected text, support comparison/undo, and do not silently overwrite subsequent edits.                                      |
| #15  | Source-to-storyboard        | Pasted sources persist with each scene's review status; edits reset it. No URL fetching.                                                          |
| #17  | Consistent art direction    | Shared visual instructions are recorded with each scene's generation settings; a scene can deliberately override them.                            |
| #18  | Reference images            | Gemini image models accept one bounded user reference; upload, privacy, rights, and billing limits are disclosed before consent.                  |
| #19  | Visual candidate comparison | Users approve a capped request count, see billing uncertainty, choose a candidate without losing the original, and discard unselected candidates. |
| #20  | Reusable media library      | Scene visuals are searchable by metadata, retain attribution/licence notes, and copy safely across project moves and library deletion.            |

Source support does not imply automated fact verification. Build a review aid,
not an unsupported truth or plagiarism score.

## Phase 5: operations, models, and resource management

Parts can move earlier when they unblock other phases. Queue work depends on
Phase 2 recovery; batch generation depends on queue and preflight controls.

**Completed: #36, generation preflight.** Paid generation now resolves the
selected provider/model and local or remote endpoint without making provider
calls, then requires a second explicit start action after showing per-stage
operations, reuse behavior, and user-entered cost assumptions. Local generation
discloses its local model work, cache behavior, direct-render requirements, and
unestimated compute/storage costs before starting.

**Completed: #37, cost ledger.** Paid jobs persist request attempts separately
from normalized provider-reported token counts, when the response exposes them,
and from user-entered per-request rates and the resulting estimate. Parallel
attempt/report updates are serialized to prevent lost counts. Confirmed billing
is explicitly unavailable; no token total or estimate is presented as an
invoice. The ledger contains no prompts, credentials, or raw provider payloads.

**Completed: #39, provider activity log.** Paid provider operations record
redacted stage, provider, model, outcome, and duration events in the saved job.
Only the newest 250 events are retained; prompts, credentials, endpoint URLs,
and raw provider errors are excluded.

**Completed: #40, diagnostics wizard.** Generate → System diagnostics checks
the Studio runtime, FFmpeg tools, Remotion browser cache, and configured local
generation runtimes and model files. Missing dependencies include relevant
manual setup guidance. Checks are read-only: they do not install packages,
download models, change settings, or contact paid providers; users review and
confirm setup actions themselves.

**Completed: #34, timing breakdown and estimates.** Completed jobs show measured
elapsed time and script, media, and render stage durations; paid provider
activity retains per-operation durations. Paid preflight estimates use matching
provider/model history, while local estimates use matching completed runs for
the configured models, generation settings, and hardware. Estimates show the
median and observed range, are explicitly not guarantees, and remain unavailable
until matching history exists. Resuming a job starts a fresh stage-timing record
and does not count the partial retry as a complete local-generation sample.

**Completed: #38, storage dashboard.** Generation history separates configured
model paths, app caches, job intermediates/recovery data, and final video and
subtitle outputs. It reports app-relative cleanup targets and measured sizes,
does not follow model-path symlinks, and bounds configured-model scans. Clearing
the reusable cache checks that its size still matches the reviewed preview;
deleting a job identifies that exact job directory and its final/intermediate
sizes. Configured model files and browser-saved projects are not deleted here.

**Completed: #31, model manager.** Studio inventories the pinned Gemma, SD-Turbo,
and Kokoro model files with expected sizes, capabilities, provenance, licences,
and current local-setting usage. Downloads require explicit licence acceptance,
are restricted to trusted HTTPS sources, and verify pinned hashes before
installation. Removal warns about configured dependencies and deletes only
verified managed files; unknown, modified, and symlinked paths are preserved.
The existing setup scripts also ask for licence confirmation and verify
downloaded files. Runtime packages remain a separate setup responsibility.

**Completed: #32, hardware-aware suggestions.** Local model settings show a
starting point based on detected platform, architecture, logical processor
count, and installed memory. The documented Apple Silicon baseline suggests
illustrated SD-Turbo; lower-memory or low-thread-count Apple Silicon and
undocumented platforms suggest animated diagrams and explain the visual
trade-off. Suggestions are never applied automatically, all settings remain
editable, and the UI states
that these heuristics do not measure GPU memory or guarantee performance.

**Completed: #33, quick-draft mode.** Local generation can create an explicitly
labelled quick draft using animated diagrams and a Compact 540p render. After
review, an explicit upgrade turns each approved diagram into an illustration,
reuses narration and timing, and renders at Standard 1080p. The preflight names
the additional local image-generation work and storage, and confirms that no
paid provider requests are made. Interrupted upgrades preserve the reviewed
storyboard and completed local stages for resume.

| Idea | Work                           | Completion criteria                                                                                                                          |
| ---- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| #36  | Generation preflight           | Shows local/remote destinations, work to regenerate/reuse, capabilities, and cost assumptions before starting.                               |
| #37  | Cost ledger                    | Attempts, usage reported by providers, and estimates are distinct; missing billing data is never presented as a confirmed cost.              |
| #39  | Provider activity log          | Redacted stage/provider/model/outcome/timing events help diagnose failures without storing credentials or prompts by default.                |
| #34  | Timing breakdown and estimates | **Complete:** measured job/stage times and historical estimates match providers, models, settings, and hardware where relevant.              |
| #40  | Diagnostics wizard             | **Complete:** checks runtime and configured local-generation dependencies with actionable, read-only guidance.                               |
| #31  | Model manager                  | **Complete:** pinned model metadata and usage, explicit licence acceptance, verified downloads, and dependency-aware, checksum-safe removal. |
| #32  | Hardware-aware suggestions     | **Complete:** measured platform/RAM/CPU heuristics, untested-platform warnings, explicit application, and visible trade-offs.                |
| #33  | Quick-draft mode               | **Complete:** labelled animated/540p drafts upgrade explicitly to illustrated/1080p while reusing narration; extra local work is disclosed.  |
| #28  | Job queue                      | **Complete:** One worker; queued work persists, can be reordered/cancelled, and never saves tab-only credentials.                            |
| #29  | Batch topics                   | Imports create reviewable storyboards; batch media generation requires approval and enforces limits at execution time.                       |
| #38  | Storage dashboard              | **Complete:** separates model/cache/job storage and previews exact app-managed cleanup targets without deleting model or browser data.       |

Decision: require credentials to be re-entered after restart; do not persist
provider secrets or use an OS keychain. Paid queue items preserve provider/model
choices and wait for explicit re-entry. Local generation and exports resume
automatically. Queueing preserves one active worker; do not expand concurrency
until memory limits, cancellation, and provider rate limits are tested.

## Phase 6: series, languages, and publishing

Depends on reusable settings, metadata, caption alignment, output formats, and
preflight controls. Keep publishing integrations optional.

| Idea | Work                           | Completion criteria                                                                                                                                             |
| ---- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #41  | Series presets                 | Episodes share vocabulary, narrator, structure, and style while retaining per-episode overrides and asset attribution.                                          |
| #42  | Publishing package             | A portable bundle includes video, subtitles, cover, editable publishing text, and source credits with no credentials.                                           |
| #43  | Multilingual variants          | Approved scripts are translated for review, language-compatible voices/alignment are selected, and recordings get new timings without overwriting the original. |
| #44  | Upload as draft                | Select one platform first; approved OAuth scopes, secure token storage, explicit uploads, and recoverable failures precede further integrations.                |
| #45  | Performance-informed iteration | Optional imported metrics retain their source/date and limitations; comparisons do not claim causality or promise virality.                                     |

Choose the first publishing platform and its API constraints before #44.
Translation requires human review; visual reuse must account for language-specific
text, cultural context, and timing.

## Phase 7: desktop distribution

Depends on stable local services, diagnostics, model management, project storage,
and end-to-end tests.

| Idea | Work                     | Completion criteria                                                                                                              |
| ---- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| #50  | Packaged Mac application | Installation, launch, shutdown, updates, model storage, diagnostics, and uninstall behavior are tested on a clean supported Mac. |

Choose the desktop framework only after prototyping integration with Node,
FFmpeg, Python, and Remotion. Review bundled dependency licences, signing and
notarization requirements, update verification, and user-data retention. A local
desktop package does not implicitly add a public/hosted server mode.

## Milestone completion checklist

1. Confirm the next bounded scope and any outstanding technology/product choices.
2. Specify input/output contracts and backwards compatibility before editing.
3. Implement the complete path, including persistence, preview, export, and errors.
4. Add focused tests that fail without the feature and cover relevant edge cases.
5. Run relevant tests and `pnpm check`; build and browser-check frontend changes.
6. Run the configured security scan when available; disclose blocked validation.
7. Update documentation and this roadmap with verified completion and limitations.
8. Review the diff before committing; commits and publication require a separate request.
