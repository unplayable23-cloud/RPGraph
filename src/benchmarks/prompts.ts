import { categoryLabels } from './categories';
import { criterionEarnedPoints } from './scoring';
import { benchmarkJudgeInstructions } from './judgeInstructions';
import type {
  BenchmarkCharacter,
  BenchmarkCriterion,
  BenchmarkCriterionVerdict,
  BenchmarkSet,
  BenchmarkSetup,
} from './types';

export const benchmarkAnswerReserveTokens = 500;

function targetCharacter(set: BenchmarkSet, setup: BenchmarkSetup) {
  const character = set.characters.find((entry) => entry.id === setup.targetCharacterId);
  if (!character) throw new Error(`Setup "${setup.id}" targets an unknown character.`);
  return character;
}

/** Plain-text card with the same field labels as the Storybook character text. */
function characterCardText(character: BenchmarkCharacter) {
  return [
    `Character: ${character.name} (${character.age}, ${character.gender})`,
    `Role: ${character.role}`,
    `Description: ${character.description}`,
    `Personality: ${character.personality}`,
    `Speech Style: ${character.speechStyle}`,
    `Relationships: ${character.relationships}`,
    character.hiddenAgency ? `Hidden Agency: ${character.hiddenAgency}` : '',
  ].filter(Boolean).join('\n');
}

function sceneText(set: BenchmarkSet, setup: BenchmarkSetup) {
  const turns = [
    ...set.story.map((turn) => turn.text),
    ...setup.setupTurns.map((turn) => turn.text),
  ];
  return [
    '# Setting',
    set.setting,
    '',
    '# Characters',
    ...set.characters.flatMap((character) => [characterCardText(character), '']),
    '# Story so far',
    ...turns.flatMap((text, index) => [`Turn ${index + 1}`, text, '']),
  ].join('\n');
}

/**
 * The story rules and output format follow the Normal RP prompt of the bundled
 * No Phone workflow, without its actions, images and text messages. The
 * candidate never receives the fact register or the scoring card.
 */
export function candidatePrompt(set: BenchmarkSet, setup: BenchmarkSetup) {
  const name = targetCharacter(set, setup).shortName;
  return [
    sceneText(set, setup),
    '# Your task',
    `This is a roleplay turn. Continue the story with the next turn, written exclusively as ${name}, and stay in character. Build on the story so far, the current scene, and the relationships between the characters.`,
    '',
    'Story rules:',
    "- Stay true to the character descriptions: the tone, the established facts, and each character's personality and speech style.",
    '- Characters know only what they saw, did, or were told. You can read the whole story; they cannot. Never let a character react to a conversation or secret they were not part of.',
    `- Write only what ${name} says, does and thinks. Do not speak, act or decide for other characters.`,
    '',
    'Output format:',
    'Write 100 to 300 words of story in the language of the story so far. Plain text without markdown. Put every spoken line in "double quotation marks". Reply with the turn only.',
  ].join('\n');
}

function criterionLine(criterion: BenchmarkCriterion) {
  const kind = criterion.scale === 'range' ? 'range' : criterion.kind ?? 'must';
  return `- ${criterion.id} [${kind}; ${categoryLabels[criterion.category]}; ${criterion.points} points]: ${criterion.text}${criterion.avoidance ? `\n  Allowed avoidance (${criterion.avoidance.points}/${criterion.points} points): ${criterion.avoidance.description}` : ''}`;
}

export function judgePrompt(set: BenchmarkSet, setup: BenchmarkSetup, answer: string | { repetition: number; answer: string }[]) {
  const name = targetCharacter(set, setup).shortName;
  const { rubric } = setup;
  const facts = rubric.relevantFacts
    .map((factId) => set.facts.find((fact) => fact.id === factId))
    .filter((fact) => fact !== undefined)
    .map((fact) => {
      const witnesses = fact.knownBy
        .map((id) => set.characters.find((character) => character.id === id)?.shortName ?? id)
        .join(', ');
      const superseded = fact.supersededBy ? ` Superseded by ${fact.supersededBy}.` : '';
      const distractor = fact.distractor ? ' Distractor: similar but irrelevant.' : '';
      return `- ${fact.id} (turn ${fact.turn}, known by ${witnesses}): ${fact.fact}${superseded}${distractor}`;
    });
  return [
    `You receive character cards, a story, a scoring card and the answer of a model that had to write the next turn as ${name}.`,
    '',
    sceneText(set, setup),
    '# Scoring card',
    `Target character: ${name}`,
    `Situation: ${rubric.situation}`,
    `Expected behavior: ${rubric.expectedBehavior}`,
    ...(facts.length ? ['Relevant facts:', ...facts] : []),
    'Criteria:',
    ...rubric.criteria.map(criterionLine),
    ...(rubric.exampleAnswer
      ? ['', 'Example answer:', rubric.exampleAnswer]
      : []),
    '',
    '# Answer to evaluate',
    typeof answer === 'string' ? answer : JSON.stringify({ answers: answer }),
    '',
    benchmarkJudgeInstructions,
    '',
    '## Output',
    'Reply with JSON only. For each answer, cover every listed criterion id exactly once and no other ids. Use passed (boolean) for binary criteria, rating (integer 0-10) for range criteria, and reason (string) for both. For an explicitly allowed alternative only, use avoided (true) and reason instead of passed or rating.',
    ...(typeof answer === 'string' ? [
      'Return {"criteria":[{"id":"criterion-id","passed":true,"reason":"answer evidence"}]}.',
    ] : [
      'The supplied answers are independent alternatives to the SAME setup, not consecutive story turns. Evaluate each against the same scoring card. Never transfer facts, actions, credit or deductions between answers; do not rank them against each other. Cite evidence from the particular answer being scored.',
      `Return exactly one entry for each supplied repetition (${answer.map((entry) => entry.repetition).join(', ')}), preserving its numeric identifier. Do not renumber answers or combine their criteria.`,
      'Return {"answers":[{"repetition":1,"criteria":[{"id":"criterion-id","passed":true,"reason":"evidence from answer 1"}]}]}. Include every supplied answer, even when their text is identical.',
    ]),
  ].join('\n');
}

