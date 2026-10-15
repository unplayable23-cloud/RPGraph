import rooftopParty from './sets/rooftop-party-10-turns.json';
import rooftopPartyLong from './sets/rooftop-party-20-turns.json';
import lastLightHearing from './sets/last-light-hearing-40-turns.json';
import { parseBenchmarkSet } from './validation';
import type { BenchmarkSet } from './types';

/** Shipped sets are fixed so that every candidate is tested on identical data. */
export const builtInBenchmarkSets: BenchmarkSet[] = [
  parseBenchmarkSet(rooftopParty),
  parseBenchmarkSet(rooftopPartyLong),
  parseBenchmarkSet(lastLightHearing),
];
