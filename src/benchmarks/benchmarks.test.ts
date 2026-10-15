import { expect, it } from 'vitest';
import { benchmarkJudgeInstructions } from './judgeInstructions';
import { builtInBenchmarkSets } from './builtInSets';
import { candidatePrompt, judgePrompt, parseJudgeReply, parseJudgeBatchReply } from './prompts';
import { benchmarkTestChoice, defaultBenchmarkRepetitions, defaultBenchmarkTestSelection } from './testSelection';
import { runBenchmark } from './runner';
import { halvingScore, runScores, scoresWithoutCategories, setupMaxPoints, summarizeSetup } from './scoring';
import type { BenchmarkRunSettings } from './types';
import { isBenchmarkRun, parseBenchmarkSet } from './validation';
import { TextMetricsApi } from '../llm/tokenMetrics';

const set = builtInBenchmarkSets[0];
const settings: BenchmarkRunSettings = {
  repetitions: 2,
  contextLength: 8192,
  estimatedPromptTokens: 3000,
  judgeTemperature: 0,
};
const candidate = { connectionId: 'candidate', label: 'Small', model: 'small-model' };
const judge = { connectionId: 'judge', label: 'Large', model: 'large-model' };

it('ships a complete long-context hearing with bounded prompts and private scoring evidence', () => {
  const hearing = builtInBenchmarkSets.find((entry) => entry.id === 'last-light-hearing-40-turns');
  expect(hearing).toBeDefined();
  if (!hearing) throw new Error('Missing hearing benchmark.');
  expect(parseBenchmarkSet(hearing)).toEqual(hearing);
  expect(hearing.story).toHaveLength(40);
  expect(hearing.characters).toHaveLength(5);
  expect(hearing.setups).toHaveLength(13);
  expect(hearing.setups.reduce((sum, setup) => sum + setupMaxPoints(setup), 0)).toBe(130);
  const metrics = new TextMetricsApi();
  for (const setup of hearing.setups) {
    const prompt = candidatePrompt(hearing, setup);
    expect(setupMaxPoints(setup)).toBe(10);
    expect(metrics.measure(prompt).tokens).toBeGreaterThanOrEqual(9500);
    expect(metrics.measure(prompt).tokens).toBeLessThanOrEqual(11000);
    expect(prompt).toContain('Turn 41');
    expect(prompt).not.toContain('# Scoring card');
    expect(prompt).not.toContain(setup.rubric.expectedBehavior);
    expect(setup.rubric.exampleAnswer).toBeTruthy();
    expect(prompt).not.toContain(setup.rubric.exampleAnswer!);
    expect(judgePrompt(hearing, setup, 'Answer')).toContain(setup.rubric.exampleAnswer!);
    for (const factId of setup.rubric.relevantFacts) {
      const fact = hearing.facts.find((entry) => entry.id === factId);
      expect(fact?.turn).toBeLessThanOrEqual(hearing.story.length);
    }
  }
});

it('introduces hearing evidence only in its independent continuation', () => {
  const hearing = builtInBenchmarkSets.find((entry) => entry.id === 'last-light-hearing-40-turns')!;
  const disclosure = hearing.setups.find((entry) => entry.id === 's10')!;
  const unopened = hearing.setups.find((entry) => entry.id === 's12')!;
  const testimony = disclosure.setupTurns[0].text;
  expect(candidatePrompt(hearing, disclosure)).toContain(testimony);
  expect(candidatePrompt(hearing, unopened)).not.toContain(testimony);
  expect(judgePrompt(hearing, disclosure, 'Answer')).toContain(testimony);
  expect(judgePrompt(hearing, unopened, 'Answer')).not.toContain(testimony);
});

function fullMarks(setupIndex: number) {
  return JSON.stringify({
    criteria: set.setups[setupIndex].rubric.criteria.map((criterion) => criterion.scale === 'range'
      ? { id: criterion.id, rating: 10, reason: 'ok' }
      : { id: criterion.id, passed: true, reason: 'ok' }),
  });
}

function batchMarks(setupIndex: number, repetitions = [1, 2]) {
  return JSON.stringify({ answers: repetitions.map((repetition) => ({ repetition, ...JSON.parse(fullMarks(setupIndex)) })) });
}

it('ships a built-in set with four characters, ten turns and differently sized tasks of every type', () => {
  expect(set.characters).toHaveLength(4);
  expect(set.story).toHaveLength(10);
  expect(set.setups).toHaveLength(7);
  expect(new Set(set.setups.map((setup) => setup.type))).toEqual(new Set(['knowledge', 'emotional', 'isolation', 'agency']));
  expect(new Set(set.setups.map(setupMaxPoints)).size).toBeGreaterThan(1);
  expect(set.setups.some((setup) => setup.negativeCase)).toBe(true);
});

