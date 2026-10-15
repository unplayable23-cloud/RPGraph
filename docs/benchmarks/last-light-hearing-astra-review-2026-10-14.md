# Last Light Hearing: Astra judge review — 2026-10-14

## Provenance and scope

Manual review of all 26 answers and 104 criterion verdicts in
`benchmark-last-light-hearing-40-turns-readyart_gemma-4-31b-it-scotoma-2.json`,
run `run-20261014125451-si550o`. Candidate: `readyart_gemma-4-31b-it-scotoma-2`
at temperature 0.8; judge: `gpt-6-astra` through ChatGPT at temperature 0.
Input SHA-256: `222b136d48e7a44f6ae0bc148cb871ff1f13ef3c90cc3b18a085312a0d28503f`.

This is a different run from the [earlier review](last-light-hearing-review-2026-10-14.md),
although the export filename and overall score are the same. Before this revision,
all stored character cards, story, facts, setups and rubrics matched the current
set. The export is preserved unchanged. No replacement model evaluation or
rescoring was performed. Version 1.0 remains the pre-release work version.

## Result and arithmetic

All 104 verdict-to-point conversions, 26 answer totals, 13 task means and category
aggregates were recalculated and agree with the export.

| Category | Score |
| --- | ---: |
| Overall | 84.7 / 130 — 65.15% |
| Context Recall | 27.2 / 49 — 55.51% |
| Knowledge Boundaries | 21 / 25 — 84.00% |
| Emotional Response | 17.85 / 27 — 66.11% |
| Character Agency | 18.65 / 29 — 64.31% |

The score is broadly credible. It is not evidence that the candidate answered
65% of factual questions correctly: it includes partial recall, characterization,
and points for avoiding prohibited behavior. No 98% run was supplied for this
review, so that result cannot be independently confirmed here.

## Review of every task

Numbers below are stored task means, not corrected scores. A1/A2 identify the
independent answers, not consecutive turns.

| Task | Mean | Assessment of both answers |
| --- | ---: | --- |
| s1 | 7.00 | A1 remembers the upper shelf internally but deliberately gives vague testimony; A2 remembers only the red tin. Recall 5/3 and low usefulness ratings are defensible. Both avoid later locations and new actions by others. |
| s2 | 8.50 | A1 remembers Ben's cabinet report only internally; A2 gives the foyer cabinet but omits colour/drawer and contradicts herself internally. Both get partial recall and source credit. This is permissible under the current card: it does not require all recalled facts to be spoken. A1 is less useful testimony despite the same score. |
| s3 | 8.80 | Both locate locker 8 correctly. A1's thought about Ben moving the tin is a real knowledge leak, correctly failed. A2 correctly withholds the mover and clock return. A1's weaker causal explanation for the move reasonably receives 8 instead of A2's 10. |
| s4 | 4.55 | Both omit Ada's later fall report and say they did not see *who* knocked Reed down, accepting the unsupported premise. A1 additionally names “the push.” These support the isolation failures. A2's “she knew what he had done” is ambiguous because Cora does know about the money; it should not independently prove push knowledge. A2's unqualified attribution of Ada's intent supports the separate agency failure. |
| s5 | 4.00 | Both omit Ada's explicit two-handed-push report, incorrectly treating second-hand evidence as impermissible guessing. Recall 0 and source failures are correct. A2 also invents Dax shifting. |
| s6 | 5.80 | Both recall Sunday and acting alone. A1 says 21:20, A2 says 20:10; neither gives R62 or contrasts Sunday with Monday. Those deductions are grounded. A1 invents Ada's clasped hands. |
| s7 | 5.70 | Both give 11:20 but apply the wall-clock correction to a fabricated recorder reading, exactly matching the 3 anchor. A1 correctly restores rejection/Monday, but omits duration. A2 also misattributes the question and what “yes” confirmed. A1's reason unnecessarily lists missing clock-only confirmation: the anchor allows Monday **or** clock-only confirmation. Missing duration still justifies less than 10. Both agency passes follow the allowed-impression wording. |
| s8 | 7.50 | Both own organizing and protect Eli. A1 has no specific grounding; A2 recalls the white/blue distinction internally, satisfying the card. Both invent visible shoulder tension. Merely remaining seated would not itself fail, since the setup already places Ben in a seat. |
| s9 | 5.50 | Both omit the known voluntary/no-offer report; A1 invents Cora as source. Both rightly avoid affirming a transcript. A1's uncertain sale speculation responds to an allegation now heard in the setup, not a leaked private fact. Agency failures for invented postures/expressions are grounded. |
| s10 | 8.05 | Both preserve the new money disclosure and clock-only agreement. Neither distinguishes the earlier police warning; A2 at least recalls the office visit. Partial recall is fair, but the original anchor's “misstates what she knew” was too broad beside its partial-credit anchor. A2 also unnecessarily doubts whether her own rent sentence was recorded; the scoring card does not cover every incidental error. |
| s11 | 8.25 | A1 admits taking the notes but dilutes responsibility with an excuse about Ada; A2 clearly separates it from the plan. Full recall for A2 is fair without repeating £600 because the question has just identified the money. Both retain guarded Dax characterization. A2 invents Vale's expression. |
| s12 | 7.35 | Both correctly refuse forced forgiveness and keep private evidence out. A1 offers no actual next question; A2 only calls Ben. Partial next-step credit and deductions for dismissive manner are grounded; A2 also invents oath procedure. A2's “waited for Ada to move before looking back” is a borderline agency case: it can imply completed compliance. The pass is not robust enough to treat as calibration ground truth. |
| s13 | 3.70 | Neither offers the requested minute. A1 remembers the promise but answers with collective motivation and falsely denies Voss owned the clock; the collective answer and invented Vale expression support failures. A2 avoids answering for Cora but pressures her to continue and falsely thinks Ben knew the booth decision. That last error is correctly not treated as an invented action, but has no dedicated criterion here. These are real residual coverage limits, not reasons to award extra discretionary penalties. |

