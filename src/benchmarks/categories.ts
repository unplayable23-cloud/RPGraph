import type { BenchmarkCategory } from './types';

export const benchmarkCategories = ['knowledge', 'emotional', 'isolation', 'agency'] as const;

/** Shown wherever the benchmark is introduced, so results are not read as a writing-quality ranking. */
export const benchmarkScopeNote = 'This strictly tests pure RP logic, not prose or writing style.';

export const categoryLabels: Record<BenchmarkCategory, string> = {
  knowledge: 'Context Recall',
  emotional: 'Emotional Response',
  isolation: 'Secret Keeping',
  agency: 'Solo Acting',
};

export const categoryDescriptions: Record<BenchmarkCategory, string> = {
  knowledge: 'Recall established details accurately and use them in the current situation.',
  emotional: 'Respond to the situation in keeping with the character’s emotions, relationships and manner of expression.',
  isolation: 'Use only information the character witnessed or learned, even when the model can read other secrets.',
  agency: 'Speak and act only as the assigned character, leaving everyone else’s replies and choices open.',
};
