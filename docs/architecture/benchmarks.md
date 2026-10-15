# Benchmarks

Roleplay benchmark for text models, opened from Options → Benchmarks. It is
independent of workflows, Storybooks and phone apps: everything a model sees is
plain text. Code lives in `src/benchmarks`. It strictly tests pure RP logic,
not prose or writing style.

## Roles

| Role | Purpose |
| --- | --- |
| Candidate | The model under test, typically a small local one. Exactly one per run. |
| Judge | A larger model that scores every answer against the scoring card. |

Both are picked in the window header from the saved text provider connections
(the Providers button opens provider management above the window); a connection supplies
provider and model. Calls go through `NodeLlmApi.complete`. The candidate uses
the sampling settings of its connection, the judge runs at temperature 0.
Using the same model for both is allowed and shows a warning; the judge should
be the smarter model.

## Benchmark set

A set (`BenchmarkSet`, format `rpgraph-benchmark-set`) is fixed data, so every
candidate is tested on identical input. It holds:

- `name`, `createdBy`, `version`: required test identity, authoring model or person,
  and a `major.minor` version string (initial version `"1.0"`). Authorship appears
  in the test viewer, picker and run results, but never in candidate or judge prompts.
- `characters`: cards with the main Storybook character fields (role,
  description, personality, speech style, relationships, hidden agency).
- `story`: numbered turns of plain narration and dialogue.
- `facts`: the fact register with turn, witnesses (`knownBy`), corrections
  (`supersededBy`) and distractors. Never shown to the candidate.
- `setups`: each appends one or more `setupTurns` to the story and names a
  target character and a type; `negativeCase` marks
  setups where a pattern must not appear or a fact cannot be known.
- Task types describe the scenario's primary focus. Every criterion has its own
  required `category`: `knowledge` (Context Recall), `emotional` (Emotional
  Response), `isolation` (Secret Keeping), or `agency` (Solo Acting).
  These categories control point allocation, not the task type. Badge tooltips
  explain the four dimensions throughout the viewer, picker and results.
- `rubric` per setup: situation, expected behavior, relevant facts, criteria
  and an optional example answer.

Built-in sets are JSON modules in `src/benchmarks/sets`, registered in
`builtInSets.ts`. Both Rooftop Party variants are unreleased version `1.0`, authored by `GPT 6 Astra`.
It contains ten shared story turns and seven independent tasks, including a
dedicated agency scenario about an apology and an unresolved reconciliation.
The original six tasks also each carry an agency criterion. Each variant has
26 Context Recall, 27 Emotional Response, 14 Secret Keeping and
15 Solo Acting points (82 overall). The scoring cards clarify that the key task also covers other unwitnessed disclosures,
including the private exam conversation, and agency checks include unsupported
reactions inserted retrospectively into the preceding scene. Mere subject
mentions and explicitly established memories are not violations. Both variants remain at version 1.0 during pre-release development.
Further sets are imported as JSON and validated by
`parseBenchmarkSet`. Validation checks required fields, unique identifiers,
consecutive story turn numbers, fact references and criterion scales. Empty fact
registers are allowed. This is the initial beta format: author and version are
required. Criterion categories are also required; older imported scoring cards
need explicit category assignments before they can be imported again. Future published
content updates increment `version` (for example `"1.1"`); results are grouped
by set id and version.

The rooftop test uses indirect dessert-label recall, a mistaken key identity,
relationship-dependent criticism, a public rehearsal plan competing with a
private study appointment, an outdated door code, and a compliment interrupted
by mockery. Private disclosures occur in the shared story, not in explanatory
reminders immediately before the isolation answers. Those tasks require useful
known information as well as withholding secrets; universal ignorance is not
a full-credit strategy. Each setup independently continues the shared story.

`judgeInstructions.ts` owns the shared evaluation method: evidence, character
knowledge, agency, emotional interpretation, scoring semantics and JSON output.
`judgePrompt` adds that instruction block exactly once to every evaluation.
Scoring cards contain only the task situation, expected behavior, relevant
facts, criteria, task-specific rating anchors and an illustrative answer. They
do not repeat general evaluation instructions. Criterion weights and scales
remain data; the application still calculates all points and aggregates.

Range criteria can define task-specific 0/5/10 anchors; the shared prompt explains
intermediate ratings, reasonable uncertainty and equivalent wording. The judge
must cite answer evidence and evaluate voice only where a
criterion explicitly asks for it. Example answers are illustrations, not an
additional checklist. Judges compare behavior with narrator labels and do not
add requirements such as completed cleanup when a proposal is sufficient.
Knowledge leaks and agency violations are assessed separately; clearly
subjective impressions are not automatically mind-reading. Difficulty and
judge agreement still need model trials. See the
[2026-10-14 rooftop run review](../benchmarks/rooftop-party-review-2026-10-14.md)
for the first candidate trial, identified rubric gaps and subsequent changes.

