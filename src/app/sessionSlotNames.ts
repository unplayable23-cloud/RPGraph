/**
 * Names for extra RP saves of one walkthrough ("New Save").
 *
 * Slots are numbered siblings of one base name, so pressing New Save twice from
 * `Cast - 2` gives `Cast - 3`, not `Cast - 2 - 2`.
 */

const slotSuffix = /\s*-\s*(\d+)$/;

export function sessionSlotBaseName(name: string) {
  const trimmed = name.trim();
  return trimmed.replace(slotSuffix, '').trim() || trimmed;
}

export function nextSessionSlotName(name: string, existingNames: Iterable<string>) {
  const base = sessionSlotBaseName(name);
  const taken = new Set<string>();
  for (const existing of existingNames) taken.add(existing.trim());
  let slot = 2;
  while (taken.has(`${base} - ${slot}`)) slot += 1;
  return `${base} - ${slot}`;
}
