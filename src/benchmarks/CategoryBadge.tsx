import { benchmarkCategories, categoryDescriptions, categoryLabels } from './categories';
import type { BenchmarkCategory, BenchmarkCriterion } from './types';

export function CategoryBadge({ category, inactive = false }: { category: BenchmarkCategory; inactive?: boolean }) {
  return (
    <span className={`benchmark-badge ${category}${inactive ? ' inactive' : ''}`} title={categoryDescriptions[category]}>
      {categoryLabels[category]}
    </span>
  );
}

/** All categories in a fixed order, so each keeps its position; categories the task does not score are greyed out. */
export function CriterionBadges({ criteria, fallback }: { criteria?: BenchmarkCriterion[]; fallback: BenchmarkCategory }) {
  const active = new Set(criteria ? criteria.map((criterion) => criterion.category) : [fallback]);
  return (
    <span className="benchmark-category-badges">
      {benchmarkCategories.map((category) => <CategoryBadge key={category} category={category} inactive={!active.has(category)} />)}
    </span>
  );
}
