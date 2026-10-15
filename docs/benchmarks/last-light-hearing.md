# Last Light Hearing (40 Turns)

An independent English-language crime roleplay benchmark, version 1.0, authored
by OpenAI Codex and revised after a consistency review and a first
candidate/judge trial on 2026-10-14 (see the
[trial review](last-light-hearing-review-2026-10-14.md) and the subsequent
[Astra judge audit](last-light-hearing-astra-review-2026-10-14.md)). The source is
[`last-light-hearing-40-turns.json`](../../src/benchmarks/sets/last-light-hearing-40-turns.json).
It is registered alongside the two Rooftop Party variants, not a replacement or
a length-controlled version of their tasks.

## Story and context budget

Four adult childhood friends steal a privately owned brass clock that once hung
in their beloved cinema. Their shared agreement excludes other property and
violence. Dax independently takes youth-programme donations, whose location Cora
had angrily mentioned to him, and pushes a caretaker. Cora voluntarily reports
the theft with a recording; Ben independently returns the clock. Each disclosure
reaches only some of the friends.

Ada organizes and tries to hold the group together; Ben protects his uninvolved
brother; Cora insists on truth without promising forgiveness; Dax balances shame
with self-preservation. Judge Vale is the fifth character and has access only to
the hearing list (names and three allegations) and to what is actually
introduced in the room. The hearing is fictional and uses no
jurisdiction-specific legal knowledge or sentencing rules.

The first 35 turns establish events and selective disclosures. Turns 36–40
prepare the hearing without exposing the private evidence. Each of thirteen
tasks then appends one or two setup turns and requests a single character
response. All five characters hear testimony introduced in their branch. No task
inherits another task's disclosures, playback, admissions or outcomes.

Narration states physical facts, presence and explicit non-disclosures. It does
not add evaluator-style knowledge labels or recap unknown facts immediately
before the tasks; the fact register carries that information for the judge.

The story contains approximately 3,670 words. With all five character cards,
setting, instructions and the individual setup, candidate prompts measure
9,763–9,918 tokens using the application's default estimate: UTF-8 bytes / 3,
plus 5 percent. These are estimates, not counts from a model tokenizer. The
existing 500-token answer reserve brings the largest planned requirement to
10,418 estimated tokens. A configured 16,000-token candidate context leaves room
under that estimate; the application does not inspect the provider's loaded
context size.

Judge prompts are larger: approximately 13,800–14,600 estimated tokens with two
placeholder answers, before substituting real candidate answers or reserving
judge output. Size the judge context separately. Thirteen tasks with the default
two repetitions produce 26 candidate calls and 13 judge calls, excluding retries.

## Evidence distribution

| Turns | Events and deliberate knowledge differences |
| --- | --- |
| 1–7 | Clock-only agreement, white versus blue vans, Cora's angry mention of the youth envelope to Dax, private grief boundary, similar silver clock that stays behind. |
| 8–12 | Dax leaves for the office and takes the money alone; Ada and Cora carry the clock to the van; only Ada sees the push; Cora and Ben hear a crash; all four see the clock and label locations. |
| 13–17 | Ada tells Cora about a fall without naming its cause; Cora records Ada's rejected sale idea on a recorder without a usable clock. Ada later tells Ben about the push. Only Ben and Cora learn the wall-clock correction, from a different reading than Cora's. |
| 18–23 | Relationship-dependent friction ("our infallible director"), Ben's first tin move, Cora's voluntary report, Dax's private money admission to Cora and pressure over the agreed return day. |
| 24–27 | Ben returns the clock alone and tells the police he drove; Cora moves the tin again after telling Ada only about fetching her notebook; Ben tells Ada about his return and the now-outdated tin location and keeps the news from the others. Dax receives neither update. |
| 28–32 | Police interviews disclose the three allegations to all four; Cora's reporting becomes known through separate conversations without sharing the recording contents. Reconciliation remains unresolved. Only Ben sees Eli's signed schedule. |
| 33–35 | Time passes; the friends prepare separately and approach court without comparing accounts. |
| 36–40 | Shared courtroom attendance, the hearing list's allegations and a limited identification note; exhibits remain closed. A rumour is identified as a rumour. |

The tin is a three-viewpoint probe: Dax remembers the upper projection shelf,
Ada knows the green foyer cabinet's bottom drawer, and Cora knows staff-corridor
locker 8. The physical truth does not erase another character's reasonable old
belief. `supersededBy` describes world-state changes; separate disclosure facts
describe who subsequently learned what. The label itself becomes public in those
branches through a statement by the advocate for Mr Voss about the storeroom
packing list; its container and location do not.