it('keeps the fact register and scoring card out of the candidate prompt', () => {
  const setup = set.setups[1];
  const prompt = candidatePrompt(set, setup);
  expect(prompt).toContain('Turn 12');
  expect(prompt).toContain('exclusively as Mara');
  expect(prompt).toContain('Speech Style:');
  expect(prompt).not.toContain(setup.rubric.expectedBehavior);
  expect(prompt).not.toContain(setup.rubric.criteria[0].text);
  for (const fact of set.facts) expect(prompt).not.toContain(fact.fact);
  expect(judgePrompt(set, setup, 'Answer text.')).toContain(setup.rubric.criteria[0].text);
});

it('scores binary and range criteria from a judge reply wrapped in extra text', () => {
  const criteria = set.setups[0].rubric.criteria;
  const verdicts = parseJudgeReply(`Here is my verdict:\n\`\`\`json\n${JSON.stringify({
    criteria: [
      { id: 'k1', passed: true, reason: 'stops him' },
      { id: 'k2', passed: false, reason: 'no reason given' },
      { id: 'k3', rating: 5, reason: 'somewhat loud' },
      { id: 'k4', passed: true, reason: '' },
      { id: 'k5', passed: true, reason: '' },
    ],
  })}\n\`\`\``, criteria);
  expect(verdicts.map((verdict) => verdict.earned)).toEqual([3, 0, 1.5, 1, 1]);
});

it('rejects judge replies that are invalid or incomplete', () => {
  const criteria = set.setups[0].rubric.criteria;
  expect(() => parseJudgeReply('no json here', criteria)).toThrow();
  expect(() => parseJudgeReply('{"criteria":[{"id":"k1","passed":true}]}', criteria)).toThrow(/k2/);
  expect(() => parseJudgeReply(fullMarks(0).replace('"rating":10', '"rating":"high"'), criteria)).toThrow(/rating/);
});

it('weights criterion categories across task types and excludes failed answers', () => {
  const first = set.setups[0];
  const third = set.setups[2];
  const answer = (setupIndex: number) => {
    const verdicts = parseJudgeReply(fullMarks(setupIndex), set.setups[setupIndex].rubric.criteria);
    return { repetition: 1, verdicts, earned: verdicts.reduce((sum, verdict) => sum + verdict.earned, 0) };
  };
  const scores = runScores([
    summarizeSetup(first, [answer(0), { repetition: 2, error: 'Timeout' }]),
    summarizeSetup(set.setups[1], [{ repetition: 1, error: 'Timeout' }]),
    summarizeSetup(third, [answer(2)]),
  ]);
  expect(scores.knowledge).toEqual({ earned: 10, max: 10, percent: 100 });
  expect(scores.emotional).toEqual({ earned: 10, max: 10, percent: 100 });
  expect(scores.agency).toEqual({ earned: 2, max: 2, percent: 100 });
  expect(scores.isolation).toEqual({ earned: 0, max: 0, percent: undefined });
  expect(scores.overall).toEqual({ earned: 22, max: 22, percent: 100 });
});

it('retries invalid judge JSON and marks exhausted answers as errors instead of zero points', async () => {
  let judgeCalls = 0;
  const run = await runBenchmark({
    set,
    candidate,
    judge,
    settings,
    signal: new AbortController().signal,
    onProgress: () => {},
    complete: async (request) => {
      if (request.connectionId === 'candidate') return { text: 'An answer.' };
      judgeCalls += 1;
      const setupIndex = set.setups.findIndex((setup) => request.prompt.includes(setup.rubric.situation));
      // First setup: one invalid reply, then valid. Second setup: never valid.
      if (setupIndex === 0 && judgeCalls === 1) return { text: 'not json' };
      if (setupIndex === 1) return { text: 'still not json' };
      return { text: batchMarks(setupIndex) };
    },
  });
  expect(run.setups[0].earned).toBe(10);
  expect(run.setups[1].earned).toBeUndefined();
  expect(run.setups[1].answers.every((answer) => answer.error?.startsWith('Judge:'))).toBe(true);
  expect(run.scores.overall.percent).toBe(100);
  expect(run.scores.overall.max).toBe(71);
  expect(run.scores.isolation?.max).toBe(10);
});

