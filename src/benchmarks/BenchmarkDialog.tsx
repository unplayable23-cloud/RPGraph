import { benchmarkCategories, benchmarkScopeNote } from './categories';
import { CategoryBadge, CriterionBadges } from './CategoryBadge';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useBackdropDismiss } from '../components/useBackdropDismiss';
import { useEscapeDismiss } from './useEscapeDismiss';
import type { NodeLlmApi } from '../llm/NodeLlmApi';
import { isOnlineProviderConnection } from '../llm/providerKind';
import { isTextGenerationConnection } from '../llm/textProvider';
import { TextMetricsApi } from '../llm/tokenMetrics';
import { NodeCustomSelect } from '../nodes/shared/NodeCustomSelect';
import { providerOption } from '../nodes/shared/providerHealthLabels';
import type { ConnectionPreset, ProviderConnectionHealth } from '../types';
import { BenchmarkExplainer, BenchmarkExplainerDialog } from './BenchmarkExplainer';
import { BenchmarkSetupTurns, BenchmarkSetViewer, BenchmarkStoryText } from './BenchmarkSetViewer';
import { BenchmarkTestPicker } from './BenchmarkTestPicker';
import { builtInBenchmarkSets } from './builtInSets';
import { benchmarkImageJpeg, benchmarkImageSections } from './exportImage';
import { criterionKindLabel, criterionKindTone, pointsText } from './format';
import { benchmarkAnswerReserveTokens, candidatePrompt } from './prompts';
import { runBenchmark, type BenchmarkAnswerUpdate, type BenchmarkProgress } from './runner';
import { halvingScore, runScores, scoresWithoutCategories, setupMaxPoints, summarizeSetup } from './scoring';
import { benchmarkTestChoice, defaultBenchmarkTestSelection, type BenchmarkTestSelection } from './testSelection';
import type {
  BenchmarkAnswer,
  BenchmarkCategory,
  BenchmarkCriterion,
  BenchmarkModelRef,
  BenchmarkRun,
  BenchmarkScore,
  BenchmarkSet,
  BenchmarkSetup,
} from './types';
import { isBenchmarkRun, parseBenchmarkSet } from './validation';
import './benchmarks.css';

type BenchmarkTab = 'sets' | 'run' | 'results';

type ResultSort = 'date' | 'score';

const resultSorts: { id: ResultSort; label: string }[] = [
  { id: 'date', label: 'Newest' },
  { id: 'score', label: 'Score' },
];

/** The overview pools the points of every story of a batch. */
function batchScores(batch: BenchmarkRun[]) {
  return batch.length === 1 ? batch[0].scores : runScores(batch.flatMap((run) => run.setups));
}

const defaultExcludedCategories: ReadonlySet<BenchmarkCategory> = new Set(['agency']);
/** At least two categories always count towards the overall score. */
const minCountedCategories = 2;

const benchmarkTabs: { id: BenchmarkTab; label: string }[] = [
  { id: 'sets', label: 'Tests' },
  { id: 'run', label: 'Run' },
  { id: 'results', label: 'Results' },
];

const defaultContextLength = 12000;

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Every score carries the ◆ unit; totals also spell out "Score" so the unit is learned there. */
function ScoreValue({ score, compact = false }: { score: BenchmarkScore; compact?: boolean }) {
  return (
    <strong className="benchmark-score-value">
      {!compact && <span className="benchmark-score-label">Score</span>}
      {halvingScore(score) ?? 'n/a'}
      <span className="benchmark-score-unit" aria-hidden="true">◆</span>
    </strong>
  );
}

function modelRef(connection: ConnectionPreset): BenchmarkModelRef {
  return {
    connectionId: connection.id,
    label: connection.label,
    model: connection.model,
    providerKind: connection.providerKind,
  };
}

function modelKey(model: BenchmarkModelRef) {
  return `${model.providerKind ?? ''}|${model.model || model.label}`;
}

function sameModel(first: ConnectionPreset, second: ConnectionPreset) {
  return first.id === second.id ||
    (first.model === second.model && first.baseUrl === second.baseUrl && first.providerKind === second.providerKind);
}

/** Points always keep one decimal so the overview columns never shift. */
function overviewPointsText(score: BenchmarkScore) {
  return `${score.earned.toFixed(1)} / ${score.max.toFixed(1)} pts`;
}

type ScoreOverviewProps = {
  scores: BenchmarkRun['scores'];
  excluded: ReadonlySet<BenchmarkCategory>;
  /** Clicking a badge toggles its category; without it the badges only show the state. */
  onToggleCategory?: (category: BenchmarkCategory) => void;
};

/**
 * Overall total, then the category badges with score and points; fixed slot widths keep rows aligned.
 * Excluded categories stay in place as grey badges without a score and no longer count towards the total.
 */
