import { describe, expect, it } from 'vitest';
import {
  extractWorkflowEngineProtocol,
  mergePresetWithWorkflowEngineProtocol,
} from './workflowEngineContract';

const SAMPLE_WORKFLOW_AFTER = `This is the Normal RP prompt. Write the scene in-character.

Scene rules:
Follow the Storybook's tone.

Character information:
Use the action below when a reply needs missing facts.

@action:Ask character information

Images:
React to attached images when relevant.

@action:Get character phone image list

@action:Describe input image (After Reply Action)

Output format:
Write a situation-adaptive RP response.

Scene Header and Environment:
Always start your response with the Scene Header.

The example below uses whatsUpApp (WhatsUp). For a Fotogram, OnlyFriends, or MatchMe DM, replace that top-level key.

{
  "whatsUpApp": [
    {
      "from": "@whatsup:First Person Full Name",
      "to": "@whatsup:Second Person Full Name",
      "message": "opening message"
    }
  ]
}

Commands:
Use only command names explicitly listed in this section.
@command: Bank_transfer
@command: Create_Note

Final reminder: never wrap any part of your output in \`\`\` code fences.

Visual Storytelling (HTML) {{trim}}
<VISUAL_STORYTELLING_CONTRACT>
- In every normal RP response, include one small story-relevant HTML/CSS composition.
</VISUAL_STORYTELLING_CONTRACT>

Roleplay Prose & Dialogue Formatting {{trim}}
<PROSE_FORMATTING_CONTRACT>
Wrap narration in asterisks.
</PROSE_FORMATTING_CONTRACT>`;