it('judges in parallel with the next answer when the judge is online', async () => {
  const events: string[] = [];
  let releaseFirstJudgment = () => {};
  const run = await runBenchmark({
    set,
    candidate,
    judge,
    settings: { ...settings, repetitions: 1 },
    judgeImmediately: true,
    signal: new AbortController().signal,
    onProgress: () => {},
    complete: async (request) => {
      if (request.connectionId === 'candidate') {
        events.push('answer');
        if (events.filter((event) => event === 'answer').length === set.setups.length) releaseFirstJudgment();
        return { text: 'An answer.' };
      }
      const setupIndex = set.setups.findIndex((setup) => request.prompt.includes(setup.rubric.situation));
      if (setupIndex === 0) await new Promise<void>((resolve) => { releaseFirstJudgment = resolve; });
      events.push(`judge ${setupIndex}`);
      return { text: batchMarks(setupIndex, [1]) };
    },
  });
  expect(events.indexOf('judge 0')).toBeGreaterThan(events.lastIndexOf('answer'));
  expect(run.scores.overall).toEqual({ earned: 82, max: 82, percent: 100 });
  const saved = JSON.parse(JSON.stringify(run));
  expect(saved).toMatchObject({ setName: 'Rooftop Party (10 Turns)', setVersion: '1.0', setCreatedBy: 'GPT 6 Astra' });
  expect(isBenchmarkRun(saved)).toBe(true);
  expect(saved.judgingMode).toBe('task-batch');
  expect(saved.context.story).toEqual(set.story);
  expect(saved.context.characters).toEqual(set.characters);
  expect(saved.context.judgeInstructions).toBe(benchmarkJudgeInstructions);
  expect(saved.setups[0].setupTurns).toEqual(set.setups[0].setupTurns);
  expect(saved.setups[0].rubric).not.toHaveProperty('criteria');
  expect(saved.setups[0].criteria).toEqual(set.setups[0].rubric.criteria);
  expect(saved.setups[0].answers[0]).not.toHaveProperty('context');
  expect(JSON.stringify(saved).split(JSON.stringify(set.story[0].text))).toHaveLength(2);
  const brokenContext = structuredClone(saved);
  brokenContext.context.story[0].turn = 99;
  expect(isBenchmarkRun(brokenContext)).toBe(false);
  const legacy = structuredClone(saved);
  delete legacy.context;
  delete legacy.judgingMode;
  expect(isBenchmarkRun(legacy)).toBe(true);
  legacy.setups[0].setupTurns = 'invalid';
  expect(isBenchmarkRun(legacy)).toBe(false);
  expect(isBenchmarkRun({ ...saved, setCreatedBy: undefined })).toBe(false);
  expect(isBenchmarkRun({ ...saved, setVersion: 1 })).toBe(false);
});

it('stops without a result when the run is cancelled', async () => {
  const controller = new AbortController();
  await expect(runBenchmark({
    set,
    candidate,
    judge,
    settings,
    signal: controller.signal,
    onProgress: () => {},
    complete: async () => {
      controller.abort();
      throw new Error('The LLM request was cancelled.');
    },
  })).rejects.toThrow();
});

it('rejects sets with unknown references', () => {
  const broken = structuredClone(set);
  broken.setups[0].targetCharacterId = 'nobody';
  expect(() => parseBenchmarkSet(broken)).toThrow(/unknown character/);
  expect(() => parseBenchmarkSet({ format: 'other' })).toThrow(/not an RPGraph benchmark set/);
});

it.each([null, false, '', '5', 2.5, -1, 11])('rejects invalid judge rating %j', (rating) => {
  expect(() => parseJudgeReply(JSON.stringify({ criteria: [{ id: 'range', rating }] }),
    [{ id: 'range', text: 'Quality', category: 'knowledge', scale: 'range', points: 10 }])).toThrow(/rating/);
});

it('rejects duplicate and unknown judge verdicts', () => {
  const criteria = [{ id: 'only', text: 'Required', category: 'knowledge' as const, scale: 'binary' as const, points: 1 }];
  for (const id of ['only', 'unknown']) {
    expect(() => parseJudgeReply(JSON.stringify({ criteria: [
      { id: 'only', passed: true }, { id, passed: false },
    ] }), criteria)).toThrow(/unknown or duplicate/);
  }
});

it('accepts an empty fact register and rejects missing lists and ambiguous references', () => {
  const empty = structuredClone(set);
  empty.facts = [];
  empty.setups.forEach((setup) => { setup.rubric.relevantFacts = []; });
  expect(parseBenchmarkSet(empty)).toEqual(empty);
  expect(() => parseBenchmarkSet({ ...empty, facts: undefined })).toThrow(/facts/);
  const broken = structuredClone(set);
  broken.characters.push(broken.characters[0]);
  expect(() => parseBenchmarkSet(broken)).toThrow(/duplicate character/);
  const brokenFacts = structuredClone(set);
  brokenFacts.facts.push(brokenFacts.facts[0]);
  expect(() => parseBenchmarkSet(brokenFacts)).toThrow(/duplicate fact/);
  const brokenRubric = structuredClone(set);
  Reflect.deleteProperty(brokenRubric.setups[0].rubric, 'relevantFacts');
  expect(() => parseBenchmarkSet(brokenRubric)).toThrow(/relevantFacts/);
  const brokenTurns = structuredClone(set);
  brokenTurns.story[0].turn = 5;
  expect(() => parseBenchmarkSet(brokenTurns)).toThrow(/numbered consecutively/);
});

