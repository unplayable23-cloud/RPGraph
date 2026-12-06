# Prompt Preset Regex Scripts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Import, persist, edit, export, and execute SillyTavern `extensions.regex_scripts` (both prompt-side history transforms and display-side rich-HTML rendering) on RPGraph Prompt Presets.

**Architecture:** Extend `PromptPreset` with `regexScripts?: PromptRegexScript[]`, add a pure `src/prompts/regexEngine.ts` that compiles SillyTavern `/pattern/flags` scripts safely with depth/placement/macro/trim semantics, wire `promptOnly` scripts non-destructively into `formatChatHistory` / `buildHistoryOutputs`, wire `markdownOnly` scripts plus targeted safe-HTML segmentation into `src/chat/textRendering.ts` and `ChatConversationPanel`, and add a **Blocks | Regex** tab to `PromptPresetsDialog`.

**Tech Stack:** TypeScript, React 19, Vitest, Vite, Playwright (UI verification). Zero new npm dependencies.

**Spec:** `docs/superpowers/specs/2026-11-22-prompt-preset-regex-design.md`

## Global Constraints
- Protected originals (`default_normal_v43.json`, `MEMX.json`, `2023_2026_slang_terms___phrases_lorebook.json`) must never be modified or overwritten.
- Preset/regex data lives only in `settings.options.promptPresets`, never in workflow JSON files.
- All IDs use `randomId()` from `src/utils/randomId.ts`; clipboard uses `src/utils/clipboard.ts`; `src/utils/secureContextApis.test.ts` must pass.
- Desktop CSS for existing components is untouched; mobile overrides live inside `@media (max-width: 900px)` with `>= 44×44 px` touch targets and `16 px` inputs.
- Zero new npm dependencies.
- All rendered HTML is sanitized to strip `<script>`, `<iframe>`, `<object>`, `<embed>`, `<applet>`, `<meta>`, `<link>`, `<base>`, `<form>`, inline `on*=` handlers, `javascript:` URLs, and CSS `expression()`.

## Review Focus
1. **Nested `<details>` blocks** (e.g., `INTERNAL STATES` master `<details>` containing nested `INTERNAL THOUGHTS` / `WORLD STATE` `<details>`) must balance opening/closing tags so the outer block is not cut in half at the first `</details>`. (Pinned in Task 4.)
2. **Invalid or malformed regex patterns** (e.g., unclosed `[` or unsupported flag) must never throw during import, persistence load, prompt building, or chat rendering — they are skipped safely and flagged in the import report and UI. (Pinned in Task 1 & Task 2.)
3. **Depth calculation (`minDepth` / `maxDepth`)** must count `0` as the newest history message increasing backward, so `minDepth: 2` (`FF5 - Context Saver`) preserves the 2 most recent messages (`depth 0` and `depth 1`) and strips older ones (`depth >= 2`). (Pinned in Task 1 & Task 3.)
4. **Non-destructive execution**: toggling a regex off restores the original text in both chat display and subsequent prompts because saved `MessageRecord` text is never mutated. (Pinned in Task 3 & Task 4.)
5. **Plain prose preservation**: when no active preset / no display regex HTML wraps a passage, plain narrative text still flows through RPGraph's existing dialogue highlighting and click-to-speak TTS pipeline unchanged. (Pinned in Task 4.)

---

### Task 1: Regex Data Model, Validation & Execution Engine

**Files:**
- Modify: `src/prompts/promptPresets.ts` (add `PromptRegexScript`, `regexScripts?: PromptRegexScript[]` on `PromptPreset`, sanitization in `sanitizePromptPresets`, copy in `duplicatePreset`)
- Create: `src/prompts/regexEngine.ts`
- Test: `src/prompts/regexEngine.test.ts`

**Interfaces:**
- Consumes: `randomId` from `../utils/randomId`, `PromptPreset` from `./promptPresets`
- Produces:
  - `PromptRegexScript` interface in `src/prompts/promptPresets.ts`
  - `createNativeRegexScript(partial?: Partial<PromptRegexScript>): PromptRegexScript`
  - `compileStRegex(findRegex: string, options?: { substituteRegex?: number; user?: string; char?: string }): { regex: RegExp | null; error?: string }` in `src/prompts/regexEngine.ts`
  - `applyPromptRegexScripts(text: string, scripts: readonly PromptRegexScript[] | undefined, ctx: { placement: 1 | 2; depth: number; user?: string; char?: string }): string`
  - `applyDisplayRegexScripts(text: string, scripts: readonly PromptRegexScript[] | undefined, ctx: { placement: 1 | 2; depth: number; user?: string; char?: string }): string`

