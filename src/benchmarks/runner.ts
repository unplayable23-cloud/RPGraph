import { benchmarkJudgeInstructions } from './judgeInstructions';
import { candidatePrompt, judgePrompt, parseJudgeBatchReply } from './prompts';
import { roundPoints, runScores, summarizeSetup } from './scoring';
import type {
  BenchmarkAnswer,
  BenchmarkModelRef,
  BenchmarkRun,
  BenchmarkRunSettings,
  BenchmarkSet,
} from './types';

const candidateAttempts = 2;
const judgeAttempts = 3;

export type BenchmarkProgress = {
  phase: 'answers' | 'judging';
  setupIndex: number;
  setupCount: number;
  repetition: number;
  repetitions: number;
  setupTitle: string;
  answered: number;
  judged: number;
  total: number;
};

/** Live state of one answer while the run is in progress. */
export type BenchmarkAnswerUpdate = {
  setupIndex: number;
  repetition: number;
  status: 'writing' | 'answered' | 'judging' | 'judged' | 'judge-error' | 'failed';
  entry?: BenchmarkAnswer;
  /** Set with `judge-error` while the run waits for the user to retry, skip or cancel. */
  error?: string;
};

type BenchmarkJudgeFailure = { setupIndex: number; error: string };
type BenchmarkJudgeDecision = 'retry' | 'skip' | 'cancel';

type BenchmarkCompletion = (request: {
  connectionId: string;
  prompt: string;
  label: string;
  purpose: string;
  temperature?: number;
  useConnectionSampling?: boolean;
  signal: AbortSignal;
}) => Promise<{ text: string }>;

type RunBenchmarkOptions = {
  set: BenchmarkSet;
  candidate: BenchmarkModelRef;
  judge: BenchmarkModelRef;
  settings: BenchmarkRunSettings;
  complete: BenchmarkCompletion;
  /**
   * Judge a completed task batch while the candidate writes the next task. Only
   * safe when the judge is an online provider that needs no local model swap.
   */
  judgeImmediately?: boolean;
  signal: AbortSignal;
  onProgress: (progress: BenchmarkProgress) => void;
  onAnswerUpdate?: (update: BenchmarkAnswerUpdate) => void;
  /**
   * Called after a failed judge call instead of retrying automatically. The
   * task waits until it resolves: `retry` repeats the call, `skip` keeps the
   * answers unscored for a later manual review, and `cancel` ends the run.
   */
  onJudgeFailure?: (failure: BenchmarkJudgeFailure) => Promise<BenchmarkJudgeDecision>;
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function attempt<T>(attempts: number, signal: AbortSignal, task: () => Promise<T>) {
  let lastError: unknown;
  for (let index = 0; index < attempts; index += 1) {
    if (signal.aborted) throw new Error('The benchmark run was cancelled.');
    try {
      const result = await task();
      if (signal.aborted) throw new Error('The benchmark run was cancelled.');
      return result;
    } catch (error) {
      lastError = error;
    }
  }
  if (signal.aborted) throw new Error('The benchmark run was cancelled.');
  throw lastError;
}

/** Waits for a user decision, but a cancelled run never stays blocked on it. */
function untilAborted<T>(signal: AbortSignal, pending: Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(new Error('The benchmark run was cancelled.'));
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
  });
}

/**
 * By default every candidate answer is collected before judging starts, so a
 * local candidate and a local judge are each loaded only once.
 */