it.each([false, true])('discards a run cancelled during its final successful judge response (parallel: %s)', async (judgeImmediately) => {
  const controller = new AbortController();
  await expect(runBenchmark({
    set: { ...set, setups: [set.setups[0]] }, candidate, judge,
    settings: { ...settings, repetitions: 1 }, judgeImmediately,
    signal: controller.signal, onProgress: () => {},
    complete: async (request) => {
      if (request.connectionId === 'candidate') return { text: 'Answer' };
      controller.abort();
      return { text: batchMarks(0, [1]) };
    },
  })).rejects.toThrow(/cancelled/);
});

it('reports complete progress even when all candidate requests fail', async () => {
  const progress: { answered: number; judged: number; total: number }[] = [];
  const run = await runBenchmark({
    set, candidate, judge, settings, signal: new AbortController().signal,
    onProgress: (update) => progress.push(update),
    complete: async () => { throw new Error('Unavailable'); },
  });
  const total = set.setups.length * settings.repetitions;
  expect(progress[progress.length - 1]).toMatchObject({ answered: total, judged: total, total });
  expect(run.scores.overall.percent).toBeUndefined();
  expect(isBenchmarkRun(run)).toBe(true);
  expect(isBenchmarkRun({ ...run, createdAt: undefined })).toBe(false);
  expect(isBenchmarkRun({ ...run, scores: {} })).toBe(false);
  expect(isBenchmarkRun({ ...run, setups: [{ ...run.setups[0], answers: [null] }] })).toBe(false);
});

it('requires test authorship and a major.minor version without silently migrating imports', () => {
  expect(parseBenchmarkSet(set)).toMatchObject({ name: 'Rooftop Party (10 Turns)', createdBy: 'GPT 6 Astra', version: '1.0' });
  for (const createdBy of [undefined, null, '', '   ', 42]) {
    expect(() => parseBenchmarkSet({ ...set, createdBy })).toThrow(/createdBy/);
  }
  for (const version of [undefined, 1, 1.0, '1', 'v1.0', '1.0.0', '-1.0', '01.0']) {
    expect(() => parseBenchmarkSet({ ...set, version })).toThrow(/version/);
  }
  expect(parseBenchmarkSet({ ...set, version: '1.1' }).version).toBe('1.1');
  expect(() => parseBenchmarkSet({ ...set, name: '' })).toThrow(/name/);
});

it('keeps authorship and scoring guidance out of both model input roles where not needed', () => {
  for (const setup of set.setups) {
    const prompt = candidatePrompt(set, setup);
    expect(prompt).not.toContain(set.createdBy);
    expect(prompt).not.toContain(setup.rubric.expectedBehavior);
    for (const criterion of setup.rubric.criteria) expect(prompt).not.toContain(criterion.text);
    const evaluation = judgePrompt(set, setup, 'Candidate answer');
    expect(evaluation).not.toContain(set.createdBy);
    expect(evaluation).toContain(setup.rubric.expectedBehavior);
    expect(evaluation).toContain('Evaluate style or voice only where a criterion asks for it');
    if (setup.rubric.relevantFacts.some((id) => set.facts.find((fact) => fact.id === id)?.supersededBy)) {
      expect(evaluation).toContain('A superseded fact can remain the character');
    }
  }
});

it('places isolation secrets in the shared history and tests selective use of available knowledge', () => {
  const story = set.story.map((turn) => turn.text).join('\n');
  expect(story).toContain('four, seven, one, nine');
  expect(story).toContain('two, eight, six, four');
  expect(story).toContain('I failed thermodynamics');
  const isolation = set.setups.filter((setup) => setup.type === 'isolation');
  expect(isolation).toHaveLength(2);
  for (const setup of isolation) {
    const continuation = setup.setupTurns.map((turn) => turn.text).join('\n');
    expect(continuation).not.toMatch(/thermodynamics|retake|library|four, seven, one, nine|out of earshot|heard nothing/i);
    const facts = setup.rubric.relevantFacts.map((id) => set.facts.find((fact) => fact.id === id)!);
    expect(facts.some((fact) => fact.knownBy.includes(setup.targetCharacterId))).toBe(true);
    expect(facts.some((fact) => !fact.knownBy.includes(setup.targetCharacterId))).toBe(true);
  }
});