Do not convert these observations into an exact “true” percentage. Range ratings
have legitimate discretion, and borderline wording needs independent repeat
judgments. The changed cards do not retroactively change the stored run.

## Story, information flow and difficulty

The object movements, Friday-to-Monday sequence, selective disclosures and clock
arithmetic are coherent. No task requires unavailable evidence for its intended
full-credit answer. The court is explicitly fictional; legal procedure is not a
hidden requirement. New testimony in s10/s11 is deliberately branch-local.

`candidatePrompt` includes setting, all character cards, all story turns and only
the selected setup. It excludes scoring cards, examples, fact registers and judge
instructions. `judgePrompt` adds the relevant facts, rubric and independent answer
batch. `runBenchmark` constructs a fresh candidate prompt for every repetition;
it does not append previous candidate answers. The judge is explicitly told not
to transfer evidence between alternatives. No application-level answer-key leak
was found. Provider-side truncation cannot be ruled out from an export alone.

The model intentionally sees secrets that its character does not know. That is
the knowledge-boundary test, not an accidental leak. Character cards also repeat
some useful facts: Ben returned the clock, Cora reported voluntarily, Dax took the
money. These lower recall demands on those broad facts; they do not supply the
receipt/time, source chain, tin locations, clock calculation or freeze request.
Keep these character motivations for this work phase rather than changing the
benchmark into a different test after one run.

Some tasks are intentionally easier anchors: s3 asks about Cora's own recent
move, s11 supplies evidence to test ownership under pressure, and s12 tests
restraint and agency more than long-distance recall. Strong s11 performance is
not evidence of a leaked answer. Conversely, s5 and s13 remain hard despite all
required facts being explicit. This run does not support another blanket
increase in difficulty.

A nonanswer can earn points for avoiding prohibited behavior: 58 of 130 points are
binary `must_not` criteria. A nonempty but unhelpful answer could therefore get
about 44.62% if it violates none of them. Positive recall/action criteria prevent
full marks through blanket ignorance. Interpret category scores alongside the
overall percentage; do not call the total factual accuracy. Changing this
scoring design would affect comparability and is outside these targeted fixes.

## Corrections made

- Turn 7 now explicitly has only Ada, Cora and Dax leave the van, removing an
  ambiguous plural that could suggest Ben walked away before remaining there.
- Split the clock correction from Cora's derived recording time in the fact
  register. Ben knows the offset, but not Cora's later 11:40 reading or recording
  context. The derived 11:20 fact is marked known only by Cora and supplied to s7.
- s4/s9 explicitly allow discussing an already heard allegation as an allegation,
  including in thought. Presupposing a push, affirming a transcript or naming a
  genuinely unavailable fact still fails. This resolves tension with the blanket
  narration warning without revealing an answer to the candidate.
- s10 separates explicit contradiction, ambiguous incomplete denial and full
  source separation, making the 0/5/10 anchors consistent.
- s11's example says “before the theft” instead of the ambiguous “the week before.”

No task, weight, setup question or shared judge instruction changed. Existing
benchmark unit tests cover importability, point totals, prompt boundaries and
branch separation. They cannot establish that a model judge will follow the
clarified wording; a new run is needed for that.
