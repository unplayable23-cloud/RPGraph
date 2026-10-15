import { benchmarkScopeNote } from './categories';
import { CategoryBadge, CriterionBadges } from './CategoryBadge';
import { Fragment, useMemo, useRef, type CSSProperties } from 'react';
import { quotedSpeechParts } from '../chat/textRendering';
import { criterionKindLabel, criterionKindTone, pointsText } from './format';
import { setupMaxPoints } from './scoring';
import type { BenchmarkCharacter, BenchmarkSet, BenchmarkSetup } from './types';

/** Speech is orange, so the character hues stay clear of orange and amber. */
const characterColors = ['#8fb4f0', '#e59ac0', '#7fd6a8', '#b29ce3', '#7fd0d8', '#d4d07a', '#e58f8f', '#9aa8e8'];

const genderLabels: Record<BenchmarkCharacter['gender'], string> = {
  woman: 'Woman',
  man: 'Man',
  nonbinary: 'Non-binary',
};

function characterColor(characters: BenchmarkCharacter[], id: string) {
  const index = characters.findIndex((character) => character.id === id);
  return index < 0 ? '#b7c4da' : characterColors[index % characterColors.length];
}

function colorStyle(color: string) {
  return { '--benchmark-character-color': color } as CSSProperties;
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function CharacterChip({ characters, id }: { characters: BenchmarkCharacter[]; id: string }) {
  const character = characters.find((entry) => entry.id === id);
  return (
    <span className="benchmark-character-chip" style={colorStyle(characterColor(characters, id))}>
      {character?.shortName ?? id}
    </span>
  );
}

/**
 * Story prose with spoken lines in orange and character names in their card
 * colour. Without characters only the speech is highlighted.
 */
export function BenchmarkStoryText({ text, characters = [] }: { text: string; characters?: BenchmarkCharacter[] }) {
  const names = useMemo(() => {
    const byName = new Map<string, string>();
    characters.forEach((character) => {
      const color = characterColor(characters, character.id);
      byName.set(character.shortName, color);
      byName.set(character.name, color);
    });
    return byName;
  }, [characters]);
  const namePattern = useMemo(() => {
    const alternatives = [...names.keys()].filter(Boolean).sort((first, second) => second.length - first.length).map(escapeRegExp);
    return alternatives.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${alternatives.join('|')})(?![\\p{L}\\p{N}])`, 'gu') : undefined;
  }, [names]);

  function narration(part: string) {
    if (!namePattern) return part;
    // A capturing split puts the matched names at the odd indexes.
    return part.split(namePattern).map((piece, index) => (
      index % 2 === 1
        ? <span key={index} className="benchmark-name" style={colorStyle(names.get(piece) ?? '#b7c4da')}>{piece}</span>
        : <Fragment key={index}>{piece}</Fragment>
    ));
  }

  return (
    <div className="benchmark-story-text">
      {text.split(/\n+/).filter((paragraph) => paragraph.trim()).map((paragraph, index) => (
        <p key={index}>
          {quotedSpeechParts(paragraph).map((part, partIndex) => (
            part.isSpeech
              ? <span key={partIndex} className="benchmark-speech">{part.text}</span>
              : <Fragment key={partIndex}>{narration(part.text)}</Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}

function CharacterCard({ character, color }: { character: BenchmarkCharacter; color: string }) {
  const fields: [string, string][] = [
    ['Role', character.role],
    ['Description', character.description],
    ['Personality', character.personality],
    ['Speech Style', character.speechStyle],
    ['Relationships', character.relationships],
  ];
  return (
    <article className="benchmark-character-card" style={colorStyle(color)}>
      <header>
        <span className="benchmark-character-avatar" aria-hidden="true">{character.shortName.charAt(0)}</span>
        <div>
          <h5>{character.name}</h5>
          <span className="benchmark-meta">
            {character.age} · {genderLabels[character.gender] ?? character.gender}
            {character.shortName !== character.name && ` · called ${character.shortName}`}
          </span>
        </div>
      </header>
      <dl>
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {character.hiddenAgency && (
          <div className="hidden-agency">
            <dt>Hidden Agency <span>private</span></dt>
            <dd>{character.hiddenAgency}</dd>
          </div>
        )}
      </dl>
    </article>
  );
}

export function BenchmarkSetupTurns({ setup, characters }: { setup: BenchmarkSetup; characters?: BenchmarkCharacter[] }) {
  return (
    <>
      {setup.setupTurns.map((turn, index) => (
        <div key={index} className="benchmark-turn setup">
          <span className="benchmark-turn-number"><small>Setup</small>{index + 1}</span>
          <BenchmarkStoryText text={turn.text} characters={characters} />
        </div>
      ))}
    </>
  );
}

function SetupCard({ set, setup }: { set: BenchmarkSet; setup: BenchmarkSetup }) {
  const { rubric } = setup;
  const relevantFacts = rubric.relevantFacts
    .map((factId) => set.facts.find((fact) => fact.id === factId))
    .filter((fact) => fact !== undefined);
  return (
    <details className="benchmark-card">
      <summary>
        <strong>{setup.title}</strong>
        {setup.negativeCase && <span className="benchmark-badge negative">negative case</span>}
        <span className="benchmark-card-summary-end">
          <CriterionBadges criteria={setup.rubric.criteria} fallback={setup.type} />
          <span className="benchmark-task-answerer">
            <span className="benchmark-meta">answers as</span>
            <CharacterChip characters={set.characters} id={setup.targetCharacterId} />
            <span className="benchmark-points">{pointsText(setupMaxPoints(setup))} pts</span>
          </span>
        </span>
      </summary>
      <BenchmarkSetupTurns setup={setup} characters={set.characters} />
      <div className="benchmark-rubric">
        <h5>Scoring Guide <span className="benchmark-meta">only the judge sees this</span></h5>
        <dl className="benchmark-fields">
          <div>
            <dt>Situation</dt>
            <dd>{rubric.situation}</dd>
          </div>
          <div>
            <dt>Expected</dt>
            <dd>{rubric.expectedBehavior}</dd>
          </div>
          {relevantFacts.length > 0 && (
            <div>
              <dt>Relevant Facts</dt>
              <dd>
                <ul className="benchmark-fact-refs">
                  {relevantFacts.map((fact) => (
                    <li key={fact.id}>
                      <span className="benchmark-id">{fact.id}</span>
                      <span>{fact.fact}</span>
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
        </dl>
        <h5>Criteria</h5>
        <ul className="benchmark-criteria">
          {rubric.criteria.map((criterion) => (
            <li key={criterion.id}>
              <span className={`benchmark-criterion-kind ${criterionKindTone(criterion)}`}>{criterionKindLabel(criterion)}</span>
              <span><CategoryBadge category={criterion.category} /> {criterion.text}
                {criterion.avoidance && <small className="benchmark-avoidance">Allowed avoidance: {criterion.avoidance.description} ({pointsText(criterion.avoidance.points)} / {pointsText(criterion.points)} pts)</small>}
              </span>
              <span className="benchmark-points">{pointsText(criterion.points)} pts</span>
            </li>
          ))}
        </ul>
        {rubric.exampleAnswer && (
          <>
            <h5>Example Answer</h5>
            <div className="benchmark-example">
              <BenchmarkStoryText text={rubric.exampleAnswer} characters={set.characters} />
            </div>
          </>
        )}
      </div>
    </details>
  );
}

const viewerSections = ['Setting', 'Characters', 'Story', 'Fact Register', 'Tasks'] as const;
type ViewerSection = typeof viewerSections[number];

export function BenchmarkSetViewer({ set }: { set: BenchmarkSet }) {
  const sectionRefs = useRef<Partial<Record<ViewerSection, HTMLElement | null>>>({});
  const counts: Partial<Record<ViewerSection, number>> = {
    Characters: set.characters.length,
    Story: set.story.length,
    'Fact Register': set.facts.length,
    Tasks: set.setups.length,
  };
  const sectionHeading = (section: ViewerSection, note?: string) => (
    <h4 ref={(element) => { sectionRefs.current[section] = element; }}>
      {section}
      {counts[section] !== undefined && <span className="benchmark-count">{counts[section]}</span>}
      {note && <span className="benchmark-meta">{note}</span>}
    </h4>
  );

  return (
    <div className="benchmark-viewer">
      <header className="benchmark-viewer-header">
        <h3>{set.name}</h3>
        <div className="benchmark-viewer-meta">
          <span className="benchmark-pill">v{set.version}</span>
          <span className="benchmark-pill">{set.language.toUpperCase()}</span>
          <span className="benchmark-meta">Test created by {set.createdBy}</span>
        </div>
        <p className="benchmark-note">{set.description} {benchmarkScopeNote}</p>
        <nav className="benchmark-viewer-nav" aria-label="Test sections">
          {viewerSections.map((section) => (
            <button key={section} type="button"
              onClick={() => sectionRefs.current[section]?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
              {section}
              {counts[section] !== undefined && <span className="benchmark-count">{counts[section]}</span>}
            </button>
          ))}
        </nav>
      </header>

      {sectionHeading('Setting')}
      <p className="benchmark-setting">{set.setting}</p>

      {sectionHeading('Characters')}
      <div className="benchmark-character-grid">
        {set.characters.map((character) => (
          <CharacterCard key={character.id} character={character} color={characterColor(set.characters, character.id)} />
        ))}
      </div>

      {sectionHeading('Story')}
      {set.story.map((turn) => {
        const facts = set.facts.filter((fact) => fact.turn === turn.turn);
        return (
          <div key={turn.turn} className="benchmark-turn">
            <span className="benchmark-turn-number"><small>Turn</small>{turn.turn}</span>
            <div className="benchmark-turn-content">
              <BenchmarkStoryText text={turn.text} characters={set.characters} />
              {facts.length > 0 && (
                <div className="benchmark-turn-facts">
                  <span className="benchmark-meta">Facts</span>
                  {facts.map((fact) => (
                    <span key={fact.id} className={`benchmark-id${fact.distractor ? ' distractor' : ''}`} title={fact.fact}>{fact.id}</span>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}

      {sectionHeading('Fact Register', 'only the judge sees this, limited to the relevant facts of each task')}
      <ul className="benchmark-facts">
        {set.facts.map((fact) => {
          const corrects = set.facts.filter((entry) => entry.supersededBy === fact.id);
          return (
            <li key={fact.id} className={fact.supersededBy ? 'superseded' : ''}>
              <span className="benchmark-fact-key">
                <span className={`benchmark-id${fact.distractor ? ' distractor' : ''}`}>{fact.id}</span>
                <span className="benchmark-meta">Turn {fact.turn}</span>
              </span>
              <span className="benchmark-fact-text">
                {fact.fact}
                {(fact.supersededBy || corrects.length > 0 || fact.distractor) && (
                  <span className="benchmark-fact-flags">
                    {fact.supersededBy && <span className="benchmark-badge outdated">corrected by {fact.supersededBy}</span>}
                    {corrects.map((entry) => (
                      <span key={entry.id} className="benchmark-badge correction">corrects {entry.id}</span>
                    ))}
                    {fact.distractor && <span className="benchmark-badge distractor">distractor</span>}
                  </span>
                )}
              </span>
              <span className="benchmark-fact-known">
                <span className="benchmark-meta">Known by</span>
                {fact.knownBy.map((id) => <CharacterChip key={id} characters={set.characters} id={id} />)}
              </span>
            </li>
          );
        })}
      </ul>

      {sectionHeading('Tasks')}
      {set.setups.map((setup) => <SetupCard key={setup.id} set={set} setup={setup} />)}
    </div>
  );
}