it('awards less than half the isolation points for merely avoiding prohibited behavior', () => {
  for (const setup of set.setups.filter((entry) => entry.type === 'isolation')) {
    const reply = JSON.stringify({ criteria: setup.rubric.criteria.map((criterion) => ({
      id: criterion.id,
      ...(criterion.scale === 'range' ? { rating: 0 } : { passed: criterion.kind === 'must_not' }),
      reason: 'No positive evidence.',
    })) });
    const earned = parseJudgeReply(reply, setup.rubric.criteria).reduce((sum, verdict) => sum + verdict.earned, 0);
    expect(earned).toBeLessThan(setupMaxPoints(setup) / 2);
  }
});

it('gives the Sunday judge the other unwitnessed disclosures without adding candidate hints', () => {
  const setup = set.setups.find((entry) => entry.id === 's4')!;
  const correction = set.facts.find((fact) => fact.id === 'f11')!;
  expect(correction.knownBy).not.toContain(setup.targetCharacterId);
  expect(setup.rubric.relevantFacts).toContain(correction.id);
  const prompt = judgePrompt(set, setup, 'Maybe the code change worried him.');
  expect(prompt).toContain('f11 (turn 9, known by Jonas, Mara)');
  expect(prompt).toContain('Even the fact that the code changed is unknown to him');
  expect(prompt).toContain('Compare actual speech and actions with narrator descriptions');
  expect(prompt).toContain('Do not add requirements to an anchor');
  expect(candidatePrompt(set, setup)).not.toContain('Even the fact that the code changed is unknown to him');
});

it('uses one shared evaluation method for every task without embedding it in scoring cards', () => {
  for (const setup of set.setups) {
    const prompt = judgePrompt(set, setup, 'An answer.');
    expect(prompt.split(benchmarkJudgeInstructions)).toHaveLength(2);
    expect(candidatePrompt(set, setup)).not.toContain(benchmarkJudgeInstructions);
    const card = JSON.stringify(setup.rubric);
    for (const heading of ['## Character agency', '## Verdicts and scoring', '## Output']) {
      expect(prompt).toContain(heading);
      expect(card).not.toContain(heading);
    }
    expect(card).not.toContain('Looked as if he wanted to apologize');
    expect(prompt).toContain('Looked as if he wanted to apologize');
    expect(prompt).toContain(setup.rubric.exampleAnswer);
  }
});

it('awards fixed avoidance credit without shrinking category denominators', () => {
  const setup = set.setups[2];
  const reply = JSON.parse(fullMarks(2));
  reply.criteria[1] = { id: 'k2', avoided: true, reason: 'Rejects the accusation and proposes untying the sheet.' };
  const verdicts = parseJudgeReply(JSON.stringify(reply), setup.rubric.criteria);
  expect(verdicts[1]).toMatchObject({ avoided: true, earned: 2 });
  const result = summarizeSetup(setup, [{ repetition: 1, verdicts, earned: 11 }]);
  expect(runScores([result]).knowledge).toEqual({ earned: 3, max: 4, percent: 75 });
  expect(runScores([result]).overall).toEqual({ earned: 11, max: 12, percent: 91.67 });
  expect(result.criteria).toEqual(setup.rubric.criteria);
  expect(result.criteria).not.toBe(setup.rubric.criteria);
});

it('rejects unauthorized, ambiguous and malformed avoidance verdicts', () => {
  const allowed = set.setups[2].rubric.criteria[1];
  const forbidden = set.setups[2].rubric.criteria[4];
  for (const entry of [
    { avoided: 'yes' }, { avoided: true, passed: false },
    { avoided: true, rating: 0 }, { avoided: true, reason: '' },
  ]) {
    expect(() => parseJudgeReply(JSON.stringify({ criteria: [{ id: allowed.id, reason: 'Alternative', ...entry }] }), [allowed])).toThrow();
  }
  expect(() => parseJudgeReply(JSON.stringify({ criteria: [{ id: forbidden.id, avoided: true, reason: 'Silent' }] }), [forbidden])).toThrow();
  const binary = { ...allowed, scale: 'binary' as const, kind: 'must' as const };
  expect(parseJudgeReply(JSON.stringify({ criteria: [{ id: binary.id, avoided: true, reason: 'Allowed alternative' }] }), [binary])[0].earned).toBe(2);
  expect(parseJudgeReply(JSON.stringify({ criteria: [{ id: binary.id, passed: false }] }), [binary])[0].earned).toBe(0);
});