function ScoreOverview({ scores: storedScores, excluded, onToggleCategory }: ScoreOverviewProps) {
  const scores = scoresWithoutCategories(storedScores, excluded);
  return (
    <>
      <span className="benchmark-story-total">
        <ScoreValue score={scores.overall} />
        <span className="benchmark-meta">{overviewPointsText(scores.overall)}</span>
      </span>
      <span className="benchmark-story-scores">
        {benchmarkCategories.map((category) => {
          const score = scores[category];
          if (score?.percent === undefined) return null;
          const isExcluded = excluded.has(category);
          const badge = <CategoryBadge category={category} inactive={isExcluded} />;
          return (
            <span key={category} className="benchmark-story-score">
              {onToggleCategory ? (
                <button type="button" className="benchmark-badge-toggle" aria-pressed={!isExcluded}
                  title={isExcluded ? 'Count this category again' : 'Leave this category out of the score'}
                  onClick={() => onToggleCategory(category)}>
                  {badge}
                </button>
              ) : badge}
              {!isExcluded && <ScoreValue score={score} compact />}
              {!isExcluded && <span className="benchmark-meta">{overviewPointsText(score)}</span>}
            </span>
          );
        })}
      </span>
    </>
  );
}

function VerdictList({ answer, setup, criteria = setup?.rubric.criteria }: { answer: BenchmarkAnswer; setup?: BenchmarkSetup; criteria?: BenchmarkCriterion[] }) {
  if (!answer.verdicts) return null;
  return (
    <ul className="benchmark-verdicts">
      {answer.verdicts.map((verdict) => {
        const criterion = criteria?.find((entry) => entry.id === verdict.id);
        const mark = verdict.avoided ? '↪' : verdict.rating !== undefined ? `${verdict.rating}/10` : verdict.passed ? '✓' : '✗';
        const tone = verdict.avoided ? 'rated' : verdict.rating !== undefined ? 'rated' : verdict.passed ? 'passed' : 'failed';
        return (
          <li key={verdict.id}>
            <span className={`benchmark-verdict-mark ${tone}`}>{mark}</span>
            <span>
              {criterion && (
                <span className={`benchmark-criterion-kind ${criterionKindTone(criterion)}`}>{criterionKindLabel(criterion)}</span>
              )}
              {criterion && <CategoryBadge category={criterion.category} />}
              {verdict.avoided && <span className="benchmark-badge">Allowed avoidance</span>}
              {criterion ? criterion.text : verdict.id}
              {criterion?.avoidance && <small>Allowed avoidance: {criterion.avoidance.description} ({pointsText(criterion.avoidance.points)} / {pointsText(criterion.points)} pts)</small>}
              <small>{verdict.reason}</small>
            </span>
            <span className="benchmark-meta">
              {pointsText(verdict.earned)}{criterion ? ` / ${pointsText(criterion.points)}` : ''}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const liveStatusLabels: Record<BenchmarkAnswerUpdate['status'], string> = {
  writing: 'Writing…',
  answered: 'Waiting for judge',
  judging: 'Judging…',
  judged: 'Judged',
  'judge-error': 'Judge failed',
  failed: 'Failed',
};

function LiveRunView({
  set,
  repetitions,
  testLabel,
  progress,
  updates,
  onJudgeDecision,
  onCancel,
}: {
  set: BenchmarkSet;
  repetitions: number;
  testLabel: string;
  progress: BenchmarkProgress;
  updates: Record<string, BenchmarkAnswerUpdate>;
  onJudgeDecision: (setupIndex: number, decision: 'retry' | 'skip') => void;
  onCancel: () => void;
}) {
  const score = runScores(set.setups.map((setup, setupIndex) => summarizeSetup(setup,
    Object.values(updates)
      .filter((update) => update.setupIndex === setupIndex && update.status === 'judged' && update.entry)
      .map((update) => update.entry!),
  ))).overall;
  return (
    <div className="benchmark-live">
      <div className="benchmark-live-header">
        <div>
          <strong>{testLabel}: {progress.phase === 'answers' ? 'collecting answers' : 'waiting for the judge'}</strong>
          <span className="benchmark-meta">
            {progress.answered} of {progress.total} answered · {progress.judged} of {progress.total} judged
          </span>
        </div>
        <span className="benchmark-live-score">{score.percent !== undefined ? <ScoreValue score={score} /> : '–'}<small>so far</small></span>
        <button type="button" className="danger" onClick={onCancel}>Cancel Run</button>
      </div>
      <div className="benchmark-bar-track">
        <div className="benchmark-bar-fill overall"
          style={{ width: `${(progress.answered + progress.judged) / (progress.total * 2) * 100}%` }} />
      </div>
      <div className="benchmark-live-steps">
        {set.setups.map((setup, setupIndex) => {
          const judgeError = Object.values(updates)
            .find((update) => update.setupIndex === setupIndex && update.status === 'judge-error')?.error;
          return (
            <Fragment key={setup.id}>
              <div className="benchmark-live-step">
                <div className="benchmark-live-step-title">
                  <strong>{setup.title}</strong>
                </div>
                {Array.from({ length: repetitions }, (_, index) => index + 1).map((repetition) => {
                  const update = updates[`${setupIndex}:${repetition}`];
                  const status = update?.status;
                  return (
                    <div key={repetition} className={`benchmark-live-cell ${status ?? 'pending'}`}>
                      <span>Answer {repetition}</span>
                      <strong>
                        {status === 'judged'
                          ? `${pointsText(update.entry?.earned ?? 0)} / ${pointsText(setupMaxPoints(setup))}`
                          : status ? liveStatusLabels[status] : 'Pending'}
                      </strong>
                    </div>
                  );
                })}
              </div>
              {judgeError !== undefined && (
                <div className="benchmark-live-retry" role="alert">
                  <p>The judge reply could not be used: {judgeError} Retry?</p>
                  <button type="button" className="positive" onClick={() => onJudgeDecision(setupIndex, 'retry')}>Retry</button>
                  <button type="button" className="caution" onClick={() => onJudgeDecision(setupIndex, 'skip')}>Skip</button>
                  <button type="button" className="danger" onClick={onCancel}>Cancel Benchmark</button>
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

function StoryTasks({ run, set }: { run: BenchmarkRun; set?: BenchmarkSet }) {
  const characters = run.context?.characters ?? set?.characters;
  return (
    <div className="benchmark-story-tasks">
      {run.setups.some((setup) => !setup.categoryScores) && <p className="benchmark-warning">Legacy scoring: category totals were assigned by task, not by individual criterion.</p>}
      <p className="benchmark-note">
        Judge: {run.judge.label} ({run.judge.model}) ·
        {' '}{run.settings.repetitions} answers per task · context {run.settings.contextLength} tokens ·
        prompt about {run.settings.estimatedPromptTokens} tokens
      </p>
      {run.setups.map((result) => {
        const setup: BenchmarkSetup | undefined = result.setupTurns && result.targetCharacterId && result.rubric && result.criteria
          ? { id: result.setupId, title: result.title, type: result.type, targetCharacterId: result.targetCharacterId,
            setupTurns: result.setupTurns, rubric: { ...result.rubric, criteria: result.criteria } }
          : set?.setups.find((entry) => entry.id === result.setupId);
        return (
          <details key={result.setupId} className="benchmark-card">
            <summary>
              <strong>{result.title}</strong>
              <span className="benchmark-card-summary-end">
                <CriterionBadges criteria={result.criteria} fallback={result.type} />
                <span className="benchmark-meta benchmark-task-points">
                  {result.earned === undefined
                    ? 'failed'
                    : `${pointsText(result.earned)} / ${pointsText(result.maxPoints)} points`}
                </span>
              </span>
            </summary>
            {setup && <BenchmarkSetupTurns setup={setup} characters={characters} />}
            {result.answers.map((answer) => (
              <div key={answer.repetition} className="benchmark-answer">
                <h5>
                  Answer {answer.repetition}
                  {answer.earned !== undefined && (
                    <span className="benchmark-meta"> · {pointsText(answer.earned)} / {pointsText(result.maxPoints)} points</span>
                  )}
                </h5>
                {answer.error && <p className="benchmark-error">{answer.error}</p>}
                {answer.answer && <BenchmarkStoryText text={answer.answer} characters={characters} />}
                <VerdictList answer={answer} criteria={result.criteria} />
              </div>
            ))}
          </details>
        );
      })}
    </div>
  );
}

/** One collapsible section per story of a batch; its header is the story's score overview. */
function RunDetails({ runs, sets, excluded }: { runs: BenchmarkRun[]; sets: BenchmarkSet[]; excluded: ReadonlySet<BenchmarkCategory> }) {
  // Only one story is open at a time; a single story starts open.
  const [openStoryId, setOpenStoryId] = useState(runs.length === 1 ? runs[0].id : undefined);
  return (
    <div className="benchmark-run-details">
      {runs.map((run) => {
        const set = sets.find((entry) => entry.id === run.setId && entry.version === run.setVersion);
        const open = openStoryId === run.id;
        return (
          <section key={run.id} className={`benchmark-story${open ? ' open' : ''}`}>
            <button type="button" className="benchmark-story-header" aria-expanded={open}
              onClick={() => setOpenStoryId(open ? undefined : run.id)}>
              <span className="benchmark-story-title">
                <strong>{set?.name ?? run.setName}</strong>
                <span className="benchmark-meta">
                  v{run.setVersion} · {run.setups.length} {run.setups.length === 1 ? 'task' : 'tasks'} ·
                  {' '}created by {run.setCreatedBy}
                </span>
              </span>
              <ScoreOverview scores={run.scores} excluded={excluded} />
              <span className="benchmark-chevron" aria-hidden="true" />
            </button>
            {open && <StoryTasks run={run} set={set} />}
          </section>
        );
      })}
    </div>
  );
}

type PlannedTest = {
  set: BenchmarkSet;
  /** The test restricted to its selected tasks. */
  selected: BenchmarkSet;
  repetitions: number;
  estimatedPromptTokens: number;
};

export function BenchmarkDialog({
  connections,
  providerHealthById,
  nodeLlm,
  estimatedTokenBytesPerToken,
  onOpenProviders,
  onClose,
}: {
  connections: ConnectionPreset[];
  providerHealthById: Record<string, ProviderConnectionHealth>;
  nodeLlm: NodeLlmApi;
  estimatedTokenBytesPerToken?: number;
  onOpenProviders: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<BenchmarkTab>('results');
  const [showExplainer, setShowExplainer] = useState(false);
  const [showTestPicker, setShowTestPicker] = useState(false);
  const [importedSets, setImportedSets] = useState<BenchmarkSet[]>([]);
  const [runs, setRuns] = useState<BenchmarkRun[]>([]);
  const [status, setStatus] = useState('');
  const [viewedSetId, setViewedSetId] = useState(builtInBenchmarkSets[0].id);
  const [testSelection, setTestSelection] = useState<BenchmarkTestSelection>(defaultBenchmarkTestSelection);
  const [candidateId, setCandidateId] = useState('');
  const [judgeId, setJudgeId] = useState('');
  const [contextLength, setContextLength] = useState(defaultContextLength);
  const [smallContextConfirmed, setSmallContextConfirmed] = useState(false);
  const [activeTest, setActiveTest] = useState<{ test: PlannedTest; label: string }>();
  const [progress, setProgress] = useState<BenchmarkProgress>();
  const [liveUpdates, setLiveUpdates] = useState<Record<string, BenchmarkAnswerUpdate>>({});
  const [openBatchId, setOpenBatchId] = useState<string>();
  const [resultSort, setResultSort] = useState<ResultSort>('score');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string>();
  // Categories left out of every total, the ranking and the exported image; Solo Acting starts excluded.
  const [excludedCategories, setExcludedCategories] = useState<ReadonlySet<BenchmarkCategory>>(defaultExcludedCategories);
  const abortRef = useRef<AbortController | null>(null);
  // Judge tasks that failed wait here until the user chooses Retry or Skip.
  const judgeDecisionsRef = useRef(new Map<number, (decision: 'retry' | 'skip') => void>());
  const isRunning = activeTest !== undefined;
  const backdropDismiss = useBackdropDismiss<HTMLDivElement>(() => {
    if (!abortRef.current) onClose();
  });
  const escapeDialogRef = useEscapeDismiss<HTMLElement>(() => {
    if (!abortRef.current) onClose();
  });

  useEffect(() => {
    let cancelled = false;
    const storage = window.rpgraph?.benchmarks;
    if (!storage) return;
    void Promise.all([storage.list('sets'), storage.list('runs')]).then(([storedSets, storedRuns]) => {
      if (cancelled) return;
      const sets: BenchmarkSet[] = [];
      for (const entry of storedSets) {
        try {
          sets.push(parseBenchmarkSet(entry));
        } catch {
          // A damaged stored set stays on disk and is simply not offered.
        }
      }
      setImportedSets(sets);
      setRuns(storedRuns.filter(isBenchmarkRun));
    }).catch((error) => {
      if (!cancelled) setStatus(`Stored benchmarks could not be loaded: ${errorText(error)}`);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const sets = useMemo(() => [...builtInBenchmarkSets, ...importedSets], [importedSets]);
  const viewedSet = sets.find((set) => set.id === viewedSetId) ?? sets[0];
  const textConnections = connections.filter((connection) =>
    isTextGenerationConnection(connection, providerHealthById[connection.id]));
  const connectionOptions = textConnections.map((connection) => ({
    ...providerOption(connection, providerHealthById[connection.id]),
    label: connection.model ? `${connection.label} (${connection.model})` : connection.label,
  }));
  // The shared select falls back to its first option, so an explicit placeholder marks "nothing chosen".
  const candidateOptions = [{ value: '', label: 'Please select a model to test', disabled: true }, ...connectionOptions];
  const judgeOptions = [{ value: '', label: 'Please select a judge model', disabled: true }, ...connectionOptions];
  const setOptions = sets.map((set) => ({ value: set.id, label: `${set.name} v${set.version}` }));
  const candidate = textConnections.find((connection) => connection.id === candidateId);
  const judge = textConnections.find((connection) => connection.id === judgeId);
  const judgesItself = !!candidate && !!judge && sameModel(candidate, judge);

  const plannedTests = useMemo(() => {
    const metrics = new TextMetricsApi(estimatedTokenBytesPerToken);
    return sets.flatMap((set): PlannedTest[] => {
      const choice = benchmarkTestChoice(testSelection, set.id);
      const setups = set.setups.filter((setup) => !choice.excludedSetupIds.includes(setup.id));
      if (!choice.enabled || setups.length === 0) return [];
      return [{
        set,
        selected: { ...set, setups },
        repetitions: testSelection.repetitions,
        estimatedPromptTokens: Math.max(...setups.map((setup) => metrics.measure(candidatePrompt(set, setup)).tokens)),
      }];
    });
  }, [estimatedTokenBytesPerToken, sets, testSelection]);
  const plannedCalls = plannedTests.reduce((sum, test) => sum + test.selected.setups.length * test.repetitions, 0);
  const longestPromptTokens = Math.max(0, ...plannedTests.map((test) => test.estimatedPromptTokens));
  const requiredContext = longestPromptTokens + benchmarkAnswerReserveTokens;
  const contextTooSmall = plannedTests.length > 0 && contextLength < requiredContext;
  // A judge on a certainly remote provider needs no local model swap and can score in parallel.
  const judgeImmediately = !!judge && isOnlineProviderConnection(judge);
  const canStart = !!candidate && !!judge && !isRunning && plannedTests.length > 0 &&
    (!contextTooSmall || smallContextConfirmed);
  const testSummary = plannedTests.length === 0
    ? 'Please select tests'
    : plannedTests.length === 1
      ? `${plannedTests[0].set.name} · ${plannedTests[0].selected.setups.length} of ${plannedTests[0].set.setups.length} tasks · ${plannedTests[0].repetitions}×`
      : `${plannedTests.length} tests · ${plannedTests.reduce((sum, test) => sum + test.selected.setups.length, 0)} tasks`;

  async function importSet() {
    setStatus('');
    try {
      const file = await window.rpgraph.loadJsonFile({ title: 'Import Benchmark Test' });
      if (file.canceled || !file.contents) return;
      const set = parseBenchmarkSet(JSON.parse(file.contents));
      if (builtInBenchmarkSets.some((entry) => entry.id === set.id)) {
        throw new Error(`The id "${set.id}" belongs to a built-in test.`);
      }
      await window.rpgraph.benchmarks?.save('sets', set.id, set);
      setImportedSets((current) => [...current.filter((entry) => entry.id !== set.id), set]);
      setViewedSetId(set.id);
      setStatus(`Imported "${set.name}".`);
    } catch (error) {
      setStatus(`Import failed: ${errorText(error)}`);
    }
  }

  async function deleteSet(set: BenchmarkSet) {
    try {
      await window.rpgraph.benchmarks?.delete('sets', set.id);
      setImportedSets((current) => current.filter((entry) => entry.id !== set.id));
      setViewedSetId(builtInBenchmarkSets[0].id);
    } catch (error) {
      setStatus(`Delete failed: ${errorText(error)}`);
    }
  }

  async function startRun() {
    if (!candidate || !judge || !canStart) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('');
    let finished = 0;
    // Tests started together share a batch id and form one result row.
    const batchId = `batch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      for (const [index, test] of plannedTests.entries()) {
        judgeDecisionsRef.current.clear();
        setLiveUpdates({});
        setProgress(undefined);
        setActiveTest({
          test,
          label: plannedTests.length > 1 ? `Test ${index + 1} of ${plannedTests.length} · ${test.set.name}` : test.set.name,
        });
        const run = await runBenchmark({
          set: test.selected,
          candidate: modelRef(candidate),
          judge: modelRef(judge),
          settings: {
            repetitions: test.repetitions,
            contextLength,
            estimatedPromptTokens: test.estimatedPromptTokens,
            candidateTemperature: candidate.temperature,
            judgeTemperature: 0,
          },
          complete: (request) => nodeLlm.complete(request),
          judgeImmediately,
          signal: controller.signal,
          onProgress: setProgress,
          onAnswerUpdate: (update) => {
            setLiveUpdates((current) => ({ ...current, [`${update.setupIndex}:${update.repetition}`]: update }));
          },
          // The test only finishes once the user retries or skips every failed judgment or cancels the run.
          onJudgeFailure: ({ setupIndex }) =>
            new Promise((resolve) => judgeDecisionsRef.current.set(setupIndex, resolve)),
        });
        run.totalSetupCount = test.set.setups.length;
        run.batchId = batchId;
        // Each test is saved as soon as it finishes, so a later cancel keeps it.
        await window.rpgraph.benchmarks?.save('runs', run.id, run);
        setRuns((current) => [...current, run]);
        setOpenBatchId(batchId);
        finished += 1;
      }
      setTab('results');
      setStatus(finished === 1 ? 'Test finished.' : `${finished} tests finished.`);
    } catch (error) {
      const kept = finished > 0 ? ` ${finished} finished ${finished === 1 ? 'test was' : 'tests were'} saved.` : '';
      setStatus(controller.signal.aborted
        ? `Run cancelled. The unfinished test was not saved.${kept}`
        : `Run failed: ${errorText(error)}${kept}`);
    } finally {
      judgeDecisionsRef.current.clear();
      abortRef.current = null;
      setActiveTest(undefined);
      setProgress(undefined);
    }
  }

  async function deleteRun(run: BenchmarkRun) {
    try {
      await window.rpgraph.benchmarks?.delete('runs', run.id);
      setRuns((current) => current.filter((entry) => entry.id !== run.id));
    } catch (error) {
      setStatus(`Delete failed: ${errorText(error)}`);
    }
  }

  async function exportRun(run: BenchmarkRun) {
    try {
      await window.rpgraph.benchmarks?.exportJson(`benchmark-${run.setId}-${run.candidate.model || run.candidate.label}`, run);
    } catch (error) {
      setStatus(`Export failed: ${errorText(error)}`);
    }
  }

  async function deleteBatch(batch: BenchmarkRun[]) {
    for (const run of batch) await deleteRun(run);
  }

  async function exportBatch(batch: BenchmarkRun[]) {
    for (const run of batch) await exportRun(run);
  }

  // A batch is one result row: the stories one model answered in the same start.
  const batches = new Map<string, BenchmarkRun[]>();
  for (const run of [...runs].sort((first, second) => first.createdAt.localeCompare(second.createdAt))) {
    const key = run.batchId ?? run.id;
    batches.set(key, [...(batches.get(key) ?? []), run]);
  }
  // Rows are comparable only when they cover the same tests and versions.
  const runGroups = new Map<string, BenchmarkRun[][]>();
  for (const batch of [...batches.values()].sort((first, second) => second[0].createdAt.localeCompare(first[0].createdAt))) {
    const key = batch.map((run) => `${run.setId}@${run.setVersion}:${run.setups.every((setup) => setup.categoryScores) ? "criteria" : "legacy"}:${run.judgingMode ?? "single-answer"}`).sort().join('+');
    runGroups.set(key, [...(runGroups.get(key) ?? []), batch]);
  }
  const countedScores = (batch: BenchmarkRun[]) => scoresWithoutCategories(batchScores(batch), excludedCategories);
  if (resultSort === 'score') {
    for (const groupBatches of runGroups.values()) {
      groupBatches.sort((first, second) => (halvingScore(countedScores(second).overall) ?? -1) - (halvingScore(countedScores(first).overall) ?? -1));
    }
  }

  function toggleCategory(category: BenchmarkCategory) {
    setExcludedCategories((current) => {
      const next = new Set(current);
      if (next.has(category)) next.delete(category);
      else if (benchmarkCategories.length - next.size > minCountedCategories) next.add(category);
      return next;
    });
  }

  async function exportImage() {
    setStatus('');
    try {
      const sections = benchmarkImageSections([...runGroups.values()], countedScores);
      const categories = benchmarkCategories.filter((category) => !excludedCategories.has(category));
      const fontFamily = getComputedStyle(document.body).getPropertyValue('--rpgraph-ui-font').trim() || 'sans-serif';
      const bytes = await benchmarkImageJpeg(sections, categories, fontFamily);
      const result = await window.rpgraph.benchmarks?.exportImage(`benchmark-results-${new Date().toISOString().slice(0, 10)}`, bytes);
      if (result && !result.canceled) setStatus('Image exported.');
    } catch (error) {
      setStatus(`Export failed: ${errorText(error)}`);
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation" {...backdropDismiss}>
      <section ref={escapeDialogRef} className="benchmark-dialog" role="dialog" aria-modal="true" aria-labelledby="benchmark-dialog-title">
        <div className="dialog-header benchmark-header">
          <div className="benchmark-heading">
            <h2 id="benchmark-dialog-title">Benchmarks</h2>
            <p>
              Test how well a model recalls story context and plays characters in multi-character roleplay.
              {' '}{benchmarkScopeNote}
              {' '}<button type="button" className="benchmark-text-link" onClick={() => setShowExplainer(true)}>How it works ⓘ</button>
            </p>
          </div>
          <button className="close-button" type="button" disabled={isRunning} onClick={onClose}>Close</button>
        </div>
        <div className="benchmark-tabs">
          <div className="benchmark-tablist" role="tablist" aria-label="Benchmark views">
            {benchmarkTabs.map((entry) => (
              <button key={entry.id} type="button" role="tab" aria-selected={tab === entry.id}
                id={`benchmark-tab-${entry.id}`} aria-controls="benchmark-tab-panel"
                className={`benchmark-tab${tab === entry.id ? ' active' : ''}`} onClick={() => setTab(entry.id)}>
                {entry.label}
                {entry.id === 'sets' && <span className="benchmark-count">{sets.length}</span>}
                {entry.id === 'results' && batches.size > 0 && <span className="benchmark-count">{batches.size}</span>}
              </button>
            ))}
          </div>
          {tab === 'results' && batches.size > 0 && (
            <div className="benchmark-result-actions">
              <button type="button" className="benchmark-text-link" onClick={() => void exportImage()}>Export as Image</button>
              {batches.size > 1 && (
                <div className="benchmark-result-sort" role="group" aria-label="Sort results">
                  <span>Sort by</span>
                  {resultSorts.map((entry) => (
                    <button key={entry.id} type="button" aria-pressed={resultSort === entry.id}
                      className={`benchmark-text-link${resultSort === entry.id ? ' active' : ''}`} onClick={() => setResultSort(entry.id)}>
                      {entry.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {tab === 'run' && (
          <div className="benchmark-selectors">
            <label>
              <span>Tests</span>
              <button type="button" className="benchmark-test-button" disabled={isRunning} onClick={() => setShowTestPicker(true)}>
                <span>{testSummary}</span>
                <span aria-hidden="true">▾</span>
              </button>
            </label>
            <label>
              <span>Model under test</span>
              <NodeCustomSelect value={candidateId} disabled={isRunning} onChange={setCandidateId} options={candidateOptions} />
            </label>
            <label>
              <span>Judge model</span>
              <NodeCustomSelect value={judgeId} disabled={isRunning} onChange={setJudgeId} options={judgeOptions} />
            </label>
            <button type="button" disabled={isRunning} onClick={onOpenProviders}>Providers</button>
          </div>
        )}
        <div className="benchmark-body" role="tabpanel" id="benchmark-tab-panel" aria-labelledby={`benchmark-tab-${tab}`}>
          {tab === 'sets' && (
            <>
              <div className="benchmark-toolbar">
                <div className="benchmark-toolbar-select">
                  <NodeCustomSelect value={viewedSet.id} onChange={setViewedSetId} options={setOptions} />
                </div>
                <p className="benchmark-note">
                  A test is fixed once it exists, so every model gets the same story, tasks and scoring guides.
                </p>
                <button type="button" onClick={() => void importSet()}>Import Test JSON</button>
                {!builtInBenchmarkSets.includes(viewedSet) && (
                  <button type="button" className="danger" disabled={isRunning} onClick={() => void deleteSet(viewedSet)}>Delete Test</button>
                )}
              </div>
              <BenchmarkSetViewer set={viewedSet} />
            </>
          )}

          {tab === 'run' && (
            <div className="benchmark-run-form">
              {(!candidate || !judge) && textConnections.length > 0 && (
                <p className="benchmark-warning">Choose the model under test and the judge model above.</p>
              )}
              {plannedTests.length === 0 && (
                <p className="benchmark-warning">Select at least one test with one task above.</p>
              )}
              <label>
                <span>Candidate context length (tokens)</span>
                <input type="number" min={1000} step={1000} value={contextLength} disabled={isRunning}
                  onChange={(event) => {
                    setContextLength(Math.max(0, Math.round(Number(event.target.value)) || 0));
                    setSmallContextConfirmed(false);
                  }} />
              </label>
              {plannedTests.length > 0 && (
                <ul className="benchmark-plan">
                  {plannedTests.map((test) => (
                    <li key={test.set.id}>
                      <strong>{test.set.name}</strong>
                      <span>
                        {test.selected.setups.length} of {test.set.setups.length} tasks × {test.repetitions} answers
                        = {test.selected.setups.length * test.repetitions} answers
                      </span>
                      <span className="benchmark-meta">prompt about {test.estimatedPromptTokens} tokens</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="benchmark-note">
                {plannedCalls} candidate and {plannedTests.reduce((sum, test) => sum + test.selected.setups.length, 0)} judge calls planned (excluding retries). With {benchmarkAnswerReserveTokens} tokens
                for the answer the candidate needs about {requiredContext} tokens of context.
                The candidate uses the sampling settings of its provider; the judge runs at temperature 0.
                {judge && (judgeImmediately
                  ? ' The online judge waits for all answers of a task, then scores them together while the candidate continues with the next task.'
                  : ' The judge may run locally, so it waits for all candidate answers, then scores one task batch per call.')}
              </p>
              {textConnections.length === 0 && (
                <p className="benchmark-warning">Add text providers under Providers first.</p>
              )}
              {judgesItself && (
                <p className="benchmark-warning">The model under test and the judge are the same model, so it scores its own answers. For comparable results the judge should always be a smarter model than the one under test.</p>
              )}
              {contextTooSmall && (
                <div className="benchmark-warning">
                  <p>
                    The context length of {contextLength} tokens is smaller than the required {requiredContext} tokens.
                    The model would lose the beginning of the story and the result would not be comparable.
                  </p>
                  <label className="benchmark-confirm">
                    <input type="checkbox" checked={smallContextConfirmed} disabled={isRunning}
                      onChange={(event) => setSmallContextConfirmed(event.target.checked)} />
                    <span>Run anyway</span>
                  </label>
                </div>
              )}
              {activeTest && progress ? (
                <LiveRunView set={activeTest.test.selected} repetitions={activeTest.test.repetitions} testLabel={activeTest.label}
                  progress={progress} updates={liveUpdates} onCancel={() => abortRef.current?.abort()}
                  onJudgeDecision={(setupIndex, decision) => {
                    const decide = judgeDecisionsRef.current.get(setupIndex);
                    judgeDecisionsRef.current.delete(setupIndex);
                    decide?.(decision);
                  }} />
              ) : (
                <button type="button" className="primary" disabled={!canStart} onClick={() => void startRun()}>
                  Start Benchmark
                </button>
              )}
            </div>
          )}

          {tab === 'results' && (
            <>
              {runs.length === 0 && <BenchmarkExplainer />}
              {[...runGroups.entries()].map(([key, groupBatches]) => {
                const mixedJudges = new Set(groupBatches.map((batch) => modelKey(batch[0].judge))).size > 1;
                return (
                  <div key={key} className="benchmark-run-group">
                    {mixedJudges && (
                      <p className="benchmark-warning">These runs were scored by different judges and are only partly comparable.</p>
                    )}
                    {groupBatches.map((batch) => {
                      const first = batch[0];
                      const batchKey = first.batchId ?? first.id;
                      const isOpen = openBatchId === batchKey;
                      const confirmingDelete = confirmDeleteKey === batchKey;
                      const scores = batchScores(batch);
                      const taskCount = batch.reduce((sum, run) => sum + run.setups.length, 0);
                      const totalTaskCount = batch.reduce((sum, run) => sum + (run.totalSetupCount ??
                        sets.find((entry) => entry.id === run.setId && entry.version === run.setVersion)?.setups.length ??
                        run.setups.length), 0);
                      const repetitions = [...new Set(batch.map((run) => run.settings.repetitions))];
                      return (
                        <div key={batchKey} className={`benchmark-run-row${isOpen ? ' selected' : ''}`}>
                          <div className="benchmark-run-summary">
                            <div className="benchmark-run-title">
                              <strong>{first.candidate.model || first.candidate.label}</strong>
                              <small>{first.candidate.label} · {new Date(first.createdAt).toLocaleString()}</small>
                              <small>
                                Judge: {first.judge.model || first.judge.label} · {repetitions.join('/')}× per task
                                {batch.length > 1 && ` · ${batch.length} stories, ${taskCount} tasks`}
                                {totalTaskCount > taskCount && (
                                  <span className="benchmark-badge negative">{taskCount} of {totalTaskCount} tasks</span>
                                )}
                              </small>
                            </div>
                            <ScoreOverview scores={scores} excluded={excludedCategories} onToggleCategory={toggleCategory} />
                            <div className="benchmark-run-actions">
                              {confirmingDelete ? (
                                <button type="button" onClick={() => setConfirmDeleteKey(undefined)}>Cancel</button>
                              ) : (
                                <button type="button" aria-expanded={isOpen} onClick={() => setOpenBatchId(isOpen ? undefined : batchKey)}>
                                  {isOpen ? 'Hide Details' : 'Details'}
                                </button>
                              )}
                              {isOpen && <button type="button" onClick={() => void exportBatch(batch)}>Export JSON</button>}
                              {/* Deleting needs a second click on the same button. */}
                              <button type="button" className="danger" onClick={() => {
                                if (!confirmingDelete) return setConfirmDeleteKey(batchKey);
                                setConfirmDeleteKey(undefined);
                                void deleteBatch(batch);
                              }}>
                                {confirmingDelete ? 'OK' : 'Delete'}
                              </button>
                            </div>
                          </div>
                          {isOpen && <RunDetails runs={batch} sets={sets} excluded={excludedCategories} />}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </>
          )}
        </div>
        {status && <p className="benchmark-status" role="status">{status}</p>}
      </section>
      {showExplainer && <BenchmarkExplainerDialog onClose={() => setShowExplainer(false)} />}
      {showTestPicker && (
        <BenchmarkTestPicker sets={sets} selection={testSelection} onChange={setTestSelection}
          onClose={() => setShowTestPicker(false)} />
      )}
    </div>
  );
}
