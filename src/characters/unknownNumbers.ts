/**
 * Lets someone outside the cast text the player — an unknown number.
 *
 * The strict "Unknown WhatsUp recipient" guard stays exactly as it is for
 * NAMES: it is what catches the model mistyping a real character (the
 * `Randy Martinov` vs `Randy 'Ren' Martinov` bug). Only an identity shaped
 * like a phone number is treated as a stranger, so a typo'd name still fails
 * loudly instead of quietly inventing a contact.
 *
 * Nothing else is needed to make the thread appear: once a message commits,
 * `phoneRuntimeCharactersFromMessages` already turns any unrecognised
 * participant into a `temporaryPhone` contact in WhatsUp.
 */

/** At least 7 digits and nothing but number punctuation: "+1 330 555 0137", "330-555-0137". */
const NUMBER_SHAPE = /^\+?\(?[0-9][0-9 ()\-.]{5,}[0-9]$/;

export function isUnknownNumberIdentity(identity: string): boolean {
  const trimmed = identity.trim();
  return NUMBER_SHAPE.test(trimmed) && trimmed.replace(/\D/g, '').length >= 7;
}

/**
 * Canonical form, used for BOTH the display name and the account id.
 *
 * It must round-trip: the resolved account id is fed back through this same
 * resolver on a later pass, so anything that is not itself a valid number
 * identity throws "Unknown WhatsUp recipient" the second time around. A
 * prefixed id like `unknown:13305550142` fails that test; `+13305550142`
 * passes it and resolves to itself.
 */
export function normalizeUnknownNumber(identity: string): string {
  return `+${identity.replace(/\D/g, '')}`;
}

/** Same canonical string, so "+1 330 555 0142" and "+13305550142" are one thread. */
export function unknownNumberAccountId(identity: string): string {
  return normalizeUnknownNumber(identity);
}