- [ ] **Step 1: Write failing unit tests in `src/prompts/regexEngine.test.ts`**
  Cover:
  - `compileStRegex`: parses `/pattern/gi`, handles escaped slashes `\/`, plain pattern fallback without slashes, rejects invalid patterns with `{ regex: null, error }` instead of throwing.
  - `substituteRegex`: `0` leaves `{{user}}` literal, `1` substitutes raw, `2` regex-escapes special chars (e.g., `Dr. (A)`).
  - `trimStrings`: removes listed substrings from matched text before replacement (`{{match}}` and `$1`).
  - Depth bounds (`minDepth` / `maxDepth`): `minDepth: 2` skips `depth: 0` and `depth: 1`, runs at `depth: 2` and `depth: 5`; `maxDepth: 1` runs at `0..1` and skips `2`.
  - Routing: `applyPromptRegexScripts` runs `promptOnly: true` (and skips `markdownOnly: true` unless `promptOnly: true`); `applyDisplayRegexScripts` runs `markdownOnly: true` (and skips `promptOnly: true` unless `markdownOnly: true`); both run scripts where both flags are `false`; both skip `disabled: true` and non-matching `placement`.
  - Sanitization round-trip: `sanitizePromptPresets` preserves valid `regexScripts`, drops malformed script entries without failing the preset, and `duplicatePreset` clones `regexScripts` with fresh `randomId()` ids.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/prompts/regexEngine.test.ts`
  Expected: FAIL (`Cannot find module './regexEngine'`).

- [ ] **Step 3: Extend `src/prompts/promptPresets.ts` and implement `src/prompts/regexEngine.ts`**
  - Add `PromptRegexScript`, optional `regexScripts?: PromptRegexScript[]` on `PromptPreset`, `createNativeRegexScript`, `sanitizePromptRegexScripts` inside `sanitizePromptPresets`, and deep-clone `regexScripts` with fresh `randomId()`s in `duplicatePreset`.
  - Implement `compileStRegex`, `applyPromptRegexScripts`, `applyDisplayRegexScripts` in `src/prompts/regexEngine.ts` (using a shared `runRegexScripts(text, scripts, mode, ctx)` helper).

- [ ] **Step 4: Run tests to verify they pass**
  Run: `npx vitest run src/prompts/regexEngine.test.ts src/prompts/promptPresets.test.ts`
  Expected: PASS.

---

### Task 2: SillyTavern `extensions.regex_scripts` Import, Export & 23-Script Fixture

**Files:**
- Create: `src/prompts/__fixtures__/ff6MicroRegex.fixture.json` (committed fixture from the user's 23-script preset)
- Modify: `src/prompts/sillyTavern.ts` (import `extensions.regex_scripts`, compile-check each script, add regex summary to `SillyTavernImportReport`, export `extensions.regex_scripts`)
- Modify: `src/prompts/sillyTavern.test.ts` (add tests against `ff6MicroRegex.fixture.json`)

**Interfaces:**
- Consumes: `PromptRegexScript` from `./promptPresets`, `compileStRegex` from `./regexEngine`
- Produces:
  - Extended `SillyTavernImportReport` with `importedRegexCount: number`, `promptRegexCount: number`, `displayRegexCount: number`, `invalidRegexScripts: Array<{ name: string; error: string }>`, `unsupportedRegexPlacements: string[]`
  - `importSillyTavernPreset` populates `preset.regexScripts` when present
  - `exportSillyTavernPreset` emits `extensions: { regex_scripts: [...] }` when `preset.regexScripts?.length`

- [ ] **Step 1: Commit the 23-script fixture and write failing tests in `src/prompts/sillyTavern.test.ts`**
  - Save the user's preset JSON to `src/prompts/__fixtures__/ff6MicroRegex.fixture.json`.
  - Add tests verifying:
    - All 23 `extensions.regex_scripts` import intact (`importedRegexCount === 23`, `promptRegexCount === 5`, `displayRegexCount === 18`, `invalidRegexScripts === []`).
    - Report lines mention the 23 imported regex scripts (5 prompt-side, 18 display-side).
    - Invalid regex script in a custom JSON fixture is still imported (or flagged) and reported in `invalidRegexScripts` + `report.lines` without throwing.
    - All 23 scripts execute cleanly on representative sample text:
      - `FF5 - Context Saver (Universal)` strips `<!-- GFX_START -->...<!-- GFX_END -->` at `depth: 2` and keeps it at `depth: 0` / `depth: 1`.
      - `Hapuppy Delete Thoughts` strips `<think>...</think>` on prompt-side, while `Hapuppy Hide Thoughts` wraps `<think>...</think>` in `<details ...>💭 Thoughts</details>` on display-side.
      - `FF5 UI - Menu Orange` styles `<details><summary>🌍 WORLD STATE</summary>...</details>`.
      - `FF5 - Relationship Bars (Positive)` converts `Alice ↔ Bob | BOND: +12 | SPARKS: 8 | GRUDGE: 0` into a styled bar `<div>`.
    - `exportSillyTavernPreset` round-trips all 23 `extensions.regex_scripts` back through `importSillyTavernPreset` with identical patterns, flags, placements, and depths.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/prompts/sillyTavern.test.ts`
  Expected: FAIL (`preset.regexScripts` undefined).

