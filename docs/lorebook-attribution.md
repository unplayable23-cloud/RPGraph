# Lorebook Attribution

## SillyTavern World Info

The RPGraph Lorebook's activation semantics follow SillyTavern's World Info
behavior (keyword activation, secondary-keyword logic AND_ANY/AND_ALL/NOT_ANY/
NOT_ALL, constant entries, probability, inclusion groups, recursion with
delay/exclude/prevent, token budgets, character filters, scan-depth, and
insertion positions). These behaviors were reimplemented from the documented
World Info specification (docs.sillytavern.app) for RPGraph's architecture;
no SillyTavern source code is included. SillyTavern World Info JSON and
Character Book V2 files are importable and exportable with round-trip
fidelity for supported fields.

## Summaryception

The Story Memory node's delta-summarization concept (fold only new events
into an existing durable summary, non-destructively, with manual mode
protection) is inspired by Lodactio's Summaryception
(https://github.com/Lodactio/Extension-Summaryception, AGPL-3.0). The RPGraph
implementation is an independent reimplementation of the concept with
original prompt wording and RPGraph-native storage; no Summaryception code
is included.

## CharMemory

The Character Memory node's concept (per-character memory extraction with
relevance-based retrieval at generation time) is inspired by bal-spec's
sillytavern-character-memory (https://github.com/bal-spec/
sillytavern-character-memory), which is distributed WITHOUT a license. No
code was copied from that project; the RPGraph implementation is an
independent reimplementation with original prompt wording, keyword-overlap
retrieval (no vector storage), and RPGraph-native storage.

## Retrieval

Phase 2 character-memory retrieval uses deterministic keyword-overlap
scoring rather than embeddings, so it runs fully offline with no external
services.