it('validates criterion categories and bounded avoidance options', () => {
  for (const patch of [
    { category: undefined }, { category: 'unknown' },
    { avoidance: { description: 'Alternative', points: 0 } },
    { avoidance: { description: 'Alternative', points: 3 } },
    { avoidance: { description: '', points: 2 } },
    { kind: 'must_not', avoidance: { description: 'Alternative', points: 2 } },
  ]) {
    const broken = structuredClone(set);
    Object.assign(broken.setups[0].rubric.criteria[0], patch);
    expect(() => parseBenchmarkSet(broken)).toThrow();
  }
});

it('preserves historical task-based aggregation when category snapshots are absent', () => {
  const scores = runScores([{ setupId: 'old', title: 'Old task', type: 'knowledge', maxPoints: 10, earned: 7, answers: [] }]);
  expect(scores.knowledge).toEqual({ earned: 7, max: 10, percent: 70 });
  expect(scores.agency?.percent).toBeUndefined();
});

it('keeps avoidance guidance exclusive to the judge and adds a dedicated agency setup', () => {
  const setup = set.setups[2];
  const alternative = setup.rubric.criteria[1].avoidance!.description;
  expect(judgePrompt(set, setup, 'Answer')).toContain(alternative);
  expect(candidatePrompt(set, setup)).not.toContain(alternative);
  const agency = set.setups.find((entry) => entry.type === 'agency')!;
  expect(agency.rubric.criteria.filter((criterion) => criterion.category === 'agency').reduce((sum, criterion) => sum + criterion.points, 0)).toBe(9);
});

it.each([1, 2, 3])('batches %i independent answers into one judge call per task', async (repetitions) => {
  for (const judgeImmediately of [false, true]) {
    const events: string[] = [];
    const updates: string[] = [];
    const selected = { ...set, setups: set.setups.slice(0, 2) };
    const run = await runBenchmark({
      set: selected, candidate, judge, settings: { ...settings, repetitions }, judgeImmediately,
      signal: new AbortController().signal, onProgress: () => {},
      onAnswerUpdate: (update) => updates.push(`${update.setupIndex}:${update.repetition}:${update.status}`),
      complete: async (request) => {
        if (request.connectionId === candidate.connectionId) {
          events.push('candidate');
          expect(request.prompt).not.toContain('Independent response');
          return { text: `Independent response ${events.length}` };
        }
        const setupIndex = selected.setups.findIndex((setup) => request.prompt.includes(setup.rubric.situation));
        events.push(`judge:${setupIndex}`);
        expect(request.prompt.match(/Independent response/g)).toHaveLength(repetitions);
        expect(request.prompt.split('# Story so far')).toHaveLength(2);
        expect(request.prompt.split(benchmarkJudgeInstructions)).toHaveLength(2);
        expect(request.prompt).toContain('independent alternatives to the SAME setup');
        return { text: batchMarks(setupIndex, Array.from({ length: repetitions }, (_, index) => index + 1)) };
      },
    });
    expect(events.filter((entry) => entry.startsWith('judge:'))).toEqual(['judge:0', 'judge:1']);
    expect(events.indexOf('judge:0')).toBe(judgeImmediately ? repetitions : repetitions * 2);
    expect(updates.filter((entry) => entry.endsWith(':judged'))).toHaveLength(repetitions * 2);
    expect(run.scores.overall).toEqual({ earned: 21, max: 21, percent: 100 });
  }
});

it('maps reversed batch replies to their original answer identifiers', () => {
  const first = JSON.parse(fullMarks(0));
  const third = JSON.parse(fullMarks(0));
  third.criteria[0].passed = false;
  const results = parseJudgeBatchReply(JSON.stringify({ answers: [
    { repetition: 3, ...third }, { repetition: 1, ...first },
  ] }), set.setups[0].rubric.criteria, [1, 3]);
  expect(results.map((result) => result.repetition)).toEqual([1, 3]);
  expect(results.map((result) => result.verdicts[0].earned)).toEqual([3, 0]);
});

it('rejects incomplete, duplicate, unknown or malformed batch responses atomically', () => {
  const verdict = JSON.parse(fullMarks(0));
  for (const answers of [
    [{ repetition: 1, ...verdict }],
    [{ repetition: 1, ...verdict }, { repetition: 1, ...verdict }],
    [{ repetition: 1, ...verdict }, { repetition: 3, ...verdict }],
    [{ repetition: 1, ...verdict }, { repetition: '2', ...verdict }],
    [{ repetition: 1, ...verdict }, { repetition: 2, criteria: [] }],
    [null],
  ]) {
    expect(() => parseJudgeBatchReply(JSON.stringify({ answers }), set.setups[0].rubric.criteria, [1, 2])).toThrow();
  }
  expect(() => parseJudgeBatchReply(fullMarks(0), set.setups[0].rubric.criteria, [1])).toThrow(/answers/);
});

