import { benchmarkCategories } from './categories';
import type { BenchmarkRun, BenchmarkSet } from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, field: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Benchmark set: "${field}" must be a non-empty text.`);
  return value;
}

function list(value: unknown, field: string, allowEmpty = false) {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) throw new Error(`Benchmark set: "${field}" must be a non-empty list.`);
  return value.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`Benchmark set: "${field}[${index}]" must be an object.`);
    return entry;
  });
}

const benchmarkVersionPattern = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

const benchmarkStorageIdPattern = /^[a-z0-9][a-z0-9_-]{0,79}$/;

/** Validates an imported or bundled set and returns it typed; throws a readable error otherwise. */
export function parseBenchmarkSet(value: unknown): BenchmarkSet {
  if (!isRecord(value) || value.format !== 'rpgraph-benchmark-set') {
    throw new Error('This file is not an RPGraph benchmark set.');
  }
  const id = text(value.id, 'id');
  if (!benchmarkStorageIdPattern.test(id)) {
    throw new Error('Benchmark set: "id" may only contain lowercase letters, digits, "-" and "_".');
  }
  text(value.name, 'name');
  if (typeof value.version !== 'string' || !benchmarkVersionPattern.test(value.version)) {
    throw new Error('Benchmark set: "version" must use major.minor format, for example "1.0".');
  }
  text(value.createdAt, 'createdAt');
  text(value.createdBy, 'createdBy');
  if (typeof value.description !== 'string') throw new Error('Benchmark set: description must be text.');
  text(value.language, 'language');
  text(value.setting, 'setting');

  const characterIds = new Set<string>();
  for (const character of list(value.characters, 'characters')) {
    const characterId = text(character.id, 'characters.id');
    if (characterIds.has(characterId)) throw new Error(`Benchmark set: duplicate character id "${characterId}".`);
    characterIds.add(characterId);
    if (!Number.isInteger(character.age) || (character.age as number) < 0 ||
        !['woman', 'man', 'nonbinary'].includes(character.gender as string)) {
      throw new Error('Benchmark set: characters need a valid age and gender.');
    }
    if (character.hiddenAgency !== undefined && typeof character.hiddenAgency !== 'string') {
      throw new Error('Benchmark set: hiddenAgency must be text.');
    }
    for (const field of ['name', 'shortName', 'role', 'description', 'personality', 'speechStyle', 'relationships']) {
      text(character[field], `characters.${field}`);
    }
  }
  for (const [index, turn] of list(value.story, 'story').entries()) {
    text(turn.text, 'story.text');
    if (turn.turn !== index + 1) throw new Error('Benchmark set: story turns must be numbered consecutively from 1.');
  }

  const factIds = new Set<string>();
  const facts = list(value.facts, 'facts', true);
  for (const fact of facts) {
    const factId = text(fact.id, 'facts.id');
    if (factIds.has(factId)) throw new Error(`Benchmark set: duplicate fact id "${factId}".`);
    factIds.add(factId);
    if (!Number.isInteger(fact.turn) || (fact.turn as number) < 1) throw new Error('Benchmark set: fact turns must be positive whole numbers.');
    if (fact.distractor !== undefined && typeof fact.distractor !== 'boolean') throw new Error('Benchmark set: distractor must be boolean.');
    text(fact.fact, 'facts.fact');
    if (!Array.isArray(fact.knownBy) || fact.knownBy.some((entry) => !characterIds.has(entry as string))) {
      throw new Error(`Benchmark set: fact "${String(fact.id)}" lists an unknown character in "knownBy".`);
    }
  }

  for (const fact of facts) {
    if (fact.supersededBy !== undefined) {
      const replacement = facts.find((entry) => entry.id === fact.supersededBy);
      if (!replacement || (replacement.turn as number) <= (fact.turn as number)) {
        throw new Error('Benchmark set: supersededBy must reference a later fact.');
      }
    }
  }

  const setupIds = new Set<string>();
  for (const setup of list(value.setups, 'setups')) {
    const setupId = text(setup.id, 'setups.id');
    if (setupIds.has(setupId)) throw new Error(`Benchmark set: setup id "${setupId}" is used twice.`);
    setupIds.add(setupId);
    if (setup.negativeCase !== undefined && typeof setup.negativeCase !== 'boolean') throw new Error('Benchmark set: negativeCase must be boolean.');
    text(setup.title, `setups.${setupId}.title`);
    if (!benchmarkCategories.includes(setup.type as typeof benchmarkCategories[number])) {
      throw new Error(`Benchmark set: setup "${setupId}" needs a valid category type.`);
    }
    if (!characterIds.has(setup.targetCharacterId as string)) {
      throw new Error(`Benchmark set: setup "${setupId}" targets an unknown character.`);
    }
    for (const turn of list(setup.setupTurns, `setups.${setupId}.setupTurns`)) text(turn.text, 'setupTurns.text');
    if (!isRecord(setup.rubric)) throw new Error(`Benchmark set: setup "${setupId}" has no scoring card.`);
    text(setup.rubric.situation, `setups.${setupId}.rubric.situation`);
    text(setup.rubric.expectedBehavior, `setups.${setupId}.rubric.expectedBehavior`);
    if (!Array.isArray(setup.rubric.relevantFacts)) throw new Error('Benchmark set: relevantFacts must be a list.');
    if (setup.rubric.exampleAnswer !== undefined && typeof setup.rubric.exampleAnswer !== 'string') throw new Error('Benchmark set: exampleAnswer must be text.');
    const relevantFacts = setup.rubric.relevantFacts;
    if (relevantFacts.some((factId) => !factIds.has(factId as string))) {
      throw new Error(`Benchmark set: setup "${setupId}" references an unknown fact.`);
    }
    const criterionIds = new Set<string>();
    for (const criterion of list(setup.rubric.criteria, `setups.${setupId}.rubric.criteria`)) {
      const criterionId = text(criterion.id, 'criteria.id');
      if (criterionIds.has(criterionId)) {
        throw new Error(`Benchmark set: setup "${setupId}" uses criterion id "${criterionId}" twice.`);
      }
      criterionIds.add(criterionId);
      validateCriterion(criterion);
      if (criterion.scale !== 'binary' && criterion.scale !== 'range') {
        throw new Error(`Benchmark set: criterion "${criterionId}" needs the scale "binary" or "range".`);
      }
      if (criterion.kind !== undefined && criterion.kind !== 'must' && criterion.kind !== 'must_not') {
        throw new Error(`Benchmark set: criterion "${criterionId}" has an invalid kind.`);
      }
      if (typeof criterion.points !== 'number' || !Number.isFinite(criterion.points) || !(criterion.points > 0)) {
        throw new Error(`Benchmark set: criterion "${criterionId}" needs positive points.`);
      }
    }
  }
  return value as unknown as BenchmarkSet;
}

function validateCriterion(criterion: Record<string, unknown>) {
  text(criterion.text, 'criteria.text');
  if (!benchmarkCategories.includes(criterion.category as typeof benchmarkCategories[number])) {
    throw new Error('Benchmark set: every criterion needs a valid category. Update older scoring cards before importing.');
  }
  if (criterion.avoidance !== undefined) {
    const option = criterion.avoidance;
    if (!isRecord(option) || !finiteNumber(option.points) || option.points <= 0 ||
        !finiteNumber(criterion.points) || option.points >= criterion.points || criterion.kind === 'must_not') {
      throw new Error('Benchmark set: avoidance needs positive partial points below the criterion maximum and cannot bypass a must_not rule.');
    }
    text(option.description, 'criteria.avoidance.description');
  }
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validScore(value: unknown) {
  return isRecord(value) && finiteNumber(value.earned) && finiteNumber(value.max) &&
    (value.percent === undefined || finiteNumber(value.percent));
}

export function isBenchmarkRun(value: unknown): value is BenchmarkRun {
  if (!isRecord(value) || value.format !== 'rpgraph-benchmark-run' ||
      typeof value.id !== 'string' || !benchmarkStorageIdPattern.test(value.id) ||
      typeof value.setId !== 'string' || typeof value.setName !== 'string' ||
      typeof value.setVersion !== 'string' || !benchmarkVersionPattern.test(value.setVersion) || typeof value.createdAt !== 'string' ||
      !Array.isArray(value.setups) || !isRecord(value.scores) || !isRecord(value.settings)) return false;
  if (value.judgingMode !== undefined && value.judgingMode !== 'task-batch') return false;
  if (!validRunContext(value)) return false;
  if (typeof value.setCreatedBy !== 'string' || !value.setCreatedBy.trim()) return false;
  for (const model of [value.candidate, value.judge]) {
    if (!isRecord(model) || typeof model.connectionId !== 'string' ||
        typeof model.label !== 'string' || typeof model.model !== 'string') return false;
  }
  if (!Number.isInteger(value.settings.repetitions) || (value.settings.repetitions as number) < 1 ||
      !finiteNumber(value.settings.contextLength) || !finiteNumber(value.settings.estimatedPromptTokens) ||
      !finiteNumber(value.settings.judgeTemperature)) return false;
  if (value.batchId !== undefined && typeof value.batchId !== 'string') return false;
  if (value.totalSetupCount !== undefined && (!Number.isInteger(value.totalSetupCount) ||
      (value.totalSetupCount as number) < value.setups.length)) return false;
  if (![value.scores.overall, value.scores.knowledge, value.scores.emotional].every(validScore) ||
      (value.scores.isolation !== undefined && !validScore(value.scores.isolation)) ||
      (value.scores.agency !== undefined && !validScore(value.scores.agency))) return false;
  return value.setups.every((setup) => isRecord(setup) && typeof setup.setupId === 'string' &&
    typeof setup.title === 'string' && benchmarkCategories.includes(setup.type as typeof benchmarkCategories[number]) &&
    validStoredCriteria(setup.criteria) && validSetupSnapshot(setup) &&
    (setup.categoryScores === undefined || (isRecord(setup.categoryScores) && benchmarkCategories.every((category) => validScore((setup.categoryScores as Record<string, unknown>)[category])))) &&
    finiteNumber(setup.maxPoints) && (setup.earned === undefined || finiteNumber(setup.earned)) &&
    Array.isArray(setup.answers) && setup.answers.every((answer) => isRecord(answer) &&
      Number.isInteger(answer.repetition) &&
      (answer.answer === undefined || typeof answer.answer === 'string') &&
      (answer.error === undefined || typeof answer.error === 'string') &&
      (answer.earned === undefined || finiteNumber(answer.earned)) &&
      (answer.verdicts === undefined || (Array.isArray(answer.verdicts) && answer.verdicts.every((verdict) =>
        isRecord(verdict) && typeof verdict.id === 'string' && typeof verdict.reason === 'string' &&
        finiteNumber(verdict.earned) && (verdict.rating === undefined || finiteNumber(verdict.rating)) &&
        (verdict.avoided === undefined || typeof verdict.avoided === 'boolean') &&
        (verdict.passed === undefined || typeof verdict.passed === 'boolean'))))));
}

function validStoredCriteria(value: unknown) {
  if (value === undefined) return true;
  if (!Array.isArray(value)) return false;
  try {
    for (const criterion of value) {
      if (!isRecord(criterion) || typeof criterion.id !== 'string' ||
          !['binary', 'range'].includes(criterion.scale as string) ||
          !finiteNumber(criterion.points) || criterion.points <= 0 ||
          (criterion.kind !== undefined && !['must', 'must_not'].includes(criterion.kind as string))) return false;
      validateCriterion(criterion);
    }
    return true;
  } catch { return false; }
}

/** New exports must contain a coherent, complete context; legacy exports may omit it. */
function validRunContext(run: Record<string, unknown>) {
  if (run.context === undefined) return true;
  if (!isRecord(run.context) || typeof run.context.judgeInstructions !== 'string' || !Array.isArray(run.setups)) return false;
  try {
    parseBenchmarkSet({
      ...run.context,
      format: 'rpgraph-benchmark-set', id: run.setId, name: run.setName,
      version: run.setVersion, createdBy: run.setCreatedBy, createdAt: run.createdAt, description: '',
      setups: run.setups.map((setup: Record<string, unknown>) => ({
        id: setup.setupId, title: setup.title, type: setup.type,
        targetCharacterId: setup.targetCharacterId, setupTurns: setup.setupTurns,
        rubric: { ...(isRecord(setup.rubric) ? setup.rubric : {}), criteria: setup.criteria },
      })),
    });
    return true;
  } catch { return false; }
}

function validSetupSnapshot(setup: Record<string, unknown>) {
  if (setup.targetCharacterId !== undefined && typeof setup.targetCharacterId !== 'string') return false;
  if (setup.setupTurns !== undefined && (!Array.isArray(setup.setupTurns) ||
      !setup.setupTurns.every((turn) => isRecord(turn) && typeof turn.text === 'string'))) return false;
  const rubric = setup.rubric;
  return rubric === undefined || (isRecord(rubric) && typeof rubric.situation === 'string' &&
    typeof rubric.expectedBehavior === 'string' && Array.isArray(rubric.relevantFacts) &&
    rubric.relevantFacts.every((id) => typeof id === 'string') &&
    (rubric.exampleAnswer === undefined || typeof rubric.exampleAnswer === 'string'));
}
