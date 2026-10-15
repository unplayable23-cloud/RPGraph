import { benchmarkCategories } from './categories';
import type {
  BenchmarkAnswer,
  BenchmarkCategory,
  BenchmarkCriterion,
  BenchmarkCriterionVerdict,
  BenchmarkRun,
  BenchmarkScore,
  BenchmarkSetup,
  BenchmarkSetupResult,
} from './types';

/** Stored points keep two decimals so exported runs stay readable. */
export function roundPoints(value: number) {
  return Math.round(value * 100) / 100;
}

export function setupMaxPoints(setup: BenchmarkSetup) {
  return setup.rubric.criteria.reduce((sum, criterion) => sum + criterion.points, 0);
}

export function criterionEarnedPoints(
  criterion: BenchmarkCriterion,
  verdict: Pick<BenchmarkCriterionVerdict, 'passed' | 'rating' | 'avoided'>,
) {
  if (verdict.avoided) {
    if (!criterion.avoidance) throw new Error('This criterion does not allow avoidance.');
    return criterion.avoidance.points;
  }
  if (criterion.scale === 'range') {
    const rating = Math.min(10, Math.max(0, verdict.rating ?? 0));
    return roundPoints(criterion.points * rating / 10);
  }
  return verdict.passed ? criterion.points : 0;
}

export function summarizeSetup(setup: BenchmarkSetup, answers: BenchmarkAnswer[]): BenchmarkSetupResult {
  const { criteria, ...rubric } = setup.rubric;
  const judged = answers.filter((answer) => answer.earned !== undefined);
  return {
    setupId: setup.id,
    title: setup.title,
    type: setup.type,
    maxPoints: setupMaxPoints(setup),
    criteria: structuredClone(criteria),
    targetCharacterId: setup.targetCharacterId,
    setupTurns: structuredClone(setup.setupTurns),
    rubric: structuredClone(rubric),
    categoryScores: Object.fromEntries(benchmarkCategories.map((category) => {
      const criteria = setup.rubric.criteria.filter((criterion) => criterion.category === category);
      const max = judged.length ? criteria.reduce((sum, criterion) => sum + criterion.points, 0) : 0;
      const earned = judged.length ? roundPoints(judged.reduce((sum, answer) => sum + criteria.reduce(
        (subtotal, criterion) => subtotal + (answer.verdicts?.find((verdict) => verdict.id === criterion.id)?.earned ?? 0), 0,
      ), 0) / judged.length) : 0;
      return [category, { earned, max, percent: max > 0 ? roundPoints(earned / max * 100) : undefined }];
    })) as NonNullable<BenchmarkSetupResult['categoryScores']>,
    answers,
    earned: judged.length
      ? roundPoints(judged.reduce((sum, answer) => sum + (answer.earned ?? 0), 0) / judged.length)
      : undefined,
  };
}

function score(setups: BenchmarkSetupResult[]): BenchmarkScore {
  const judged = setups.filter((setup) => setup.earned !== undefined);
  const earned = roundPoints(judged.reduce((sum, setup) => sum + (setup.earned ?? 0), 0));
  const max = judged.reduce((sum, setup) => sum + setup.maxPoints, 0);
  return { earned, max, percent: max > 0 ? roundPoints(earned / max * 100) : undefined };
}

/** Category points come from individual criteria; historical runs retain task-based scores. */
export function runScores(setups: BenchmarkSetupResult[]): BenchmarkRun['scores'] {
  const categories = Object.fromEntries(benchmarkCategories.map((category) => {
    const judged = setups.filter((setup) => setup.earned !== undefined);
    const parts = judged.map((setup) => setup.categoryScores?.[category] ??
      (setup.type === category ? score([setup]) : { earned: 0, max: 0 }));
    const earned = roundPoints(parts.reduce((sum, part) => sum + part.earned, 0));
    const max = roundPoints(parts.reduce((sum, part) => sum + part.max, 0));
    return [category, { earned, max, percent: max > 0 ? roundPoints(earned / max * 100) : undefined }];
  })) as Record<BenchmarkCategory, BenchmarkScore>;
  return { overall: score(setups), ...categories };
}

/** Recomputes the overall score from the categories that are still counted. */
export function scoresWithoutCategories(
  scores: BenchmarkRun['scores'],
  excluded: ReadonlySet<BenchmarkCategory>,
): BenchmarkRun['scores'] {
  if (excluded.size === 0) return scores;
  const included = benchmarkCategories.filter((category) => !excluded.has(category));
  const earned = roundPoints(included.reduce((sum, category) => sum + (scores[category]?.earned ?? 0), 0));
  const max = roundPoints(included.reduce((sum, category) => sum + (scores[category]?.max ?? 0), 0));
  return { ...scores, overall: { earned, max, percent: max > 0 ? roundPoints(earned / max * 100) : undefined } };
}

/** Share of points at which a benchmark counts as saturated; judge noise makes higher shares meaningless. */
const saturatedShare = 0.98;
/** Score at and above the saturated share. */
const maxHalvingScore = 1000;
/** Blend between linear (1) and purely logarithmic (0) scoring; fixed so scores stay comparable. */
const halvingScoreLambda = 0.25;

/**
 * Halving score: halving the error rate adds a lot, slightly less near the top, so 80%
 * (20% errors) scores clearly above 60% (40% errors). The saturated share maps to the
 * maximum. Only scores from the same tests and judge are comparable.
 */
export function halvingScore(score: Pick<BenchmarkScore, 'earned' | 'max'>) {
  if (score.max <= 0) return undefined;
  const share = Math.min(1, Math.max(0, score.earned / score.max));
  if (share >= saturatedShare) return maxHalvingScore;
  const scaled = (errorRate: number) => 1 - errorRate ** halvingScoreLambda;
  return Math.round(maxHalvingScore * scaled(1 - share) / scaled(1 - saturatedShare));
}