- [ ] **Step 3: Implement `extensions.regex_scripts` import/export in `src/prompts/sillyTavern.ts`**
  - Parse `root.extensions?.regex_scripts`, sanitize each entry, test compilation via `compileStRegex`, collect unsupported placements (codes outside `1` and `2`), populate `preset.regexScripts` and `report` fields/lines.
  - Emit `extensions: { regex_scripts }` in `exportSillyTavernPreset` when `preset.regexScripts?.length`.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `npx vitest run src/prompts/sillyTavern.test.ts`
  Expected: PASS.

---

### Task 3: Non-Destructive Prompt-Side Regex Execution in History Pipeline

**Files:**
- Modify: `src/workflow/textHelpers.ts` (add optional `promptRegexTransform` parameter to `formatChatHistory` and `formatChatHistorySegments`)
- Modify: `src/data-management/historyStore.ts` (add optional `promptRegexTransform` to `HistoryViewOptions` and forward to `formatChatHistory`)
- Modify: `src/nodes/history/execute.ts` (build `promptRegexTransform` from `context.activePromptPreset?.regexScripts` and active player/NPC names; pass to `buildHistoryOutputs` and `formatChatHistory`)
- Modify: `src/app/useGraphRun.ts` (build `promptRegexTransform` from `activePromptPreset?.regexScripts` when formatting `originalHistory` / `translatedHistory`)
- Test: `src/prompts/promptHistoryRegex.test.ts`

**Interfaces:**
- Consumes: `applyPromptRegexScripts` from `../prompts/regexEngine`, `PromptRegexScript` from `../prompts/promptPresets`
- Produces:
  - `export type PromptHistoryRegexTransform = (text: string, role: 'user' | 'output', depth: number) => string` in `src/workflow/textHelpers.ts`
  - Optional trailing `promptRegexTransform?: PromptHistoryRegexTransform` on `formatChatHistory` and `formatChatHistorySegments` (backward compatible with all existing callers)
  - Helper `createHistoryRegexTransform(scripts, vars)` in `src/prompts/regexEngine.ts`