export async function runBenchmark({
  set,
  candidate,
  judge,
  settings,
  complete,
  judgeImmediately = false,
  signal,
  onProgress,
  onAnswerUpdate,
  onJudgeFailure,
}: RunBenchmarkOptions): Promise<BenchmarkRun> {
  if (!set.setups.length || !Number.isInteger(settings.repetitions) || settings.repetitions < 1 || settings.repetitions > 3) {
    throw new Error('A benchmark run needs tasks and one, two or three answers per task.');
  }
  const answersBySetup = set.setups.map(() => [] as BenchmarkAnswer[]);
  const total = set.setups.length * settings.repetitions;
  let answered = 0;
  let judged = 0;
  let current: Pick<BenchmarkProgress, 'phase' | 'setupIndex' | 'repetition'> =
    { phase: 'answers', setupIndex: 0, repetition: 1 };
  const report = (next = current) => {
    current = next;
    onProgress({
      ...current,
      setupCount: set.setups.length,
      repetitions: settings.repetitions,
      setupTitle: set.setups[current.setupIndex].title,
      answered,
      judged,
      total,
    });
  };

  const judgeSetup = async (setupIndex: number) => {
    const setup = set.setups[setupIndex];
    const entries = answersBySetup[setupIndex].filter((entry) => entry.answer !== undefined);
    if (!entries.length) return;
    const prompt = judgePrompt(set, setup, entries.map((entry) => ({ repetition: entry.repetition, answer: entry.answer! })));
    const judgeOnce = async () => {
      const completion = await complete({
        connectionId: judge.connectionId,
        prompt,
        label: 'Benchmark Judge',
        purpose: 'the benchmark judge',
        temperature: settings.judgeTemperature,
        signal,
      });
      return parseJudgeBatchReply(completion.text, setup.rubric.criteria, entries.map((entry) => entry.repetition));
    };
    for (;;) {
      for (const entry of entries) onAnswerUpdate?.({ setupIndex, repetition: entry.repetition, status: 'judging', entry });
      let failure: string;
      try {
        // With a failure handler the user decides about every retry.
        const results = await attempt(onJudgeFailure ? 1 : judgeAttempts, signal, judgeOnce);
        for (const [index, entry] of entries.entries()) {
          entry.verdicts = results[index].verdicts;
          entry.earned = roundPoints(entry.verdicts.reduce((sum, verdict) => sum + verdict.earned, 0));
        }
        break;
      } catch (error) {
        if (signal.aborted) throw error;
        failure = errorMessage(error);
      }
      if (onJudgeFailure) {
        for (const entry of entries) {
          onAnswerUpdate?.({ setupIndex, repetition: entry.repetition, status: 'judge-error', entry, error: failure });
        }
        const decision = await untilAborted(signal, onJudgeFailure({ setupIndex, error: failure }));
        if (decision === 'cancel') throw new Error('The benchmark run was cancelled.');
        if (decision === 'retry') continue;
      }
      // Skipped answers stay unscored with their error, so the task can be reviewed later.
      for (const entry of entries) entry.error = `Judge: ${failure}`;
      break;
    }
    for (const entry of entries) {
      judged += 1;
      onAnswerUpdate?.({
        setupIndex,
        repetition: entry.repetition,
        status: entry.earned === undefined ? 'failed' : 'judged',
        entry: { ...entry },
      });
    }
    report();
  };

  const pendingJudgments: Promise<void>[] = [];
  for (const [setupIndex, setup] of set.setups.entries()) {
    const prompt = candidatePrompt(set, setup);
    for (let repetition = 1; repetition <= settings.repetitions; repetition += 1) {
      report({ phase: 'answers', setupIndex, repetition });
      onAnswerUpdate?.({ setupIndex, repetition, status: 'writing' });
      let entry: BenchmarkAnswer;
      try {
        const answer = await attempt(candidateAttempts, signal, async () => {
          const completion = await complete({
            connectionId: candidate.connectionId,
            prompt,
            label: 'Benchmark Candidate',
            purpose: 'the benchmark candidate',
            useConnectionSampling: true,
            signal,
          });
          const text = completion.text.trim();
          if (!text) throw new Error('The candidate returned an empty answer.');
          return text;
        });
        entry = { repetition, answer };
      } catch (error) {
        if (signal.aborted) throw error;
        entry = { repetition, error: `Candidate: ${errorMessage(error)}` };
        judged += 1;
      }
      answersBySetup[setupIndex].push(entry);
      answered += 1;
      report();
      onAnswerUpdate?.({ setupIndex, repetition, status: entry.answer === undefined ? 'failed' : 'answered', entry });
    }
    if (judgeImmediately) {
      const judgment = judgeSetup(setupIndex);
      // Cancellation is propagated by the active loop or the final wait.
      judgment.catch(() => {});
      pendingJudgments.push(judgment);
    }
  }

  if (judgeImmediately) {
    report({ ...current, phase: 'judging' });
    await Promise.all(pendingJudgments);
  } else {
    for (const [setupIndex] of set.setups.entries()) {
      report({ phase: 'judging', setupIndex, repetition: 1 });
      await judgeSetup(setupIndex);
    }
  }

  if (signal.aborted) throw new Error('The benchmark run was cancelled.');
  const setups = set.setups.map((setup, index) => summarizeSetup(setup, answersBySetup[index]));
  const createdAt = new Date().toISOString();
  return {
    format: 'rpgraph-benchmark-run',
    judgingMode: 'task-batch',
    context: structuredClone({
      setting: set.setting,
      language: set.language,
      characters: set.characters,
      story: set.story,
      facts: set.facts,
      judgeInstructions: benchmarkJudgeInstructions,
    }),
    id: `run-${createdAt.replace(/[^0-9]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`,
    setId: set.id,
    setVersion: set.version,
    setName: set.name,
    setCreatedBy: set.createdBy,
    createdAt,
    candidate,
    judge,
    settings,
    setups,
    scores: runScores(setups),
  };
}
