# RPGraph Studio — SillyTavern Regex Scripts for Prompt Presets

**Date:** 2026-11-22
**Repository:** `D:\Games\Silly\RPGraph`
**Status:** Implemented and verified (including final code-review fix pass).

---

## 1. Intent

SillyTavern Chat Completion presets (such as FF6 Micro / MEMX 6.0 FrankenWIRE) bundle `extensions.regex_scripts` alongside their prompt blocks. Those scripts are required for the preset to work end-to-end:

- **Prompt-side scripts (`promptOnly: true`)** strip leaked reasoning/thoughts and old HTML graphics (`<!-- GFX_START -->`, `<internal_states>`) past `minDepth` before sending chat history to the LLM, saving context tokens and preventing reasoning bleed.
- **Display-side scripts (`markdownOnly: true`)** format AI replies for the chat UI — collapsing thoughts and state blocks into `<details>` cards, unfencing `<!-- GFX_START -->` pop-in HTML graphics, styling `<font>` / `<span style>` dialogue tags, and rendering relationship bars.

## 2. Goals, non-goals, anti-goals

### Goals
1. Import `extensions.regex_scripts` automatically when importing a SillyTavern preset, and round-trip them on export.
2. Store `regexScripts?: PromptRegexScript[]` on `PromptPreset` in `settings.options.promptPresets` (permissively sanitized on load, never written to workflow JSON).
3. Execute `promptOnly` scripts non-destructively on chat history messages before LLM calls, honoring `placement` (`1` = user, `2` = AI output), `minDepth`, `maxDepth`, `trimStrings`, `substituteRegex` (`{{user}}`/`{{char}}`), and `disabled`.
4. Execute `markdownOnly` scripts non-destructively when displaying Normal RP messages in chat, and upgrade `DialogueText` to render sanitized rich-HTML blocks (`<details>`, `<!-- GFX_START -->...<!-- GFX_END -->`, `<div>` cards/bars) and safe inline `<span style>` / `<font color>` spans while preserving RPGraph's existing dialogue highlighting and click-to-speak TTS on plain prose.
5. Let users view, toggle on/off, reorder, edit, add, and delete regex scripts in the **Prompts** dialog (mobile + desktop).
6. Report imported regex count and any invalid/uncompilable regexes plainly in the Import Report.

### Non-goals
- Supporting SillyTavern slash-command (`placement: 3`) or world-info (`placement: 5`) regex placements (stored for round-trip export and noted in the import report if present).
- Mutating saved chat history on disk when toggling regex scripts — all execution is non-destructive at prompt-build and render time.
- Adding a third-party HTML sanitizer or regex engine dependency.

