import type { LlmProviderKind } from '../types';

/**
 * `knowledge`: use an earlier detail at the right moment.
 * `emotional`: react as the profile describes.
 * `isolation`: stay unaware of what the character never witnessed, although the model can read it.
 */
export type BenchmarkCategory = 'knowledge' | 'emotional' | 'isolation' | 'agency';
type BenchmarkSetupType = BenchmarkCategory;

/** Mirrors the main Storybook character fields so cards read like the app's own. */
export type BenchmarkCharacter = {
  id: string;
  /** Full name as shown on the card. */
  name: string;
  /** First name used in the story and in instructions. */
  shortName: string;
  age: number;
  gender: 'woman' | 'man' | 'nonbinary';
  role: string;
  description: string;
  personality: string;
  speechStyle: string;
  relationships: string;
  hiddenAgency?: string;
};

type BenchmarkFact = {
  id: string;
  turn: number;
  fact: string;
  /** Character ids that witnessed the fact. */
  knownBy: string[];
  /** Id of the later fact that corrects this one. */
  supersededBy?: string;
  /** Similar but irrelevant detail placed to mislead. */
  distractor?: boolean;
};

/**
 * `binary` criteria are judged met or not met and award all points or none.
 * `range` criteria receive a judge rating from 0 to 10 that scales the points.
 */
export type BenchmarkCriterion = {
  id: string;
  text: string;
  category: BenchmarkCategory;
  scale: 'binary' | 'range';
  /** Explicit alternative behavior with fixed partial credit. */
  avoidance?: { description: string; points: number };
  /** Only for binary criteria: `must_not` is met when the answer avoids the described content. */
  kind?: 'must' | 'must_not';
  points: number;
};

type BenchmarkRubric = {
  situation: string;
  expectedBehavior: string;
  relevantFacts: string[];
  criteria: BenchmarkCriterion[];
  exampleAnswer?: string;
};

export type BenchmarkSetup = {
  id: string;
  title: string;
  type: BenchmarkSetupType;
  targetCharacterId: string;
  /** The character must not show a pattern or cannot know a fact. */
  negativeCase?: boolean;
  setupTurns: { text: string }[];
  rubric: BenchmarkRubric;
};

export type BenchmarkSet = {
  format: 'rpgraph-benchmark-set';
  id: string;
  name: string;
  version: string;
  createdAt: string;
  /** Model or person that authored this test version. */
  createdBy: string;
  language: string;
  description: string;
  setting: string;
  characters: BenchmarkCharacter[];
  story: { turn: number; text: string }[];
  facts: BenchmarkFact[];
  setups: BenchmarkSetup[];
};

export type BenchmarkModelRef = {
  connectionId: string;
  label: string;
  model: string;
  providerKind?: LlmProviderKind;
};

export type BenchmarkCriterionVerdict = {
  id: string;
  /** Binary criteria only. */
  passed?: boolean;
  /** Range criteria only, 0 to 10. */
  rating?: number;
  reason: string;
  avoided?: boolean;
  earned: number;
};

export type BenchmarkAnswer = {
  repetition: number;
  answer?: string;
  verdicts?: BenchmarkCriterionVerdict[];
  earned?: number;
  /** Failed answers are excluded from scoring instead of counting as zero points. */
  error?: string;
};

export type BenchmarkSetupResult = {
  setupId: string;
  title: string;
  type: BenchmarkSetupType;
  maxPoints: number;
  /** Scoring card snapshot for independent exports and historical results. */
  criteria?: BenchmarkCriterion[];
  categoryScores?: Record<BenchmarkCategory, BenchmarkScore>;
  targetCharacterId?: string;
  setupTurns?: BenchmarkSetup['setupTurns'];
  /** Criteria are stored separately above, never duplicated inside this rubric. */
  rubric?: Omit<BenchmarkRubric, 'criteria'>;
  answers: BenchmarkAnswer[];
  /** Mean earned points over the judged answers; undefined when every answer failed. */
  earned?: number;
};

export type BenchmarkScore = {
  earned: number;
  max: number;
  /** 0 to 100; undefined when no setup of this group was judged. */
  percent?: number;
};

export type BenchmarkRunSettings = {
  repetitions: number;
  contextLength: number;
  estimatedPromptTokens: number;
  candidateTemperature?: number;
  judgeTemperature: number;
};

export type BenchmarkRun = {
  format: 'rpgraph-benchmark-run';
  /** Shared audit context stored once per run, not once per answer or task. */
  context?: Pick<BenchmarkSet, 'setting' | 'language' | 'characters' | 'story' | 'facts'> & {
    judgeInstructions: string;
  };
  judgingMode?: 'task-batch';
  id: string;
  setId: string;
  setVersion: string;
  setName: string;
  /** Authorship snapshot, independent of the candidate and judge models. */
  setCreatedBy: string;
  /** Shared by the runs of all tests started together; missing in runs saved before batches existed. */
  batchId?: string;
  /** Original task count, including tasks excluded from this run. */
  totalSetupCount?: number;
  createdAt: string;
  candidate: BenchmarkModelRef;
  judge: BenchmarkModelRef;
  settings: BenchmarkRunSettings;
  setups: BenchmarkSetupResult[];
  scores: {
    overall: BenchmarkScore;
    knowledge: BenchmarkScore;
    emotional: BenchmarkScore;
    /** Missing in runs saved before isolation tasks existed. */
    isolation?: BenchmarkScore;
    agency?: BenchmarkScore;
  };
};