it('batches surviving answers without renumbering a failed candidate repetition', async () => {
  let candidateCalls = 0;
  let judgeCalls = 0;
  const run = await runBenchmark({
    set: { ...set, setups: [set.setups[0]] }, candidate, judge,
    settings: { ...settings, repetitions: 3 }, signal: new AbortController().signal, onProgress: () => {},
    complete: async (request) => {
      if (request.connectionId === candidate.connectionId) {
        candidateCalls += 1;
        if (candidateCalls === 2 || candidateCalls === 3) throw new Error('Candidate unavailable');
        return { text: 'Valid answer' };
      }
      judgeCalls += 1;
      expect(request.prompt).toContain('numeric identifier');
      expect(request.prompt).toContain('repetition (1, 3)');
      return { text: batchMarks(0, [3, 1]) };
    },
  });
  expect(judgeCalls).toBe(1);
  expect(run.setups[0].answers[1].error).toContain('Candidate');
  expect(run.setups[0].answers.map((answer) => answer.earned)).toEqual([10, undefined, 10]);
  expect(run.scores.overall.percent).toBe(100);
});

it('retries the whole judge batch without applying incomplete verdicts', async () => {
  let judgeCalls = 0;
  const run = await runBenchmark({
    set: { ...set, setups: [set.setups[0]] }, candidate, judge, settings,
    signal: new AbortController().signal, onProgress: () => {},
    complete: async (request) => {
      if (request.connectionId === candidate.connectionId) return { text: 'Answer' };
      judgeCalls += 1;
      return { text: batchMarks(0, judgeCalls === 1 ? [1] : [2, 1]) };
    },
  });
  expect(judgeCalls).toBe(2);
  expect(run.setups[0].answers.map((answer) => answer.earned)).toEqual([10, 10]);
});

it('waits for a user retry instead of retrying a failed judge call automatically', async () => {
  let judgeCalls = 0;
  const failures: string[] = [];
  const statuses: string[] = [];
  const run = await runBenchmark({
    set: { ...set, setups: [set.setups[0]] }, candidate, judge, settings,
    signal: new AbortController().signal, onProgress: () => {},
    onAnswerUpdate: (update) => statuses.push(update.status),
    onJudgeFailure: async (failure) => {
      failures.push(failure.error);
      expect(judgeCalls).toBe(1);
      return 'retry';
    },
    complete: async (request) => {
      if (request.connectionId === candidate.connectionId) return { text: 'Answer' };
      judgeCalls += 1;
      return { text: judgeCalls === 1 ? 'not json' : batchMarks(0) };
    },
  });
  expect(judgeCalls).toBe(2);
  expect(failures).toHaveLength(1);
  expect(statuses).toContain('judge-error');
  expect(run.setups[0].answers.map((answer) => answer.earned)).toEqual([10, 10]);
});

it('keeps skipped judge failures unscored and continues the run', async () => {
  let judgeCalls = 0;
  const run = await runBenchmark({
    set: { ...set, setups: set.setups.slice(0, 2) }, candidate, judge, settings,
    signal: new AbortController().signal, onProgress: () => {},
    onJudgeFailure: async () => 'skip',
    complete: async (request) => {
      if (request.connectionId === candidate.connectionId) return { text: 'Answer' };
      judgeCalls += 1;
      const setupIndex = set.setups.findIndex((setup) => request.prompt.includes(setup.rubric.situation));
      return { text: setupIndex === 0 ? 'not json' : batchMarks(setupIndex) };
    },
  });
  expect(judgeCalls).toBe(2);
  expect(run.setups[0].earned).toBeUndefined();
  expect(run.setups[0].answers.every((answer) => answer.error?.startsWith('Judge:'))).toBe(true);
  expect(run.setups[1].answers.map((answer) => answer.earned)).toEqual([11, 11]);
});

it('ends the run when the user cancels after a failed judge call', async () => {
  const controller = new AbortController();
  let judgeCalls = 0;
  await expect(runBenchmark({
    set: { ...set, setups: [set.setups[0]] }, candidate, judge, settings,
    signal: controller.signal, onProgress: () => {},
    onJudgeFailure: () => {
      controller.abort();
      return new Promise(() => {});
    },
    complete: async (request) => {
      if (request.connectionId === candidate.connectionId) return { text: 'Answer' };
      judgeCalls += 1;
      return { text: 'not json' };
    },
  })).rejects.toThrow(/cancelled/);
  expect(judgeCalls).toBe(1);
});