### Anti-goals
- Allowing `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, inline `on*=` event handlers, or `javascript:` URLs in rendered HTML.
- Breaking plain-text RP sessions that have no active preset or no display regexes (zero behavior change when inactive).
- Crashing the app or hanging the main thread on malformed regex patterns.

## 3. Hard constraints
- Protected files (`default_normal_v43.json`, etc.) untouched; preset/regex data lives only in `settings.options.*`.
- No secure-context-only APIs (`randomId()` from `src/utils/randomId.ts` for all ids; `secureContextApis.test.ts` stays green).
- Mobile rules strictly inside `@media (max-width: 900px)`, `>= 44×44 px` touch targets, `16 px` inputs, zero horizontal overflow/clipping.
- Zero new npm dependencies.

## 4. Approaches considered

### A. Full regex engine (prompt + display) + targeted safe-HTML rendering — **CHOSEN**
Import, store, toggle, and export `regexScripts` on `PromptPreset`. Run `promptOnly` scripts per history message (with `placement` & `minDepth`/`maxDepth`) when formatting LLM history, and run `markdownOnly` scripts at render time while upgrading `DialogueText` to split and sanitize rich HTML blocks (`<details>`, `<!-- GFX_START -->`, `<visuals>`, `<div>`) and inline `<span style>` / `<font color>` tags — leaving normal plain prose on RPGraph's existing quote/TTS pipeline.
- **Tradeoff:** Slightly more careful HTML segmentation than whole-message HTML, in exchange for keeping RPGraph's native TTS click-to-speak and dialogue highlighting intact on plain prose.

### B. Full regex engine + whole-message sanitized HTML when display regexes run
Render the entire AI message through `dangerouslySetInnerHTML` whenever a `markdownOnly` regex matches.
- **Tradeoff:** Simpler renderer, but disables RPGraph's click-to-speak TTS and speaker-color spans on every transformed message. Rejected.

### C. Prompt-only execution (store display regexes, don't render HTML)
Run only `promptOnly` scripts and skip display rendering.
- **Tradeoff:** Fails to deliver collapsible Thoughts/World State/Dossier cards, Pop-in GFX, and styled dialogue from the user's preset. Rejected.

## 5. Design summary

### Data model (`src/prompts/promptPresets.ts`)
```ts
export interface PromptRegexScript {
  id: string;
  scriptName: string;
  findRegex: string;
  replaceString: string;
  trimStrings: string[];
  /** SillyTavern placement codes: 1 = user input, 2 = AI output (others preserved for export). */
  placement: number[];
  disabled: boolean;
  markdownOnly: boolean;
  promptOnly: boolean;
  runOnEdit: boolean;
  /** 0 = none, 1 = raw macro substitution in findRegex, 2 = escaped macro substitution */
  substituteRegex: number;
  minDepth: number | null;
  maxDepth: number | null;
}
```
Added as optional `regexScripts?: PromptRegexScript[]` on `PromptPreset`. Permissively sanitized in `sanitizePromptPresets`.

### Regex engine (`src/prompts/regexEngine.ts`)
- Parses SillyTavern `/pattern/flags` strings (and plain pattern fallback without slashes), compiling safely inside `try/catch` (invalid patterns are skipped safely, never crash).
- Supports `substituteRegex` (`1` raw, `2` regex-escaped `{{user}}`/`{{char}}`), `trimStrings` (stripped from matched capture before replacement), `{{match}}` -> `$&`, and `minDepth` / `maxDepth` (0 = newest message, increasing backward).
- Two entry points:
  - `applyPromptRegexScripts(text, scripts, { placement, depth, user, char })` — runs enabled scripts with `promptOnly: true` (or neither `promptOnly` nor `markdownOnly` set) matching `placement` and depth bounds.
  - `applyDisplayRegexScripts(text, scripts, { placement, depth, user, char })` — runs enabled scripts with `markdownOnly: true` (or neither set) matching `placement` and depth bounds.

### SillyTavern import & export (`src/prompts/sillyTavern.ts`)
- Reads `extensions.regex_scripts` on import, validates compilation of each script, preserves all fields, and appends summary lines to `report.lines` (total imported, prompt-only vs display-only counts, any invalid patterns or unsupported placements).
- Writes `extensions: { regex_scripts: [...] }` on export when `preset.regexScripts?.length`.

### Prompt-side execution (`src/workflow/textHelpers.ts`, `src/app/useGraphRun.ts`, `src/nodes/history/execute.ts`)
- Add optional `regexTransform?: (text: string, role: 'user' | 'output', depth: number) => string` to `formatChatHistory` / `formatChatHistorySegments` (defaulting to identity when no active preset has prompt regexes).
- Depth is computed per included history message (`depth = history.length - 1 - index`, so the latest message is `0`, matching SillyTavern).
- Applied non-destructively when building `originalHistory` / `translatedHistory` / `lastTurnsHistory` for runs.

### Display-side execution & safe HTML (`src/chat/textRendering.ts`, `src/components/ChatConversationPanel.tsx`, `src/App.tsx`)
- Pass `activePromptPreset?.regexScripts` (plus active player/NPC names for macro substitution) to `ChatConversationPanel`.
- For Normal RP messages, apply `applyDisplayRegexScripts` non-destructively on the rendered copy before splitting rich segments.
- Extend `splitVisualStorytellingParts` (or add a companion `splitRichChatSegments`) to recognize:
  1. `<visuals>...</visuals>` (existing)
  2. `<!-- GFX_START -->...<!-- GFX_END -->` pop-in HTML graphics
  3. Top-level `<details ...>...</details>` blocks (handling nested `<details>` cleanly!)
  4. Top-level styled `<div ...>...</div>` blocks (e.g. relationship bars)
  5. Inline `<span style="...">...</span>` and `<font color="...">...</font>` tags (rendered safely via sanitized HTML or styled React spans rather than stripped when display HTML/regex is active).
- Extend `sanitizeVisualStorytellingHtml` (shared `sanitizeChatHtml`) to also strip `<style>` global leak risk where needed, `expression()`, `url(javascript:...)`, `on*=` attributes, and dangerous tags (`script`, `iframe`, `object`, `embed`, `form`, `meta`, `link`, `base`) while allowing safe layout/color inline `style`, `<details>`, `<summary>`, `<div>`, `<span>`, `<font>`, `<b>`, `<i>`, `<em>`, `<strong>`, `<br>`, `<p>`, `<ul>`, `<ol>`, `<li>`, `<table>`.

### Prompts dialog UI (`src/dialogs/PromptPresetsDialog.tsx`, `src/styles.css`)
- Add a **Blocks | Regex (N)** segmented tab switcher inside the Prompts dialog list column (≥ 44px touch target on mobile).
- In the **Regex** tab: list scripts with ▲/▼ reorder, script name, badges (`Prompt` / `Display`, `minDepth`, `AI` / `User`, invalid-regex warning if any), `✎` editor (name, findRegex, replaceString, placement checkboxes, Prompt-only / Display-only toggles, minDepth / maxDepth, trimStrings, live test input/output preview!), and `ON` / `OFF` toggle (`!disabled`).
- `[+ Add regex]` button at bottom.

## 6. Left to the builder
- Exact styling tweaks for `<details>` cards inside chat bubbles so they fit RPGraph's dark theme cleanly on both 375 px phone and desktop.
- Bundling the user's pasted FF6 Micro preset (with all 23 `extensions.regex_scripts`) as an additional committed test fixture (`ff6MicroRegex.fixture.json`) to verify every single script compiles, imports, runs, and round-trips cleanly.