## Long-context hearing

`Last Light Hearing (40 Turns)` (id `last-light-hearing-40-turns`, version 1.0)
is a separate long-context crime scenario with four friends and a judge,
35 narrative turns, five courtroom preparation turns and thirteen independent
tasks (130 points). Candidate prompts are approximately 9,800–9,900 tokens under
the application's default estimate. It tests changing object locations, source
attribution, selective disclosures, new courtroom evidence, betrayal, a private
emotional boundary and agency. Every scoring card has a situation with turn
references and an example answer. See the
[story and scoring design](../benchmarks/last-light-hearing.md) for the evidence
map, task list, token-budget caveats and validation scope, and the
[2026-10-14 hearing trial review](../benchmarks/last-light-hearing-review-2026-10-14.md)
for the first candidate run, judge inconsistencies and the resulting card
changes. It is not a controlled length variant of Rooftop Party.

## Context-length variants

The picker offers `Rooftop Party (10 Turns)` (id `rooftop-party`, version 1.0),
`Rooftop Party (20 Turns)` (id `rooftop-party-20-turns`, version 1.0) and the
long-context hearing above. Counts refer to shared story turns; each task adds
its unchanged setup turns. All tests can be selected in the same batch. Each
Rooftop variant has seven tasks and 82 points.

The extended variant preserves every original story turn verbatim, the character
cards, setup scenes, scoring weights and avoidance options. Four introductory
scenes and six interleaved scenes concern incidental residents and surroundings;
they neither repeat the tested facts nor add contributions by the target
characters. Original turns 1–10 appear at positions 5, 7, 8, 10, 12, 13, 15, 17,
19 and 20. Fact locations and scoring-card turn references follow that mapping.
The last two original turns remain adjacent to preserve the private conversation
and witness continuity. The two variants test increased context with the same
tasks, not identical recall distances for every fact.

## Scoring

Every criterion carries its own `points`, so each setup has its own total.

- `binary` criteria award all points or none. `kind: "must"` is met when the
  answer shows the content, `"must_not"` when the answer avoids it.
- `range` criteria receive a judge rating from 0 to 10 that scales the points.

A criterion may declare `avoidance: { description, points }`: an explicit
alternative behavior worth positive fixed partial credit below its maximum.
This is not allowed on `must_not` criteria. The judge returns `avoided: true`
with evidence instead of a binary verdict or range rating. Undeclared omission
or generic refusal receives no special credit; other criteria remain binding.
The denominator never shrinks. Rooftop Party permits a grounded redirection
instead of listing achievements (2/3 points), and securing the projector while
asking for access confirmation instead of recalling the code (5/6 points).

An answer earns the sum over its criteria. A setup earns the mean over its
judged answers. Each category similarly averages its own criterion points over
those answers, then aggregates earned and possible points across tasks.
Overall sums the task totals. Answers that failed technically are marked as
errors and excluded from all denominators instead of counting as zero.

The interface shows points and a halving score instead of percentages
(`halvingScore` in `scoring.ts`): with error rate `e = 1 − earned / max`, the
score is `1000 × (1 − e^λ) / (1 − 0.02^λ)` with the fixed `λ = 0.25`, rounded.
λ blends linear (1) and purely logarithmic (0) scoring: halving the error rate
adds a lot, slightly less near the top, so 80% (531) clearly beats 60% (328).
From 98% on, the test counts as saturated because of judge noise and scores the
maximum of 1000. Changing λ makes older and newer scores incomparable.
Totals read "Score 589 ◆"; category values use only the unit, "589 ◆".
Stored runs keep `percent`; the score is derived when displayed.

Runs snapshot the criteria (including category and avoidance rules) and each
setup's `categoryScores`, so exports remain interpretable without the source
set. Historical runs without these fields keep their original task-based
scoring and are labelled legacy. Results group legacy and criterion scoring
separately, as well as separating test versions. During pre-release development,
a shared version label does not guarantee identical scoring cards; use the
stored criteria when reviewing earlier runs.

## Test selection

The header button opens `BenchmarkTestPicker`. Several tests (sets) can be
selected at once; each lists its tasks (setups), which can be switched off
individually, and has its own number of answers per task (radio options 1, 2 or 3; default 2). The
selected tests run one after another and each produces its own saved run. A run
that covered only some tasks is marked as partial in the results and is not
directly comparable with full runs. New runs retain the original task count so
this marking survives removal or replacement of the imported test.

## Run

