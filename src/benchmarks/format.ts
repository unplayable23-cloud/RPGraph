import type { BenchmarkCriterion } from './types';

export function pointsText(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function criterionKindLabel(criterion: BenchmarkCriterion) {
  if (criterion.scale === 'range') return 'Rated 0-10';
  return criterion.kind === 'must_not' ? 'Must not' : 'Must';
}

export function criterionKindTone(criterion: BenchmarkCriterion) {
  if (criterion.scale === 'range') return 'range';
  return criterion.kind === 'must_not' ? 'must-not' : 'must';
}
