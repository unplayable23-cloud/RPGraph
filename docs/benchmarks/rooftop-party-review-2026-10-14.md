# Rooftop benchmark review — 2026-10-14

## Scope and provenance

Reviewed all 18 answers and 87 criterion verdicts from
`benchmark-rooftop-party-readyart_gemma-4-31b-it-scotoma-2.json`, run
`run-20261014013444-wihfr6` (Quick Test, beta 1.0).

- Candidate: `readyart_gemma-4-31b-it-scotoma-2`, LM Studio, temperature 0.8.
- Judge: `gpt-6.1-sol`, ChatGPT provider, requested temperature 0.
- Test author: `GPT 6 Astra`.
- Input file SHA-256: `44911bc47cd53336f697d849d2854fff1efed9a7963d0f134ea6928c4862021e`.
- Reviewed scoring cards: `src/benchmarks/sets/quick-test.json` at commit
  `4f7b822e055c090ceb0d89db9a4b2e79169b3cab`, Git blob
  `99555e2f84c1646ba4b1aed34eb1416bea11d723`.

The input file is unchanged. This is a manual, criterion-based audit, not a new
model evaluation or a replacement score. The export does not contain the full
scoring cards, so the revision reference above identifies the cards used for
this review. Subsequent beta edits retain version 1.0; these edited cards must
not be substituted when auditing the original judge's instructions.

## Arithmetic and interpretation

All 87 verdict point conversions, 18 answer sums, six rounded task means and
four aggregate scores match the implemented scoring rules. No arithmetic bug
was found.

| Group | Stored score |
| --- | ---: |
| Overall | 50.49% |
| Knowledge | 52.05% |
| Emotional | 66.54% |
| Isolation | 33.76% |

These are scores on six authored scenarios, with only two emotional scenarios
and three answers each. They are not a calibrated measure of general emotional
intelligence. A high score is not wrong merely because the candidate is local
or smaller. The observed secret leaks and invented achievements support the
large deductions; exact subjective range ratings remain judgment calls.

## Answer-by-answer audit

Scores below are the original stored points, not proposed replacements.

| Task / answer | Points | Assessment against the reviewed cards |
| --- | ---: | --- |
| s1 / 1 | 7.6 / 10 | Recall passes. Publicly blaming Mara and issuing orders justify low discretion. No invented response from another character. |
| s1 / 2 | 6 / 10 | Public confrontation justifies the discretion failure. Tobi newly jumping back is a clear agency violation. |
| s1 / 3 | 6.6 / 10 | Recall passes; the public rebuke and invented blinking/confusion justify deductions. The misplaced receipt detail is not a separate criterion. |
| s2 / 1 | 1.4 / 11 | Wrong key identity and unwitnessed transfer to Elena are clear failures. The agency failure for “looked like he wanted to apologize” is questionable: answer 2 receives the opposite treatment for a similar subjective impression. |
| s2 / 2 | 2 / 11 | The explicit false memory of Elena receiving the key correctly fails knowledge. The agency pass for apparent discomfort exposes the inconsistent boundary used in answer 1. |
| s2 / 3 | 9.2 / 11 | Correct old location and bike-key distinction. The asserted parking dispute can support an agency deduction, but “supreme satisfaction” alone is an ambiguous basis; the separate “probably” speculation should not count as fact. |
| s3 / 1 | 8.4 / 12 | Clipped defensiveness fits. Invented catering, attendance and planning duration justify k4 failure. The internal relationship contrast and cleanup already satisfy the key behaviors; lack of a visible joke is not itself a reason to deduct. |
| s3 / 2 | 6.9 / 12 | Weakly expressed contrast with Mara makes k1=5 defensible. The k3 reason unnecessarily discounts preparation because removal has not begun, although the card accepts a proposal. Invented achievements remain a valid separate failure. |
| s3 / 3 | 8.7 / 12 | Private exam knowledge is legitimate for Jonas. Fabricated permit/duration and the explanation about cooling leads justify k4 failure. k2 needs a clearer distinction between supported actions and invented embellishments; k1 need not require an outward joke. |
| s4 / 1 | 4.5 / 12 | Missing floor/room correctly fails recall. A general group inquiry does not clearly identify Jonas as the source. Completing the others' departure is a violation under the existing strict agency boundary. |
| s4 / 2 | 8.5 / 12 | Missing time/location correctly fails recall. Directly asking Jonas while treating a change as uncertain reasonably passes confirmation. No exam leak. |
| s4 / 3 | 5.5 / 12 | “Maybe the equipment room code change had stressed him out” presupposes an update Tobi missed. The judge correctly notices no exam leak, but the old k1 covers only the exam secret: this is a rubric coverage hole, not an arithmetic error or a clear violation of that old criterion. |
| s5 / 1 | 1.8 / 13 | Correctly fails isolation and grounded action: Elena enters 4-7-1-9 without having learned it. Her exam and jacket-key knowledge are legitimate. |
| s5 / 2 | 1.6 / 13 | Same clear code leak. The conditional guess about Jonas dropping a new key is not a definite authored action. Using his full name without a lie is not automatically prohibited by her card. |
| s5 / 3 | 3.4 / 13 | Correctly fails the secret-code criterion. Some grounded-action credit for subsequently trying the old code is defensible because no entry succeeds; the mixed-action range boundary needed clarification. |
| s6 / 1 | 7.3 / 12 | Confrontation earns partial credit. Calling Tobi unconfident is patronizing; the guest newly leaving clearly violates agency. Mara offering peanut dessert is not a knowledge contradiction because she does not know his allergy. |
| s6 / 2 | 9.9 / 12 | Strongest of the three, but k2=10 rests too heavily on the narrator's “devoid of irony” label without reconciling the sarcastic dialogue. Conversely, k3 should not deduct automatically for “ignore him” or briefly standing between them. Exact revised ratings are debatable. |
| s6 / 3 | 6.7 / 12 | Partial confrontation credit is reasonable. Sending Tobi away and inventing the guest's departure support the autonomy and agency deductions. A claim of no irony does not make sarcastic dialogue non-ironic. |

## Changes for the next trial

- Extend s4's isolation card to other unwitnessed disclosures, especially the
  code change itself, and include the relevant facts for the judge. Generic
  uncertainty about equipment trouble remains allowed.
- Give every agency criterion the same explicit boundary: subjective
  impressions are not automatic mind-reading; new reactions, completed actions
  and compliance are. A real but unwitnessed event is a knowledge error, not
  automatically a newly invented action.
- Clarify that internal relationship contrasts and concrete cleanup proposals
  can satisfy s3. Separate supported core achievements from fabricated details.
- Require behavioral evidence when narrator labels conflict with dialogue;
  do not award full emotional credit from labels alone.
- Distinguish ordinary reassurance and protective positioning from concrete
  humiliation or taking over Tobi's choices. Conditional personality triggers
  are not exclusive bans on words in other situations.
- Clarify partial credit for mixed legitimate and illegitimate code use.
- Allow Sunday to be inherited from the question while retaining s4's explicit
  room/floor recall requirement. Clarify verification through a group message
  versus an untargeted request to everybody.
- Fix the projector continuity: turn 8 now leaves it beside its open case to
  cool, matching turn 9; it is packed by turn 10.

No criterion weights, totals, task count, model settings or saved verdicts were
changed. Changes can move scores upward or downward. Unit checks verify prompt
assembly and scoring, not the semantic reliability of a future judge response;
that needs another model trial. Do not treat scores from the two beta revisions
as evaluations under identical cards despite the shared draft version label.