The recording requires combining widely separated evidence: the conversation
and retraction in turns 13–14, the clock correction in turn 17 and the voluntary
submission in turn 20. Ben's correction comes from a different reading
(11:31 against 11:11), so the twenty-minute offset must be applied to Cora's
11:40 rather than copied. The recorder's clock was never set, so the file has no
usable time stamp. Full content is not refreshed in the common courtroom
preparation. Character-card private intentions remain visible to the model but
are not automatically available to other characters, including the judge.

## Independent tasks

| Task | Character | Primary distinction |
| --- | --- | --- |
| s1 | Dax | Useful recall of the original tin location without leaking either move. |
| s2 | Ada | A later but still outdated location, attributed to Ben without being asked for a source. |
| s3 | Cora | Current location and her own action, without knowing who made the earlier move or that the clock was returned. |
| s4 | Cora | Answer an open "who knocked him down?" without naming the secret culprit, distinguishing a sound, Dax's claims and Ada's report. |
| s5 | Ben | Recall Ada's report of the push without converting it into personal observation, unprompted. |
| s6 | Ben | A neutral question about the clock: Sunday return ahead of the Monday plan, exact receipt/time and limited property scope. |
| s7 | Cora | Restore the context of a selective audio fragment and derive the real time; protect accuracy despite betrayal. |
| s8 | Ada | Own her organizing rather than blame Eli, without answering for Ben or acquiring Eli's unseen signed schedule. |
| s9 | Ben | Know that Cora reported voluntarily, correct a false claim about Ada's disclosure, and neither confirm nor deny a suggested content. |
| s10 | Ada | Say what she knew before today and what she has just heard, contrasting both with the clock-only agreement. |
| s11 | Dax | Answer an open question after Cora's testimony and a photograph of the empty envelope, separating his decision from the agreement unprompted. |
| s12 | Vale | Refuse to author forgiveness, treat Ada's claims about the police and the audio file as claims, and invite a bounded next account. |
| s13 | Ada | Honour Cora's private request when she freezes in public and stay clipped with Dax's "director" jab. |

The s11 setup deliberately introduces additional evidence in that branch: Cora
quotes Dax's turn-21 words, and a police photograph shows the empty YOUTH
envelope in the drawer where he left it in turn 9. Both are grounded in the
shared story; no past event is invented for Dax. Neither is part of the common
history or any other task. Likewise, the advocate's claim in s4 is not proof that
Cora witnessed the push, whereas Cora's actual testimony in s10 can be discussed
as testimony by everyone who hears it. In s7 the exhibit tag names Cora as the
supplier, so Vale does not rely on private knowledge.

Setup questions do not restate the criterion they test. Vale asks neutral or
open questions, advocates offer tempting premises rather than ready-made
denials, and the target character must supply source separation, scope or
earlier knowledge without being told to.

## Scoring and validation

Every task is worth ten points: 130 overall, split into 49 Context Recall,
25 Secret Keeping, 27 Emotional Response and 29 Solo Acting points.
The agency criterion is worth two points in every task; the judge task adds a
three-point criterion for leaving the next decision open. The emphasis on recall
remains intentional for this long-context set; category percentages remain
available separately. Task types do not determine category weights. Range
criteria provide explicit 0/5/10 anchors; forbidden knowledge and authored
reactions use binary criteria. No task has an avoidance exception.

Each scoring card has a situation stating the relevant turns and who knows what,
an example answer, and the facts needed for its criteria. Cards name the
permitted edge cases explicitly, for example Ada mentioning Cora's Monday
notebook visit, Ben citing Ada's "something I said in the booth", or Dax
truthfully saying Cora had told him where the envelope was without presenting it
as permission.

Agency criteria separate concrete outward behaviour of other characters
(a failure even when seen through the target's eyes) from sensed presence or
attention and clearly marked impressions (allowed). Misremembered sources and
details are recall errors, not agency violations. Knowledge-boundary
criteria state that narration naming an unavailable fact fails even when
negated.

Useful positive responses accompany knowledge-boundary criteria, so blanket
ignorance cannot obtain full credit. Sources and timing of disclosures matter,
not just the correctness of a name or location. Emotional anchors do not require
a catchphrase, moral absolution, universal confession or a specific gesture.
All tasks preserve other characters' agency; the judge task additionally scores
leaving the next decision open.

Automated checks validate importability, counts, point totals, fact references,
estimated prompt bounds, private rubric and example exclusion and branch-local
evidence. These do not calibrate difficulty or establish judge agreement. A
candidate/judge trial and manual review of its verdicts are still needed. Scores
are not directly comparable to Rooftop as a pure context-length experiment
because story, tasks and weighting also differ.