- [ ] **Step 1: Write failing test in `src/prompts/promptHistoryRegex.test.ts`**
  Cover:
  - Calling `formatChatHistory` with a 4-message conversation (`user`, `output` with `<!-- GFX_START -->...<!-- GFX_END -->`, `user`, `output` with `<think>secret</think>Hi` + `<!-- GFX_START -->latest<!-- GFX_END -->`) and the 23 FF6 regex scripts:
    - Strips `<think>secret</think>` from both AI replies.
    - Strips `<!-- GFX_START -->` from the older AI reply (`depth: 2`, matching `minDepth: 2` on Context Saver) while preserving inner text / keeping the latest AI reply (`depth: 0`, unwrapped by `GFX Stripper` at `minDepth: 0`).
    - Leaves the original `MessageRecord[]` objects completely unmutated.
    - Calling `formatChatHistory` without `promptRegexTransform` returns unchanged output.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/prompts/promptHistoryRegex.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Wire `promptRegexTransform` through `textHelpers.ts`, `historyStore.ts`, `nodes/history/execute.ts`, and `app/useGraphRun.ts`**
  - In `formatChatHistorySegments`, compute `depth = history.length - 1 - index` for each included history message and transform the message's formatted text when `promptRegexTransform` is provided (mapping `message.role === 'user'` -> placement `1`, `'output'` -> placement `2`).
  - Forward from `buildHistoryOutputs`, `nodes/history/execute.ts` (using `context.activePromptPreset?.regexScripts`), and `useGraphRun.ts` (using `activePromptPreset?.regexScripts`).

- [ ] **Step 4: Run tests to verify they pass**
  Run: `npx vitest run src/prompts/promptHistoryRegex.test.ts src/workflow/validation.fixtures.test.ts`
  Expected: PASS.

---

### Task 4: Display-Side Regex Execution & Targeted Safe-HTML Rendering in Chat

**Files:**
- Modify: `src/chat/textRendering.ts` (add `sanitizeChatHtml`, `balanceRichHtml`, `splitRichChatSegments` handling `<visuals>`, `<!-- GFX_START -->...<!-- GFX_END -->`, nested `<details>...</details>`, styled `<div ...>...</div>`, and inline `<span style>` / `<font color>`)
- Modify: `src/components/ChatConversationPanel.tsx` (accept `activePromptRegexScripts?: PromptRegexScript[]`, `promptRegexUserName?: string`, `promptRegexCharName?: string`; apply `applyDisplayRegexScripts` non-destructively in `DialogueText`; render rich HTML segments safely while keeping plain-text segments on the existing dialogue-highlight + TTS pipeline)
- Modify: `src/App.tsx` (pass `activePromptPreset?.regexScripts` and active user/char names to `ChatConversationPanel`)
- Modify: `src/styles.css` (scoped `.chat-rich-html` styles for `<details>`, `<summary>`, `<!-- GFX -->`, and mobile responsiveness inside `@media (max-width: 900px)`)
- Test: `src/chat/textRendering.test.ts`

**Interfaces:**
- Consumes: `applyDisplayRegexScripts` from `../prompts/regexEngine`, `PromptRegexScript` from `../prompts/promptPresets`
- Produces:
  - `export type RichChatSegment = { kind: 'text'; text: string } | { kind: 'visuals'; html: string } | { kind: 'html'; html: string; inline?: boolean }`
  - `export function sanitizeChatHtml(rawHtml: string): string`
  - `export function splitRichChatSegments(text: string, options?: { allowRichHtml?: boolean }): RichChatSegment[]`