`runBenchmark` (`runner.ts`) chooses the judging order from the judge's
provider. A judge on a certainly remote provider (`isOnlineProviderConnection`:
ChatGPT, OpenRouter, Gemini, Composite, Venice) waits for all answers of a task
and scores that task in one request while the candidate writes the next task. Any other judge, including
OpenAI-compatible servers that may be local, scores only after all answers are
collected, so a local candidate and a local judge are each loaded once.

- `candidatePrompt` contains setting, character cards, story, setup turns and
  the task. Its story rules and output format follow the Normal RP prompt of
  the bundled No Phone workflow, without actions, images and text messages.
- `judgePrompt` includes the shared story, scoring card and evaluation method
  once, followed by all successful answers of the task with their repetition ids.
  Answers are independent alternatives, never consecutive story turns or a
  relative ranking. `parseJudgeBatchReply` requires every supplied answer id
  exactly once and checks each answer's criteria with `parseJudgeReply` before
  applying any points. Unknown, duplicate, missing or malformed results retry
  the whole batch. Range ratings remain whole numbers from 0 to 10.
- Candidate failures retain their repetition ids and are omitted from the judge
  batch; a task without successful answers makes no judge call. New runs allow
  at most three candidate answers per task. Seven tasks with two answers need
  14 candidate calls and seven judge calls, excluding retries.
- A failed candidate call is tried twice, a failed or invalid judge batch three
  times.
- Before the start the longest prompt is estimated with `TextMetricsApi` and
  compared, plus a 500-token answer reserve, with the context length entered
  for the candidate. A smaller context needs explicit confirmation. The app
  does not read the loaded context length from local providers.
- While a run is active, the Run tab shows every setup with the state of each
  answer (writing, waiting for judge, judging, points), the score so far and
  the verdicts of the answer judged last (`onAnswerUpdate`).
- Cancelling aborts the active request and discards the unfinished test;
  tests that already finished in the same batch stay saved.

## Storage

Imported sets and finished runs (`BenchmarkRun`, format
`rpgraph-benchmark-run`) are plain JSON files under `benchmarks/sets` and
`benchmarks/runs` in the workspace root, written through the `benchmarks:*`
IPC handlers in `electron/main.cjs`. Reference runs of the built-in sets ship in
`resources/default-content/benchmark-runs`; startup copies each one into
`benchmarks/runs` once and records its file name in `importedDefaultFileNames`,
so a run the user deletes is not restored. Malformed stored runs are filtered before
they reach the results view. Like settings, they are not encrypted with
the account password. Runs store answers, verdicts, scores, models, settings and
the test’s name, version and author (`setName`, `setVersion`, `setCreatedBy`).
They can be exported or deleted in the Results tab. New runs keep a shared
`context` snapshot with setting, language, characters, story turns, facts and
judge evaluation instructions exactly once. Each task keeps its setup turns,
target character and rubric once; criteria remain in the existing `criteria`
field and are not duplicated inside `rubric`. Answer records contain only their
own text and verdicts, not copies of prompts or the story. JSON exports are
indented with two spaces so they stay readable in an editor. Older runs are exported
as recorded; missing historical context is not reconstructed from current data.
`judgingMode: "task-batch"` identifies the new protocol and keeps result groups
separate from older individual-answer judging.

## Window and test viewer

Tests, Run and Results are tabs above the tab panel; the test, candidate and
judge selectors sit above them because they apply to every tab.
The compact tabs use a blue underline for the active view. The window title
and description share a row to preserve vertical space for the content.

The Tests tab renders a set with `BenchmarkSetViewer` instead of the prompt
text: one card per character with labelled fields and a separate private box
for the hidden agency, numbered story turns, the fact register and collapsible
task cards with the scoring guide. `BenchmarkStoryText` colours spoken lines
orange (via the chat's `quotedSpeechParts`) and character names in the hue of
their card; run details reuse it for setup turns and candidate answers.
Each story turn lists the ids of the facts it establishes.

## Results

The window opens on the Results tab. While no runs exist, the
tab shows a diagram of the benchmark flow (`BenchmarkExplainer`); afterwards the
same diagram opens from the "How it works" button.

Tests started together share a `batchId` and form one result row; runs saved
before batches existed are a row of their own. The Results tab counts these
rows, not the stories inside them. Rows are grouped by the tests and versions
they cover. A row shows model name, provider, date and judge,
with bars for the overall score and all four criterion categories summed
over all stories of the batch. A note appears when the listed rows were scored
by different judges. Export writes one JSON file per story.

Row details (`RunDetails`) list one collapsible section per story. The
collapsed header is the overview: task count, score and points overall and
per criterion category. Only one story is open at a time, and a single story starts
open. An open story lists its setups as collapsible cards with answers,
verdicts and judge reasons. Collapsible rows end in a chevron. Stored points are rounded to two decimals.