describe('workflowEngineContract', () => {
  it('extracts native RPGraph actions, messenger JSON schema, and commands while excluding workflow prose/style rules', () => {
    const protocol = extractWorkflowEngineProtocol('', SAMPLE_WORKFLOW_AFTER);

    expect(protocol).toContain('@action:Ask character information');
    expect(protocol).toContain('@action:Get character phone image list');
    expect(protocol).toContain('@action:Describe input image (After Reply Action)');
    expect(protocol).toContain('"whatsUpApp"');
    expect(protocol).toContain('@command: Bank_transfer');
    expect(protocol).toContain('@command: Create_Note');
    expect(protocol).toContain('Final reminder:');

    // Must explicitly forbid fake HTML phone mockups when native messenger JSON is present
    expect(protocol).toMatch(/never.*html.*phone|do not.*html.*phone/i);

    // Must NOT leak workflow writing/formatting contracts that the user's preset intentionally replaces
    expect(protocol).not.toContain('This is the Normal RP prompt');
    expect(protocol).not.toContain('Scene Header and Environment:');
    expect(protocol).not.toContain('VISUAL_STORYTELLING_CONTRACT');
    expect(protocol).not.toContain('PROSE_FORMATTING_CONTRACT');
  });

  it('returns empty string when the workflow slot contains no native RPGraph engine protocol', () => {
    expect(extractWorkflowEngineProtocol('WORKFLOW_BEFORE', 'WORKFLOW_AFTER')).toBe('');
  });

  it('skips merging when the active preset already defines whatsUpApp (e.g., seeded Workflow Normal RP)', () => {
    const merged = mergePresetWithWorkflowEngineProtocol({
      presetBefore: 'System prompt',
      presetAfter: SAMPLE_WORKFLOW_AFTER,
      workflowBefore: '',
      workflowAfter: SAMPLE_WORKFLOW_AFTER,
    });
    expect(merged).toBe(SAMPLE_WORKFLOW_AFTER);
  });

  it('appends native engine protocol to presetAfter when a SillyTavern preset omits whatsUpApp', () => {
    const merged = mergePresetWithWorkflowEngineProtocol({
      presetBefore: '<sys>FrankenWIRE</sys>',
      presetAfter: '<FINAL_OUTPUT_CONTRACT>Checklist</FINAL_OUTPUT_CONTRACT>',
      workflowBefore: '',
      workflowAfter: SAMPLE_WORKFLOW_AFTER,
    });

    expect(merged).toContain('<FINAL_OUTPUT_CONTRACT>Checklist</FINAL_OUTPUT_CONTRACT>');
    expect(merged).toContain('"whatsUpApp"');
    expect(merged).toContain('@command: Bank_transfer');
    expect(merged).toContain('@action:Ask character information');
    expect(merged).not.toContain('PROSE_FORMATTING_CONTRACT');
  });

  // A turn that narrated "the phone buzzes, two unread from Shane D." and
  // emitted no JSON satisfied the old negative-only wording, so the message
  // never reached the Phone app. The rule has to make emitting it the duty.
  it('obliges the model to emit the JSON whenever a message is narrated', () => {
    const protocol = extractWorkflowEngineProtocol('', SAMPLE_WORKFLOW_AFTER);

    expect(protocol).toContain('MANDATORY');
    expect(protocol).toMatch(/narrating a buzz[\s\S]*without the matching json object is a failed turn/i);
    expect(protocol).toMatch(/do not write the message text as prose/i);
  });

  it('tells the model where to put the JSON relative to a collapsible footer', () => {
    const protocol = extractWorkflowEngineProtocol('', SAMPLE_WORKFLOW_AFTER);

    expect(protocol).toContain('PLACEMENT');
    expect(protocol).toMatch(/last thing in your response/i);
    expect(protocol).toMatch(/<details>/);
    expect(protocol).toMatch(/never inside one/i);
  });

  // Gating on whatsUpApp alone meant a story whose workflow documented only a
  // Fotogram or MatchMe DM got no protocol at all, so those apps never worked.
  it('includes the phone protocol for any messenger app, not just WhatsUp', () => {
    for (const key of ['fotogramApp', 'onlyFriendsApp', 'matchMeApp', 'aiAssistantChat']) {
      const workflow = `Output format:

{
  "${key}": []
}`;
      const protocol = extractWorkflowEngineProtocol('', workflow);
      expect(protocol, key).toContain('MANDATORY');
      expect(protocol, key).toContain('RPGraph Native Phone & App Protocol');
    }
  });

  it('names every app key so the model can pick the right one', () => {
    const protocol = extractWorkflowEngineProtocol('', SAMPLE_WORKFLOW_AFTER);

    for (const key of ['whatsUpApp', 'fotogramApp', 'onlyFriendsApp', 'matchMeApp', 'aiAssistantChat']) {
      expect(protocol, key).toContain(key);
    }
  });

  it('lists links for every app and maps each prefix to its key', () => {
    const merged = mergePresetWithWorkflowEngineProtocol({
      presetBefore: '<sys>FrankenWIRE</sys>',
      presetAfter: 'Checklist',
      workflowBefore: '',
      workflowAfter: SAMPLE_WORKFLOW_AFTER,
      accountLinks: [
        "@whatsup:Randy 'Ren' Martinov",
        '@fotogram:renmart',
        '@onlyfriends:ren_m',
        '@matchme:Ren',
      ],
    });

    expect(merged).toContain('@fotogram:renmart');
    expect(merged).toContain('@onlyfriends:ren_m');
    expect(merged).toContain('@matchme:Ren');
    expect(merged).toMatch(/@fotogram: in fotogramApp/);
    expect(merged).toMatch(/never invent a link that is not listed/i);
  });

  it('skips merging when the preset already defines any messenger key', () => {
    const merged = mergePresetWithWorkflowEngineProtocol({
      presetBefore: 'System prompt',
      presetAfter: '{ "matchMeApp": [] }',
      workflowBefore: '',
      workflowAfter: SAMPLE_WORKFLOW_AFTER,
    });
    expect(merged).toBe('{ "matchMeApp": [] }');
  });

  it('does not add the phone rules when the workflow has no messenger protocol', () => {
    const protocol = extractWorkflowEngineProtocol('', 'Just prose rules.\n@action:Ask character information');

    expect(protocol).toContain('@action:Ask character information');
    expect(protocol).not.toContain('MANDATORY');
    expect(protocol).not.toContain('PLACEMENT');
  });
});