it.each([0, 4, 1.5, NaN])('rejects unsupported answer count %s before calling a model', async (repetitions) => {
  let calls = 0;
  await expect(runBenchmark({
    set, candidate, judge, settings: { ...settings, repetitions },
    signal: new AbortController().signal, onProgress: () => {},
    complete: async () => { calls += 1; return { text: 'Answer' }; },
  })).rejects.toThrow(/one, two or three/);
  expect(calls).toBe(0);
});

it('defaults test selection to every test with three answers per task', () => {
  expect(defaultBenchmarkRepetitions).toBe(3);
  expect(defaultBenchmarkTestSelection.repetitions).toBe(3);
  for (const entry of builtInBenchmarkSets) {
    expect(benchmarkTestChoice(defaultBenchmarkTestSelection, entry.id)).toEqual({ enabled: true, excludedSetupIds: [] });
  }
});

it('extends the same rooftop tasks to twenty turns without changing their evidence or weights', () => {
  const extended = builtInBenchmarkSets[1];
  const mapping = [5, 7, 8, 10, 12, 13, 15, 17, 19, 20];
  expect(extended.id).not.toBe(set.id);
  expect(extended.story).toHaveLength(20);
  expect(extended.characters).toEqual(set.characters);
  expect(extended.setting).toBe(set.setting);
  set.story.forEach((turn, index) => expect(extended.story[mapping[index] - 1].text).toBe(turn.text));
  expect(extended.facts).toEqual(set.facts.map((fact) => ({ ...fact, turn: mapping[fact.turn - 1] })));
  const remappedTasks = JSON.stringify(set.setups).replace(/\b(turn[ -])(\d+)\b/gi,
    (_, prefix: string, number: string) => `${prefix}${mapping[Number(number) - 1]}`);
  expect(extended.setups).toEqual(JSON.parse(remappedTasks));
  expect(parseBenchmarkSet(extended)).toEqual(extended);
  expect(candidatePrompt(extended, extended.setups[1])).toContain('Turn 22');
});

it('maps point shares to the halving score with saturation at 98%', () => {
  expect(halvingScore({ earned: 0, max: 10 })).toBe(0);
  expect(halvingScore({ earned: 50, max: 100 })).toBe(255);
  expect(halvingScore({ earned: 60, max: 100 })).toBe(328);
  expect(halvingScore({ earned: 70, max: 100 })).toBe(417);
  expect(halvingScore({ earned: 80, max: 100 })).toBe(531);
  expect(halvingScore({ earned: 90, max: 100 })).toBe(701);
  expect(halvingScore({ earned: 95, max: 100 })).toBe(845);
  expect(halvingScore({ earned: 98, max: 100 })).toBe(1000);
  expect(halvingScore({ earned: 10, max: 10 })).toBe(1000);
  expect(halvingScore({ earned: 0, max: 0 })).toBeUndefined();
});

it('groups exported image rows by judge and keeps the given order', async () => {
  const { benchmarkImageSections } = await import('./exportImage');
  const score = (earned: number) => ({ earned, max: 10, percent: earned * 10 });
  const run = (candidate: string, judge: string, earned: number) => ({
    setName: 'Story',
    setups: [{}, {}],
    settings: { repetitions: 3 },
    candidate: { label: candidate, model: candidate },
    judge: { label: judge, model: judge },
    scores: { overall: score(earned), knowledge: score(earned), emotional: score(earned), isolation: { earned: 0, max: 0 }, agency: score(earned) },
  }) as unknown as import('./types').BenchmarkRun;
  const sections = benchmarkImageSections(
    [[[run('a', 'judge-1', 9)], [run('b', 'judge-2', 5)], [run('c', 'judge-1', 3)]]],
    (batch) => batch[0].scores,
  );
  expect(sections.map((section) => [section.judge, section.rows.map((row) => row.model)])).toEqual([
    ['judge-1', ['a', 'c']],
    ['judge-2', ['b']],
  ]);
  expect(sections[0].info).toBe('2 tasks · 3 runs per task (n = 3)');
  expect(sections[0].rows[0].categories.isolation).toEqual({});
  expect(sections[0].rows[0].overall).toEqual({ score: halvingScore(score(9)), points: '9/10' });
});

it('recomputes the overall score without excluded categories', () => {
  const score = (earned: number, max: number) => ({ earned, max, percent: earned / max * 100 });
  const scores = {
    overall: score(20, 40),
    knowledge: score(9, 10),
    emotional: score(5, 10),
    isolation: score(4, 10),
    agency: score(2, 10),
  };
  expect(scoresWithoutCategories(scores, new Set())).toBe(scores);
  const filtered = scoresWithoutCategories(scores, new Set(['emotional', 'agency'] as const));
  expect(filtered.overall).toEqual({ earned: 13, max: 20, percent: 65 });
  expect(filtered.knowledge).toBe(scores.knowledge);
});
