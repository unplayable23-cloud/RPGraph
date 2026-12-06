/**
 * Preserves RPGraph's native runtime engine protocol (WhatsUp/Social messenger JSON,
 * @action: lookups, and @command: markers) when an imported SillyTavern Prompt Preset
 * replaces the Normal RP slot's writing/style prompt.
 *
 * Without this, activating a SillyTavern preset wipes out the workflow's Normal RP
 * `after` slot where RPGraph defines `whatsUpApp` JSON and `@command:`/`@action:` hooks,
 * causing the model to fall back to fake inline HTML phone mockups instead of real
 * in-world Phone/WhatsUp messages.
 */

/**
 * Every embedded key the RP Output parser accepts. Gating on `whatsUpApp` alone
 * meant a story whose workflow documented only a Fotogram or MatchMe DM got no
 * protocol at all, so those apps silently never received messages.
 */
export const MESSENGER_PAYLOAD_KEYS = [
  'whatsUpApp',
  'fotogramApp',
  'onlyFriendsApp',
  'matchMeApp',
  'aiAssistantChat',
] as const;

function mentionsMessengerPayload(text: string) {
  return MESSENGER_PAYLOAD_KEYS.some((key) => text.includes(`"${key}"`));
}

const NATIVE_PHONE_PRECEDENCE_RULE = [
  '[RPGraph Native Phone & App Protocol — Overrides HTML Phone Mockups]',
  'When a character sends or receives a text message, SMS, WhatsUp message, or social DM, NEVER draw a fake HTML/CSS phone screen, status bar, or chat bubble mockup (no <!-- GFX_START -->, <visuals>, or <div> phone UI).',
  'Always emit the real embedded JSON object specified below so the message actually arrives in the in-world Phone app.',
  'One key per app, same shape for all of them: `whatsUpApp` (WhatsUp), `fotogramApp` (Fotogram DM), `onlyFriendsApp` (OnlyFriends DM), `matchMeApp` (MatchMe DM), `aiAssistantChat` (ChatGPD). Pick the key for the app the message is actually sent on — the example below happens to use whatsUpApp, but only the top-level key changes.',
  // The earlier wording was negative only: "do not draw HTML". A turn that
  // narrated "the phone buzzes, two unread from Shane D." and emitted nothing
  // satisfied it, so the message never reached the Phone app. These three lines
  // make emitting the JSON the obligation, not merely the preferred format.
  'MANDATORY: if any message is sent or arrives during this turn, the JSON object MUST appear in your response. Narrating a buzz, a notification, a preview, a lock-screen glance, or an unread count WITHOUT the matching JSON object is a failed turn — the message does not exist for the player.',
  'Do NOT write the message text as prose. The in-world Phone app renders it. Narrate only the physical cue if you want one (the phone vibrates, the screen lights), then emit the JSON.',
  'PLACEMENT: emit the JSON object as the LAST thing in your response, after all prose. It must sit outside and after any collapsible block (for example a <details> footer such as Internal Thoughts and Position) — never inside one, and never between the prose and a block that follows it.',
].join('\n');

const ACTION_SECTION_START = /^(?:Character information:|Images:)\s*$/;
const ACTION_SECTION_STOP = /^(?:Output format:|Scene Header|The example below uses whatsUpApp|Commands:|Final reminder:|Visual Storytelling|Roleplay Prose|Player Autonomy)/i;

const MESSENGER_SECTION_START = /^The example below uses whatsUpApp\b|^Commands:\s*$/i;
const MESSENGER_SECTION_STOP = /^(?:Visual Storytelling\b|Scene Header Contract\b|Player Autonomy\b|Roleplay Prose\b)/i;

const DIRECTIVE_LINE = /^@(?:action|command):/i;

function extractSection(
  lines: string[],
  startRe: RegExp,
  stopRe: RegExp,
): string {
  const startIdx = lines.findIndex((line) => startRe.test(line.trim()));
  if (startIdx === -1) return '';
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (stopRe.test(lines[i].trim())) {
      endIdx = i;
      break;
    }
  }
  return lines.slice(startIdx, endIdx).join('\n').trim();
}

export function extractWorkflowEngineProtocol(
  workflowBefore: string,
  workflowAfter: string,
): string {
  const combined = [workflowBefore, workflowAfter].filter(Boolean).join('\n\n');
  if (!mentionsMessengerPayload(combined) && !/@(?:action|command):/i.test(combined)) {
    return '';
  }

  const lines = combined.split(/\r?\n/);
  const sections: string[] = [];

  const actionSection = extractSection(lines, ACTION_SECTION_START, ACTION_SECTION_STOP);
  const messengerSection = extractSection(lines, MESSENGER_SECTION_START, MESSENGER_SECTION_STOP);

  if (mentionsMessengerPayload(combined)) {
    sections.push(NATIVE_PHONE_PRECEDENCE_RULE);
  }
  if (actionSection) {
    sections.push(actionSection);
  }
  if (messengerSection) {
    sections.push(messengerSection);
  }

  // Catch any standalone @action: / @command: directives not already covered above
  const assembledSoFar = sections.join('\n\n');
  const missingDirectives = lines
    .map((line) => line.trim())
    .filter((line) => DIRECTIVE_LINE.test(line) && !assembledSoFar.includes(line));
  if (missingDirectives.length > 0) {
    sections.push(missingDirectives.join('\n'));
  }

  return sections.join('\n\n').trim();
}

export function mergePresetWithWorkflowEngineProtocol(params: {
  presetBefore: string;
  presetAfter: string;
  workflowBefore: string;
  workflowAfter: string;
  /**
   * Every app link in the story, e.g. `@whatsup:Full Name`, `@fotogram:handle`.
   * Non-WhatsUp apps address by profile name, not by character name, so the
   * model cannot guess these — without them it can only reach WhatsUp.
   */
  accountLinks?: string[];
}): string {
  const presetCombined = `${params.presetBefore}\n${params.presetAfter}`;
  // Seeded Workflow Normal RP presets (or custom presets that already author RPGraph JSON)
  // already contain the native messenger contract; do not duplicate it.
  if (mentionsMessengerPayload(presetCombined)) {
    return params.presetAfter;
  }

  const protocol = extractWorkflowEngineProtocol(params.workflowBefore, params.workflowAfter);
  if (!protocol) {
    return params.presetAfter;
  }

  const validLinksNote =
    params.accountLinks && params.accountLinks.length > 0 && mentionsMessengerPayload(protocol)
      ? [
          `Valid account links for this story (use these exact strings in "from" and "to"): ${params.accountLinks.join(', ')}`,
          'The prefix selects the app: @whatsup: goes in whatsUpApp, @fotogram: in fotogramApp, @onlyfriends: in onlyFriendsApp, @matchme: in matchMeApp. Never mix a link into a different app\'s key, and never invent a link that is not listed here — an unknown one fails the whole message.',
          'STRANGERS: someone outside the story may text on WhatsUp using a phone number as the identity, for example "from": "@whatsup:+1 330 555 0137". Use this only for a person who is genuinely not in the list above and whose name the player does not yet know; it opens a thread from an unknown number. A name that is not in the list is always an error, never a stranger — never substitute a number for a character you were unsure how to spell.',
        ].join('\n')
      : '';

  return [params.presetAfter.trim(), validLinksNote, protocol].filter(Boolean).join('\n\n');
}
