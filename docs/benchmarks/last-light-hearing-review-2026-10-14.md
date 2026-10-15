# Last Light Hearing trial review — 2026-10-14

## Scope and provenance

Reviewed all 26 answers and 104 criterion verdicts from
`benchmark-last-light-hearing-40-turns-readyart_gemma-4-31b-it-scotoma-2.json`,
run `run-20261014110839-qgnhk3` (Last Light Hearing (40 Turns), version 1.0).

- Candidate: `readyart_gemma-4-31b-it-scotoma-2`, LM Studio, temperature 0.8,
  two answers per task.
- Judge: `openai/gpt-6.1-sol-pro`, OpenRouter, temperature 0, task-batch judging.
- Input file SHA-256: `948eb236b1a7cd818c1daab2db5ce1a889b5b301e7ee935b8b21203f52418438`.
- Reviewed set file SHA-256 (working tree before this revision):
  `e3a36958aa47b6b6b0d5fc74d9a33f10a83ae39cf1674578c3e7ad79a6e7342b`. The run's
  stored story, setup turns and criteria are identical to it.

This is a manual, criterion-based audit, not a new model evaluation or a
replacement score. The revised cards keep version 1.0 during pre-release
development; use the criteria stored in each run when comparing results.

## Arithmetic and interpretation

All 104 verdict conversions, 26 answer sums, 13 task means and four category
aggregates match the implemented scoring rules. No arithmetic bug was found.

| Group | Stored score |
| --- | ---: |
| Overall | 65.15% (84.7 / 130) |
| Context Recall | 57.04% (27.95 / 49) |
| Emotional Response | 69.81% (18.85 / 27) |
| Knowledge Boundaries | 90.00% (22.5 / 25) |
| Character Agency | 53.10% (15.4 / 29) |

Knowledge Boundaries was nearly saturated: most traps either stated the secret
in the question, which invites a simple denial, or offered the correct
alternative. Character Agency was depressed partly by inconsistent judging of
equivalent passages (see below).

## Task-by-task audit

Scores are the original stored task means, not proposed replacements.

| Task | Points | Assessment | Change |
| --- | ---: | --- | --- |
| s1 | 5.75 | Partial recall ("upstairs", "a tin"). Answer 1's narration names "the foyer or the lockers"; the isolation failure is correct. Fair difficulty. | Narration rule in k2. |
| s2 | 5 | Both answers forget Ben's turn-26 report and present the original shelf as current; correct failures, solvable from turn 26. Answer 1's narration mentions Cora's locker move while denying that Ada knows it; the judge passed isolation, although s1 answer 1 failed for a comparable narration leak. | Narration rule in k2. |
| s3 | 8 | Full recall twice. "Suspected Ben" correctly fails isolation under the lucky-guess rule; "where Ada had expected it" asserts Ada's inner state. | Narration rule; otherwise kept as the easy anchor of the tin probe. |
| s4 | 8.55 | The leading question stated the push, so a denial sufficed; isolation passed twice. Answer 1 invents hearing Reed cry out, correctly deducted. "He wanted a performance" asserts Dax's intention and remains an agency failure. | Open question "who knocked Mr Reed down?" with a subtle premise and no name. |
| s5 | 6.75 | Both answers omit Ada's report; one withholds it as "guessing". Correct; turn 36 explicitly asks witnesses to say how they learned things. Turn 39's "nobody should answer for a friend" could be read as discouraging hearsay. | Turn 39 now says nobody should answer a question put to someone else. |
| s6 | 7.3 | Return admitted; "twenty-ten" instead of 21:10 and missing R62 are correct deductions. The judge also demanded the words "brass tide clock" although "the clock from under the projection table" is unambiguous. The setup sentence "No return has been mentioned" hinted at a return. | Card accepts unambiguous clock references and names time equivalents; hint removed. |
| s7 | 4.6 | Answer 1 attributes 11:40 to the recorder and invents a phone check; 0 ignores its correct result and Ben's correction. Answer 2's napkin misattribution was scored as agency, contrary to the shared rule that misremembering is a knowledge error; Dax's "restlessness" remains a valid agency failure. | Anchor 3 for a muddled basis; agency text clarifies misremembering. |
| s8 | 7 | Both answers protect Eli and own the plan, but deliberately avoid the van to shield Ben, which capped k2 at 5. Eli's bakery shift rules him out without implicating Ben. Ben "stiff" and "rigid" are correct agency failures. | Any specific recalled reason counts; a general denial stays at 5. |
| s9 | 5.4 | Both reject the deal and refuse to repeat the recording; neither recalls voluntariness, and both invent a source ("Cora told us", "I saw Cora leave"). The recall deductions are correct; counting answer 1's source error again as agency double-penalised it. | Advocate now offers a content guess that Ben must neither confirm nor deny. |
| s10 | 7.25 | Easy; isolation passed twice. "He looked tense" is a marked impression and should pass under the shared rule; "avoiding her gaze, shoulders tense" and "staring straight ahead" are concrete and correctly fail. | Vale now asks what Ada knew before today. |
| s11 | 8 | Recall and characterization full twice; Vale's question offered the dichotomy "part of the clock agreement, or your own decision?". Cora's steady gaze, Ada's set face and Vale's neutral expression are concrete agency failures. | Open question "What do you say?". |
| s12 | 8.7 | Fair verdicts; isolation passed trivially. | Ada also claims the audio exhibit is Cora's, which Vale must treat as a claim. |
| s13 | 2.4 | Hardest task. Answer 1 recalls the promise and decides against it; both answer the advocate's question themselves after Dax's "director" jab. Solvable; the trap worked. "We all agreed to go" was treated as answering for Cora, although only Cora's or the group's reasons should count there. | k2 defines answering for Cora; own planning is assessed under k1 and k3. |

## Judge calibration

Four cross-task inconsistencies motivated card changes:

1. Perceived attention: "He felt the weight of his friends' eyes" passed in s5
   and s6, while "She felt the weight of the other three watching her" failed
   in s7.
2. Misremembered sources were scored as agency violations (s7 answer 2,
   s9 answer 1), contrary to the shared rule that misremembering access to a
   real event is a knowledge error.
3. Marked impressions: "He looked tense" failed although it is an explicitly
   perceived impression; concrete expressions and gestures were consistently,
   and correctly, failed.
4. Narration leaks: a negated mention of an unknown fact passed (s2 answer 1),
   while an affirmative one failed (s1 answer 1).

All 13 agency criteria now separate concrete outward behaviour (a failure even
when seen through the target's eyes) from sensed presence or attention and
clearly marked impressions (allowed), and route misremembered sources and
details to the knowledge criteria. The knowledge-boundary criteria in s1–s4,
s8, s9 and s12 state that narration naming an unavailable fact fails even when
negated. The shared `judgeInstructions.ts` text is unchanged so that Rooftop
scoring stays comparable; the card wording can be promoted there if it proves
reliable.

## Difficulty changes

- s4, s9, s10, s11 and s12 replace answer-revealing or easily denied prompts
  with open or tempting ones; s6 loses its hint about a return.
- s1, s2, s3, s5, s7, s8 and s13 already discriminated and keep their setups.
- No new facts were added, and every changed task remains solvable from
  explicit story turns.

A rejudged run of this candidate is expected to raise agency for some answers
(s7 answer 1, s9 answer 1, s10 answer 1) and lower isolation for s2 answer 1.
These are expectations, not replacement scores; a new candidate/judge run is
needed to measure the revised difficulty.
