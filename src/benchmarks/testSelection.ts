export const defaultBenchmarkRepetitions = 3;
export type BenchmarkTestChoice = {
  enabled: boolean;
  /** Tasks are selected by default, so new tasks of a test are included automatically. */
  excludedSetupIds: string[];
};

export type BenchmarkTestSelection = {
  /** Answers per task, shared by every selected test. */
  repetitions: number;
  tests: Record<string, BenchmarkTestChoice>;
};

export const defaultBenchmarkTestSelection: BenchmarkTestSelection = {
  repetitions: defaultBenchmarkRepetitions,
  tests: {},
};

/** Tests are selected by default, so every available test runs unless it is deselected. */
export function benchmarkTestChoice(selection: BenchmarkTestSelection, setId: string): BenchmarkTestChoice {
  return selection.tests[setId] ?? { enabled: true, excludedSetupIds: [] };
}