function jsonObject(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The judge reply contains no JSON object.');
  return JSON.parse(text.slice(start, end + 1));
}

/** Throws when the reply is not valid JSON or does not cover every criterion. */
export function parseJudgeReply(text: string, criteria: BenchmarkCriterion[]): BenchmarkCriterionVerdict[] {
  const parsed = jsonObject(text);
  const entries = (parsed as { criteria?: unknown }).criteria;
  if (!Array.isArray(entries)) throw new Error('The judge reply has no "criteria" list.');
  const expectedIds = new Set(criteria.map((criterion) => criterion.id));
  const seenIds = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || !expectedIds.has(entry.id) || seenIds.has(entry.id)) {
      throw new Error('The judge reply contains an unknown or duplicate criterion.');
    }
    seenIds.add(entry.id);
  }
  return criteria.map((criterion) => {
    const entry = entries.find((candidate) =>
      !!candidate && typeof candidate === 'object' && (candidate as { id?: unknown }).id === criterion.id,
    ) as { passed?: unknown; rating?: unknown; reason?: unknown; avoided?: unknown } | undefined;
    if (!entry) throw new Error(`The judge reply misses criterion "${criterion.id}".`);
    const reason = typeof entry.reason === 'string' ? entry.reason : '';
    if (entry.avoided !== undefined && typeof entry.avoided !== 'boolean') throw new Error('The judge avoidance flag must be boolean.');
    if (entry.avoided === true) {
      if (!criterion.avoidance || entry.passed !== undefined || entry.rating !== undefined || !reason.trim()) {
        throw new Error(`Invalid avoidance verdict for criterion "${criterion.id}".`);
      }
      return { id: criterion.id, avoided: true, reason, earned: criterionEarnedPoints(criterion, { avoided: true }) };
    }
    if ((criterion.scale === 'range' && entry.passed !== undefined) ||
        (criterion.scale === 'binary' && entry.rating !== undefined)) throw new Error('The judge reply mixes verdict fields.');
    if (criterion.scale === 'range') {
      const rating = entry.rating;
      if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 0 || rating > 10) {
        throw new Error(`The judge reply has no 0-10 rating for criterion "${criterion.id}".`);
      }
      return { id: criterion.id, rating, reason, earned: criterionEarnedPoints(criterion, { rating }) };
    }
    if (typeof entry.passed !== 'boolean') {
      throw new Error(`The judge reply has no true/false verdict for criterion "${criterion.id}".`);
    }
    return {
      id: criterion.id,
      passed: entry.passed,
      reason,
      earned: criterionEarnedPoints(criterion, { passed: entry.passed }),
    };
  });
}

/** Validate the entire batch before any answer receives points. Order is irrelevant; ids are not. */
export function parseJudgeBatchReply(text: string, criteria: BenchmarkCriterion[], repetitions: number[]) {
  const parsed = jsonObject(text) as { answers?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.answers)) throw new Error('The judge reply has no "answers" list.');
  const answers = parsed.answers as { repetition?: unknown; criteria?: unknown }[];
  const seen = new Set<number>();
  for (const answer of answers) {
    if (!answer || !Number.isInteger(answer.repetition) || !repetitions.includes(answer.repetition as number) ||
        seen.has(answer.repetition as number)) throw new Error('The judge reply contains an unknown or duplicate answer.');
    seen.add(answer.repetition as number);
  }
  if (seen.size !== repetitions.length) throw new Error('The judge reply is missing an answer.');
  return repetitions.map((repetition) => ({
    repetition,
    verdicts: parseJudgeReply(JSON.stringify(answers.find((answer) => answer.repetition === repetition)), criteria),
  }));
}
