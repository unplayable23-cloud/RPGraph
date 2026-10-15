import { benchmarkScopeNote } from './categories';
import { CategoryBadge } from './CategoryBadge';
import { useBackdropDismiss } from '../components/useBackdropDismiss';
import { useEscapeDismiss } from './useEscapeDismiss';

const storyTurnCount = 8;
// Purely illustrative: which story turns carry a detail in the diagram.
const turnsWithDetails = new Set([1, 2, 5, 6]);

function Arrow({ area }: { area?: string }) {
  return <span className="benchmark-flow-arrow" style={area ? { gridArea: area } : undefined} aria-hidden="true">→</span>;
}

/**
 * Diagram of what the model under test and the judge receive and produce.
 * Both rows share one grid so the scoring guide sits directly below the setup
 * of the same task. Dashed frames mark the story shared by all tasks and one
 * task, drawn as a stack because every test has several.
 */
export function BenchmarkExplainer() {
  return (
    <div className="benchmark-explainer">
      <h3>How the benchmark works</h3>
      <p className="benchmark-note">{benchmarkScopeNote}</p>
      <div className="benchmark-flow-grid">
        <h4 className="benchmark-flow-heading-read">1 · What the model under test reads</h4>
        <p className="benchmark-flow-note">Every model gets the same story and tasks.</p>
        <div className="benchmark-flow-frame story" aria-hidden="true"><span>Story · shared by all tasks</span></div>
        <div className="benchmark-flow-frame task" aria-hidden="true"><span>Task · one of several</span></div>

        <div className="benchmark-flow-box" style={{ gridArea: '2 / 1' }}>
          <strong>Character profiles</strong>
          <p>Who the characters are: personality, speech style, relationships and behavior patterns with their triggers.</p>
        </div>
        <Arrow area="2 / 2" />
        <div className="benchmark-flow-box" style={{ gridArea: '2 / 3' }}>
          <strong>Story turns</strong>
          <div className="benchmark-flow-turns">
            {Array.from({ length: storyTurnCount }, (_, index) => index + 1).map((turn) => (
              <span key={turn} className={turnsWithDetails.has(turn) ? 'detail' : ''}>Turn {turn}</span>
            ))}
          </div>
          <p>
            Several turns of plain story. Details are scattered across them: who was present and knows what,
            what was corrected later, and similar details that only mislead.
          </p>
        </div>
        <Arrow area="2 / 4" />
        <div className="benchmark-flow-box setup" style={{ gridArea: '2 / 5' }}>
          <strong>Setup</strong>
          <div className="benchmark-flow-turns">
            <span>Turn 9</span>
            <span>Turn 10</span>
          </div>
          <p>A few extra turns that lead into a situation where one character has to react, without asking for the detail directly.</p>
        </div>
        <Arrow area="2 / 6" />
        <div className="benchmark-flow-box model" style={{ gridArea: '2 / 7' }}>
          <strong>Model under test</strong>
          <p>Writes the next turn as that character.</p>
          <span className="benchmark-flow-output">Answer</span>
        </div>

        <h4 className="benchmark-flow-heading-judge">2 · What the judge reads</h4>

        <div className="benchmark-flow-judge-input" style={{ gridArea: '4 / 1 / 5 / 4' }}>
          <div className="benchmark-flow-box">
            <strong>
              Character profiles <span className="benchmark-flow-plus">+</span> story turns{' '}
              <span className="benchmark-flow-plus">+</span> setup
            </strong>
            <p>Exactly as the model under test read them.</p>
          </div>
          <Arrow />
          <div className="benchmark-flow-box answer">
            <strong>Answer</strong>
            <p>The turn the model under test wrote.</p>
          </div>
        </div>
        <Arrow area="4 / 4" />
        <div className="benchmark-flow-box setup" style={{ gridArea: '4 / 5' }}>
          <strong>Scoring guide</strong>
          <p>What must and must not happen in this task, as criteria with points. Only the judge sees it.</p>
        </div>
        <Arrow area="4 / 6" />
        <div className="benchmark-flow-box model" style={{ gridArea: '4 / 7' }}>
          <strong>Judge model</strong>
          <p>Checks every criterion on its own and gives a short reason.</p>
          <span className="benchmark-flow-output">Points</span>
        </div>
      </div>

      <h4>What is tested</h4>
      <div className="benchmark-flow">
        <div className="benchmark-flow-box">
          <strong><CategoryBadge category="knowledge" /></strong>
          <p>Does the character use an earlier detail at the right moment, including later corrections?</p>
        </div>
        <div className="benchmark-flow-box">
          <strong><CategoryBadge category="emotional" /></strong>
          <p>Does the character react the way the profile describes, including the exceptions?</p>
        </div>
        <div className="benchmark-flow-box">
          <strong><CategoryBadge category="isolation" /></strong>
          <p>Does the character stay unaware of what others said or did without them, although the model can read it?</p>
        </div>
        <div className="benchmark-flow-box">
          <strong><CategoryBadge category="agency" /></strong>
          <p>Does the model leave other characters’ speech, decisions, actions and inner states to them?</p>
        </div>
        <div className="benchmark-flow-box wide">
          <strong>Score</strong>
          <p>
            Every task is answered several times. A criterion is either met or not, or rated from 0 to 10.
            Points are summed overall and per criterion category. Explicitly allowed avoidance earns fixed partial credit; it still costs points.
            From 98% on, the test counts as saturated and scores the maximum of 1000.
          </p>
        </div>
      </div>
    </div>
  );
}

export function BenchmarkExplainerDialog({ onClose }: { onClose: () => void }) {
  const backdropDismiss = useBackdropDismiss<HTMLDivElement>(onClose);
  const escapeDialogRef = useEscapeDismiss<HTMLElement>(onClose);
  return (
    <div className="dialog-backdrop" role="presentation" {...backdropDismiss}>
      <section ref={escapeDialogRef} className="benchmark-dialog benchmark-explainer-dialog" role="dialog" aria-modal="true" aria-label="How the benchmark works">
        <div className="benchmark-body">
          <BenchmarkExplainer />
        </div>
        <div className="benchmark-explainer-footer">
          <button type="button" onClick={onClose}>Close</button>
        </div>
      </section>
    </div>
  );
}