- [ ] **Step 1: Write failing tests in `src/chat/textRendering.test.ts`**
  Cover:
  - `<visuals>` blocks still split as `kind: 'visuals'` identically to before.
  - `<!-- GFX_START --><div style="...">...</div><!-- GFX_END -->` splits as `kind: 'html'` while prose before/after remains `kind: 'text'`.
  - Nested `<details><summary>INTERNAL STATES</summary><details><summary>WORLD STATE</summary>Body</details></details>` stays as ONE balanced `kind: 'html'` segment (not truncated at the inner `</details>`).
  - Top-level styled `<div style="...">...</div>` (relationship bars) splits as `kind: 'html'`.
  - Inline `<span style="color:cyan;">"Hello"</span>` and `<font color="#56B4E9">"Hi"</font>` split as `kind: 'html', inline: true` when `allowRichHtml: true`, while plain prose around them stays `kind: 'text'` for RPGraph's dialogue/TTS pipeline.
  - `sanitizeChatHtml` strips `<script>`, `<iframe>`, `<form>`, `onclick=`, `onerror=`, `javascript:` URLs, and CSS `expression(...)`, while preserving safe `<details>`, `<summary>`, `<div>`, `<span>`, `<font>`, `<b>`, `<br>`, `<ul>`, `style="color:..."`.
  - With `allowRichHtml: false` (default / no active preset regex), existing behavior (`<visuals>` only + plain text) is 100% preserved.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/chat/textRendering.test.ts`
  Expected: FAIL (`splitRichChatSegments` not exported).

- [ ] **Step 3: Implement `sanitizeChatHtml` and `splitRichChatSegments` in `src/chat/textRendering.ts`, wire into `ChatConversationPanel.tsx` & `App.tsx`, and add `.chat-rich-html` CSS**
  - Implement balanced tag scanning for `<details>` and `<div` blocks (counting nested open/close tags so nested `<details>` or nested `<div>` relationship bars never split early).
  - In `ChatConversationPanel.tsx`, compute per-message depth among RP messages, run `applyDisplayRegexScripts` when `activePromptRegexScripts?.length`, and pass `{ allowRichHtml: true }` to `splitRichChatSegments` whenever display regexes ran or the text contains `<details>`/`<!-- GFX_START -->`/`<font color=`.
  - Keep plain prose segments running through `coloredDialogueParts` / `quotedSpeechParts` + TTS unchanged.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `npx vitest run src/chat/textRendering.test.ts`
  Expected: PASS.

---

### Task 5: Regex Scripts Tab in `PromptPresetsDialog` + Full Verification

**Files:**
- Modify: `src/dialogs/PromptPresetsDialog.tsx` (add **Blocks | Regex (N)** tab switcher, regex script list with ▲/▼ reorder + badges + `✎` edit + `ON`/`OFF` toggle, `[+ Add regex]`, regex script editor with findRegex/replaceString/placement/promptOnly/markdownOnly/minDepth/maxDepth/trimStrings + live regex compile status & test input/output box)
- Modify: `src/styles.css` (scoped `.pp-tab-*` and `.pp-regex-*` desktop + `@media (max-width: 900px)` rules with `>= 44×44 px` touch targets and `16 px` inputs)
- Update: `docs/superpowers/specs/2026-11-22-prompt-preset-regex-design.md` (mark Implemented)

**Interfaces:**
- Consumes: `PromptRegexScript`, `createNativeRegexScript` from `../prompts/promptPresets`, `compileStRegex`, `applyDisplayRegexScripts`, `applyPromptRegexScripts` from `../prompts/regexEngine`

- [ ] **Step 1: Add the **Blocks | Regex (N)** tab and Regex editor to `PromptPresetsDialog.tsx` + CSS in `src/styles.css`**
  - Tab bar cleanly switches between Blocks and Regex scripts; switching tabs resets selection and mobile scroll.
  - Each regex row shows ▲/▼ reorder buttons, script name, badges (`Prompt` / `Display`, `AI` / `User`, `depth >= N`, invalid-regex warning badge if `compileStRegex` returns an error), `✎` edit button, and `ON`/`OFF` toggle (`!script.disabled`).
  - Regex editor shows script name, findRegex (with live syntax error indicator), replaceString, placement toggles (User Input `1`, AI Output `2`), mode toggles (`Prompt only`, `Display only`), minDepth / maxDepth inputs, trimStrings (newline-separated), an interactive **Test sample** input showing live transformed output, and Delete script with inline confirmation.
  - All buttons/toggles `>= 44×44 px` and all inputs `16 px` on mobile (`<= 900px`).

- [ ] **Step 2: Run full static, unit, build, and Playwright verification**
  - `npx tsc -b` -> exit 0
  - `npx eslint src/prompts/ src/dialogs/PromptPresetsDialog.tsx src/chat/textRendering.ts src/workflow/textHelpers.ts src/data-management/historyStore.ts src/nodes/history/execute.ts` -> 0 new errors
  - `npm test` (including `src/utils/secureContextApis.test.ts` and all new regex/render tests) -> all green
  - `npm run build` -> exit 0
  - `node scripts/ui-bug-scan.js` -> `overflowX=0, clipped=0, consoleErrors=0`
  - Extended Playwright scan of the Prompts dialog **Regex tab** (importing `ff6MicroRegex.fixture.json`, verifying 23 scripts render, toggling a script, opening the Regex editor) at **375 px, 390 px, 430 px, and 1440 px** -> `overflowX=0, clipped=0, small=0 (mobile), unlabelled=0, zoomRisk=0 (mobile), dupIds=0, consoleErrors=0`.
  - Verify `default_normal_v43.json` SHA-256 unchanged.
