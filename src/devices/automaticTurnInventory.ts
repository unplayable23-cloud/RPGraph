import type { NodeLlmApi } from '../llm/NodeLlmApi';
import {
  applyDeviceTransition,
  beginTurnInventory,
  formatCharacterDevicesForPrompt,
  getWalletCashTotal,
  revertTurnInventory,
  hasSufficientCash,
  resolveDeviceAccess,
  resolveWalletAccess,
  type CharacterDevices,
  type DeviceKind,
  type DisplayCondition,
  type ItemKind,
} from './deviceInventory';
import { applyLaptopStoryEvent, type LaptopStoryEvent } from './laptopData';

export interface ProposedInventoryEvent {
  type:
    | 'acquire-item'
    | 'drop-item'
    | 'consume-item'
    | 'receive-cash'
    | 'spend-cash'
    | 'add-card'
    | 'remove-card'
    | 'lose-wallet'
    | 'recover-wallet'
    | 'acquire-device'
    | 'damage-device'
    | 'repair-device'
    | 'set-whereabouts'
    | 'unlock-nightshift'
    | LaptopStoryEvent['type'];
  name?: string;
  /** Laptop events: sender/handle, subject, text, forum board, thread or file title, secret vault document. */
  from?: string;
  subject?: string;
  body?: string;
  board?: string;
  title?: string;
  vault?: boolean;
  kind?: ItemKind;
  quantity?: number;
  amount?: number;
  currency?: string;
  reason?: string;
  cardName?: string;
  cardKind?: 'debit' | 'credit' | 'id' | 'membership' | 'business' | 'transit' | 'other';
  device?: DeviceKind;
  condition?: DisplayCondition;
  whereabouts?: string;
  tags?: string[];
  confidence?: 'high' | 'medium';
  source?: 'llm' | 'heuristic';
}

export interface TurnInventoryContext {
  turnId: string;
  outputText: string;
  inputText?: string;
  characterId: string;
  characterName: string;
  currentDev: CharacterDevices;
  /** Latest state, read after the model answers so edits made meanwhile are kept. Defaults to currentDev. */
  getCurrentDev?: () => CharacterDevices;
  nodeLlm?: NodeLlmApi;
  connectionId?: string;
  notifySystem?: (level: 'info' | 'warning' | 'error', text: string) => void;
}

const NON_NAME_SENTENCE_STARTERS = new Set([
  'the', 'he', 'she', 'they', 'his', 'her', 'their', 'you', 'your', 'then',
  'when', 'while', 'after', 'before', 'inside', 'outside', 'under', 'over',
  'beside', 'behind', 'finally', 'slowly', 'quickly', 'quietly', 'carefully',
  'now', 'here', 'there', 'one', 'two', 'both', 'still', 'just', 'even',
]);

function isActionByOtherNamedCharacter(
  text: string,
  matchIndex: number,
  characterName?: string,
): boolean {
  if (!characterName || !characterName.trim()) return false;
  const targetTokens = new Set(
    characterName
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2),
  );
  if (targetTokens.size === 0) return false;

  const lookbackStart = Math.max(0, matchIndex - 50);
  const lookback = text.slice(lookbackStart, matchIndex);
  // Only inspect the current clause/sentence since the last boundary
  const clause = lookback.split(/[.!?\n"—*]/).pop() ?? lookback;
  const properWords = clause.match(/\b[A-Z][a-z]{2,20}\b/g) ?? [];
  const otherNames = properWords.filter((word) => {
    const lower = word.toLowerCase();
    return !NON_NAME_SENTENCE_STARTERS.has(lower) && !targetTokens.has(lower);
  });
  const mentionsTarget = properWords.some((word) => targetTokens.has(word.toLowerCase()));
  return otherNames.length > 0 && !mentionsTarget;
}

/**
 * Deterministic pattern extractor for clearly established narrative actions.
 * Fast, reliable, and does not require an active LLM connection.
 */
export function extractProposedEventsHeuristic(
  text: string,
  characterName?: string,
): ProposedInventoryEvent[] {
  const events: ProposedInventoryEvent[] = [];
  if (!text.trim()) return events;

  // 1. Physical Cash: Spending & Payments
  // Patterns like: "paid $50 in cash", "pays 20 dollars for the coffee", "hands over $15 cash"
  const spendRegex = /(?:paid|pays|paying|handed over|hands over|spent|spends|forked over|forks over)\s+(?:\$|£|€)?\s*([0-9]+(?:[.,][0-9]{1,2})?)\s*(?:dollars|bucks|cash|USD|EUR|GBP|IDR|rupiah)?\s*(?:for|on|to)?\s*([^.,\n"()]{0,40})/gi;
  let match: RegExpExecArray | null;
  while ((match = spendRegex.exec(text)) !== null) {
    const rawAmount = parseFloat(match[1].replace(',', '.'));
    if (!Number.isNaN(rawAmount) && rawAmount > 0) {
      let currency = 'USD';
      if (/IDR|rupiah/i.test(match[0])) currency = 'IDR';
      else if (/EUR|€/i.test(match[0])) currency = 'EUR';
      else if (/GBP|£/i.test(match[0])) currency = 'GBP';

      const reason = match[2]?.trim() || 'purchase';
      // Avoid false positive on digital bank transfers or card mentions
      if (!/bank transfer|credit card|online transfer|fotogram|whatsup/i.test(match[0])) {
        events.push({
          type: 'spend-cash',
          amount: rawAmount,
          currency,
          reason,
        });
      }
    }
  }

  // 2. Physical Cash: Receiving Cash
  // Patterns like: "received $200 in cash", "handed him $50", "finds a 20-dollar bill"
  const receiveRegex = /(?:received|receives|handed (?:her|him|them|me|us)|given|earned|collected|pocketed)\s+(?:\$|£|€)?\s*([0-9]+(?:[.,][0-9]{1,2})?)\s*(?:in\s+)?(?:dollars|bucks|cash|USD|EUR|GBP|IDR|rupiah)/gi;
  while ((match = receiveRegex.exec(text)) !== null) {
    const rawAmount = parseFloat(match[1].replace(',', '.'));
    if (!Number.isNaN(rawAmount) && rawAmount > 0) {
      let currency = 'USD';
      if (/IDR|rupiah/i.test(match[0])) currency = 'IDR';
      else if (/EUR|€/i.test(match[0])) currency = 'EUR';
      else if (/GBP|£/i.test(match[0])) currency = 'GBP';

      events.push({
        type: 'receive-cash',
        amount: rawAmount,
        currency,
        reason: 'cash received',
      });
    }
  }

  // 3. Picking up / Acquiring concrete items
  // Patterns: "picked up the brass key", "picks up an envelope", "takes the keycard", "grabs her keys"
  // "takes the" / "took the" are deliberately absent. They carry no sense of
  // acquiring anything — "takes the stairs", "takes the blame", "takes the
  // hint", "took the call" — and they produced the "Paper with both hands"
  // entry in bug §20⑬. This runs only when the model could not answer at all,
  // so missing a pickup is much cheaper than inventing one: a wrong item is
  // fed back into the next prompt and becomes a story fact.
  const pickupRegex =
    /(?:picked up|picks up|pocketed|pockets|grabbed the|grabs the)\s+(?:the\s+|a\s+|an\s+)?([a-z0-9\s-]{2,30}?)(?:\s+(?:from|off|and|in|into|onto|with|by|to|for|at|on|under|over|between|through|across|toward|towards|against|behind|beside|near|before|after|while|as|without)\b|[.,;!?—"\n*]|$)/gi;
  while ((match = pickupRegex.exec(text)) !== null) {
    if (isActionByOtherNamedCharacter(text, match.index, characterName)) {
      continue;
    }
    const rawItem = match[1]
      ?.replace(/\s+(?:with|from|off|in|into|onto|by|to|for|at|on|under|over|as|while|and)\b.*$/i, '')
      .trim()
      .toLowerCase();
    if (
      rawItem &&
      rawItem.split(/\s+/).length <= 4 &&
      !/\b(?:phone|laptop|wallet|time|breath|step|seat|sip|bite|moment|look|call|photo|hand|hands|finger|fingers|arm|arms|eye|eyes|head|face|chair|desk|table|door|wall|floor|ground|window)\b/i.test(
        rawItem,
      )
    ) {
      let kind: ItemKind = 'other';
      if (/key|card|badge|pass|id/i.test(rawItem)) kind = 'tool';
      if (/envelope|letter|note|document|file|paper|map/i.test(rawItem)) kind = 'document';
      if (/pill|drink|water|coffee|snack|food/i.test(rawItem)) kind = 'consumable';
      if (/photo|locket|ring|gift/i.test(rawItem)) kind = 'keepsake';

      const capitalized = rawItem.charAt(0).toUpperCase() + rawItem.slice(1);
      // Avoid duplicate item acquisitions in the same turn
      if (!events.some((e) => e.type === 'acquire-item' && e.name?.toLowerCase() === rawItem)) {
        events.push({
          type: 'acquire-item',
          name: capitalized,
          kind,
          quantity: 1,
        });
      }
    }
  }

  // 4. Phone Screen Damage
  // Patterns: "cracked her phone screen", "dropped the phone, shattering the glass", "scratched screen"
  if (/(?:dropped|slammed|smashed).*(?:phone).*(?:crack|shatter|broke)/i.test(text) ||
      /(?:phone screen|screen of the phone).*(?:cracked|shattered|broken|fractured)/i.test(text)) {
    const isShattered = /shatter/i.test(text);
    events.push({
      type: 'damage-device',
      device: 'phone',
      condition: isShattered ? 'shattered' : 'cracked',
    });
  } else if (/scratched (?:the |her |his )?phone screen/i.test(text)) {
    events.push({
      type: 'damage-device',
      device: 'phone',
      condition: 'scratched',
    });
  }

  // 5. Phone or Laptop Repair
  if (/(?:repaired|fixed|replaced)\s+(?:the |her |his )?(?:phone|laptop)\s+(?:screen|display)/i.test(text) ||
      /(?:screen|display)\s+(?:repair|replacement)\s+is (?:complete|done|finished)/i.test(text)) {
    const devKind: DeviceKind = /laptop/i.test(text) ? 'laptop' : 'phone';
    events.push({
      type: 'repair-device',
      device: devKind,
    });
  }

  // 6. Losing or Finding the Wallet
  if (/(?:lost|dropped|misplaced|can't find|cannot find)\s+(?:her|his|their|the)\s+wallet/i.test(text)) {
    events.push({ type: 'lose-wallet' });
  } else if (/(?:found|recovered|retrieved|got back)\s+(?:her|his|their|the)\s+wallet/i.test(text)) {
    events.push({ type: 'recover-wallet' });
  }

  // 7. Acquiring a Laptop
  if (/(?:bought|purchased|received|acquired|unboxed)\s+(?:a|the|her|his|new)\s+laptop/i.test(text)) {
    events.push({
      type: 'acquire-device',
      device: 'laptop',
      name: 'Laptop',
    });
  }

  // 8. Nightshift invitation code or redemption
  if (/(?:nightshift|nullsignal).*(?:invite|invitation|code|key|voucher).*(?:redeemed|entered|unlocked)/i.test(text) ||
      /(?:unlocked|accessed)\s+nightshift\s+os/i.test(text)) {
    events.push({
      type: 'unlock-nightshift',
      reason: 'Redeemed invite in story event',
    });
  }

  return events.map((event) => ({
    ...event,
    source: event.source ?? 'heuristic',
    confidence:
      event.confidence ??
      (event.type === 'damage-device' || event.type === 'repair-device' || event.type === 'unlock-nightshift'
        ? 'high'
        : 'medium'),
  }));
}

/**
 * Structured LLM prompt for extracting concrete roleplay physical events.
 */
function buildTurnExtractionPrompt(
  characterName: string,
  outputText: string,
  inputText: string | undefined,
  currentDev: CharacterDevices,
): string {
  const current = formatCharacterDevicesForPrompt(characterName, currentDev);
  return `You are an RP state analysis engine. Identify ONLY concrete, firmly established physical inventory/cash/device events that ACTUALLY occurred in this turn for "${characterName}".

Current state before this turn:
${current || '(nothing tracked yet)'}

Turn text:
${inputText ? `Player/User: ${inputText}\n` : ''}
Story response:
${outputText}

Instructions:
- Only report events that explicitly occurred (items actually picked up/bought/consumed/lost, physical cash actually received or spent, devices damaged or repaired).
- DO NOT invent or fabricate events. Mentions, thoughts, future plans, or possibilities are NOT events.
- Physical cash payments/receipts are separate from digital banking transfers.
- For consume-item and drop-item, use the exact item name from the current state.
- drop-item means the item is put down or left behind; consume-item means it is used up or given away.
- Return ONLY valid JSON in this format:
{
  "events": [
    {
      "type": "spend-cash" | "receive-cash" | "acquire-item" | "consume-item" | "drop-item" | "add-card" | "remove-card" | "lose-wallet" | "recover-wallet" | "acquire-device" | "damage-device" | "repair-device" | "set-whereabouts" | "unlock-nightshift",
      "amount": 25,
      "currency": "USD",
      "reason": "meal",
      "name": "Item name",
      "quantity": 1,
      "kind": "tool" | "document" | "credential" | "consumable" | "keepsake" | "other",
      "cardName": "Card name (add-card / remove-card)",
      "cardKind": "debit" | "credit" | "id" | "membership" | "business" | "transit" | "other",
      "whereabouts": "Place the character is now at (set-whereabouts)",
      "device": "phone" | "laptop",
      "condition": "cracked" | "scratched" | "shattered"
    }
  ]
}${currentDev.devices.laptop.ownership !== 'none' ? `
Laptop events (only when the story says something arrives on or is saved to ${characterName}'s laptop):
- {"type": "laptop-mail", "from": "...", "subject": "...", "body": "..."} an email arrives
- {"type": "laptop-file", "title": "file name", "body": "contents"} a file is downloaded or saved${currentDev.nightshift.unlocked ? `
- {"type": "nightshift-dm", "from": "handle", "body": "..."} a NullSignal message arrives on Nightshift
- {"type": "nightshift-post", "board": "...", "title": "thread title", "author": "handle", "body": "..."} someone posts on a Nightshift forum
- {"type": "nightshift-archive", "title": "...", "body": "...", "vault": false} a document appears in the Nightshift archive (vault true = secret Vault room)
- {"type": "ghost-coin", "amount": 50, "reason": "memo"} ghost-coin received (negative amount = paid out)` : ''}` : ''}
If no physical inventory/cash/device events occurred, return: {"events": []}`;
}

/**
 * The item an event names: an exact name match first, reachable items (carried or
 * in a carried bag) before ones left elsewhere, and a partial match only as a last resort.
 */
function findNamedItem(dev: CharacterDevices, rawName: string) {
  const name = rawName.trim().toLowerCase();
  if (!name) return undefined;
  const reachable = (item: CharacterDevices['items'][number]) =>
    item.location.type === 'carried' ||
    (item.location.type === 'container' &&
      dev.containers.some((bag) => bag.carried && item.location.type === 'container' && bag.id === item.location.containerId));
  const exact = dev.items.filter((item) => item.name.toLowerCase() === name);
  const partial = dev.items.filter((item) => item.name.toLowerCase().includes(name) || name.includes(item.name.toLowerCase()));
  return exact.find(reachable) ?? exact[0] ?? partial.find(reachable);
}

/**
 * Validate and apply proposed events to character devices state.
 * Implements all application-level safety checks:
 * - Rejects negative cash balances
 * - Rejects spending when wallet is lost or inaccessible
 * - Rejects damage to anything other than phone and laptop
 * - Prevents duplicate applications via idempotency turnId tracking
 */
export function validateAndApplyTurnEvents(
  initialDev: CharacterDevices,
  turnId: string,
  proposedEvents: ProposedInventoryEvent[],
  onLog?: (msg: string) => void,
): CharacterDevices {
  // 1. Idempotency check: if this turn was already applied, do nothing.
  if (turnId && initialDev.appliedTurnIds?.includes(turnId)) {
    return initialDev;
  }

  let currentDev = initialDev;

  const annotateLastLog = (
    prevState: CharacterDevices,
    nextState: CharacterDevices,
    event: ProposedInventoryEvent,
  ): CharacterDevices => {
    // Only stamp an entry this event wrote, never an older unrelated one.
    if (nextState.log.length === 0 || nextState.log[nextState.log.length - 1] === prevState.log[prevState.log.length - 1]) return nextState;
    const lastIdx = nextState.log.length - 1;
    const lastEntry = nextState.log[lastIdx];
    const updatedEntry = {
      ...lastEntry,
      confidence: event.confidence ?? (event.source === 'llm' ? 'high' : 'medium'),
      source: event.source ?? 'heuristic',
    };
    const nextLog = [...nextState.log];
    nextLog[lastIdx] = updatedEntry;
    return { ...nextState, log: nextLog };
  };

  for (const event of proposedEvents) {
    const beforeEventDev = currentDev;
    switch (event.type) {
      case 'spend-cash': {
        const amount = typeof event.amount === 'number' ? Math.max(0, event.amount) : 0;
        if (amount <= 0) break;
        const currency = event.currency?.trim().toUpperCase() || 'USD';

        // Check wallet accessibility
        const walletAccess = resolveWalletAccess(currentDev);
        if (!walletAccess.ok) {
          onLog?.(`Rejected spending ${amount} ${currency}: ${walletAccess.reason}`);
          break;
        }

        // Check sufficient cash
        if (!hasSufficientCash(currentDev.wallet, currency, amount)) {
          const have = getWalletCashTotal(currentDev.wallet, currency);
          onLog?.(`Rejected spending ${amount} ${currency}: character only has ${have} ${currency} physical cash.`);
          break;
        }

        const res = applyDeviceTransition(currentDev, {
          type: 'spend-cash',
          currency,
          amount,
          reason: event.reason,
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'receive-cash': {
        const amount = typeof event.amount === 'number' ? Math.max(0, event.amount) : 0;
        if (amount <= 0) break;
        const currency = event.currency?.trim().toUpperCase() || 'USD';

        const res = applyDeviceTransition(currentDev, {
          type: 'receive-cash',
          currency,
          amount,
          source: event.reason,
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'acquire-item': {
        const name = event.name?.trim();
        if (!name) break;
        // add-item stacks onto a carried item of the same name.
        const res = applyDeviceTransition(currentDev, {
          type: 'add-item',
          name,
          kind: event.kind || 'other',
          quantity: event.quantity ?? 1,
          notes: event.reason,
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'consume-item': {
        const found = findNamedItem(currentDev, event.name ?? '');
        if (!found) {
          onLog?.(`Inventory: “${event.name ?? ''}” was used up in the story but is not in the inventory.`);
          break;
        }
        const res = applyDeviceTransition(currentDev, {
          type: 'consume-item',
          itemId: found.id,
          quantity: event.quantity ?? 1,
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'drop-item': {
        const found = findNamedItem(currentDev, event.name ?? '');
        if (!found) break;
        const res = applyDeviceTransition(currentDev, { type: 'drop-item', itemId: found.id });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'remove-card': {
        const cardName = (event.cardName ?? event.name ?? '').trim().toLowerCase();
        if (!cardName) break;
        const cards = currentDev.wallet.cards;
        const card = cards.find((c) => c.name.toLowerCase() === cardName) ?? cards.find((c) => c.name.toLowerCase().includes(cardName));
        if (!card) break;
        const res = applyDeviceTransition(currentDev, { type: 'remove-wallet-card', cardId: card.id });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'set-whereabouts': {
        const label = (event.whereabouts ?? event.name ?? '').trim();
        if (!label) break;
        // A known place keeps "you are here" and dropping items working; otherwise just the label.
        const place = currentDev.places.find((p) => p.name.toLowerCase() === label.toLowerCase());
        const res = applyDeviceTransition(currentDev, { type: 'set-whereabouts', placeId: place?.id ?? null, label });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'lose-wallet': {
        const res = applyDeviceTransition(currentDev, {
          type: 'set-wallet-possession',
          possession: 'lost',
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'recover-wallet': {
        const res = applyDeviceTransition(currentDev, {
          type: 'set-wallet-possession',
          possession: 'carried',
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'damage-device': {
        // DAMAGE RESTRICTION: Only phone and laptop can be damaged.
        if (event.device !== 'phone' && event.device !== 'laptop') {
          break;
        }
        const condition = event.condition || 'cracked';
        const res = applyDeviceTransition(currentDev, {
          type: 'set-device-display',
          device: event.device,
          display: condition,
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'repair-device': {
        if (event.device !== 'phone' && event.device !== 'laptop') break;
        const res = applyDeviceTransition(currentDev, {
          type: 'repair-device',
          device: event.device,
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'acquire-device': {
        if (event.device !== 'laptop' && event.device !== 'phone') break;
        const res = applyDeviceTransition(currentDev, {
          type: 'acquire-device',
          device: event.device,
          label: event.name,
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'add-card': {
        const cardName = event.cardName?.trim() || event.name?.trim();
        if (!cardName) break;
        const res = applyDeviceTransition(currentDev, {
          type: 'add-wallet-card',
          card: {
            name: cardName,
            kind: event.cardKind || 'other',
            notes: event.reason,
          },
        });
        if (!res.error) currentDev = res.state;
        break;
      }

      case 'laptop-mail':
      case 'laptop-file':
      case 'nightshift-dm':
      case 'nightshift-post':
      case 'nightshift-archive':
      case 'ghost-coin': {
        if (currentDev.devices.laptop.ownership === 'none') break;
        if (event.type !== 'laptop-mail' && event.type !== 'laptop-file' && !currentDev.nightshift.unlocked) break;
        const text = (value: unknown) => (typeof value === 'string' ? value : '');
        const laptopEvent: LaptopStoryEvent =
          event.type === 'laptop-mail' ? { type: event.type, from: text(event.from), subject: text(event.subject), body: text(event.body) }
          : event.type === 'laptop-file' ? { type: event.type, title: text(event.title) || text(event.name), body: text(event.body) }
          : event.type === 'nightshift-dm' ? { type: event.type, from: text(event.from), body: text(event.body) }
          : event.type === 'nightshift-post' ? { type: event.type, board: text(event.board), title: text(event.title), author: text(event.from) || text((event as { author?: unknown }).author), body: text(event.body) }
          : event.type === 'nightshift-archive' ? { type: event.type, title: text(event.title), body: text(event.body), vault: event.vault === true }
          : { type: event.type, amount: typeof event.amount === 'number' ? event.amount : 0, memo: text(event.reason) };
        const laptopApps = applyLaptopStoryEvent(currentDev.laptopApps, laptopEvent, turnId);
        if (laptopApps !== currentDev.laptopApps) currentDev = { ...currentDev, laptopApps };
        break;
      }

      case 'unlock-nightshift': {
        const laptopAccess = resolveDeviceAccess(currentDev, 'laptop');
        if (laptopAccess.ok && !currentDev.nightshift.unlocked) {
          const res = applyDeviceTransition(currentDev, {
            type: 'grant-nightshift',
            reason: event.reason || 'Story turn unlock event',
          });
          if (!res.error) currentDev = res.state;
        }
        break;
      }
    }
    currentDev = annotateLastLog(beforeEventDev, currentDev, event);
  }

  // 6. Record turn ID for idempotency
  if (turnId) {
    const turnRes = applyDeviceTransition(currentDev, {
      type: 'record-turn-id',
      turnId,
    });
    if (!turnRes.error) currentDev = turnRes.state;
  }

  return currentDev;
}

/**
 * Main entry point: process a completed RP turn for automatic inventory updates.
 */
export async function processTurnForInventory(ctx: TurnInventoryContext): Promise<CharacterDevices> {
  const { turnId, outputText, inputText, characterName, nodeLlm, connectionId, notifySystem } = ctx;
  // A turn id seen before means the turn was regenerated: undo what the old reply did first.
  const promptDev = turnId ? revertTurnInventory(ctx.currentDev, turnId) : ctx.currentDev;

  let proposed: ProposedInventoryEvent[] = [];
  // Zero events is also the right answer for a turn with no physical action, so
  // "the model returned nothing" must not look like "the model failed". Only a
  // real failure may hand the turn to the heuristic.
  let extractionSucceeded = false;

  // Attempt structured LLM extraction if LLM is provided and connection exists
  if (nodeLlm && connectionId) {
    try {
      const prompt = buildTurnExtractionPrompt(characterName, outputText, inputText, promptDev);
      const completion = await nodeLlm.complete({
        connectionId,
        nodeId: 'inventory-auto-extractor',
        label: 'Auto Inventory Extraction',
        prompt,
        fastTask: true,
      });

      const text = completion.text.trim();
      const jsonStart = text.indexOf('{');
      const jsonEnd = text.lastIndexOf('}');
      if (jsonStart >= 0 && jsonEnd > jsonStart) {
        const parsed = JSON.parse(text.slice(jsonStart, jsonEnd + 1)) as { events?: ProposedInventoryEvent[] };
        if (Array.isArray(parsed.events)) {
          proposed = parsed.events.map((ev) => ({
            ...ev,
            source: 'llm',
            confidence: ev.confidence === 'medium' ? 'medium' : 'high',
          }));
          extractionSucceeded = true;
        }
      }
      if (!extractionSucceeded) {
        notifySystem?.('warning', 'Inventory extraction returned no readable JSON; falling back to text matching.');
      }
    } catch (error) {
      // Swallowing this made a broken provider look exactly like a quiet turn,
      // which is what made the Turn-6 inventory bug so hard to track down.
      notifySystem?.(
        'warning',
        `Inventory extraction failed (${error instanceof Error ? error.message : String(error)}); falling back to text matching.`,
      );
    }
  }

  // Only guess from the prose when the model could not answer at all.
  if (!extractionSucceeded) {
    proposed = extractProposedEventsHeuristic(outputText, characterName);
  }

  const latest = ctx.getCurrentDev?.() ?? ctx.currentDev;
  const currentDev = turnId ? revertTurnInventory(latest, turnId) : latest;
  if (proposed.length === 0) {
    // Record turn as processed even if no physical events happened
    if (turnId) {
      return applyDeviceTransition(currentDev, { type: 'record-turn-id', turnId }).state;
    }
    return currentDev;
  }

  // Inventory is injected into the next prompt (§11), so anything applied here
  // becomes a story fact before the player can judge it. Only confident events
  // earn that; the rest are reported so they can be added by hand if real.
  const confident = proposed.filter((event) => event.confidence !== 'medium');
  const held = proposed.filter((event) => event.confidence === 'medium');

  if (held.length > 0) {
    const describe = (event: ProposedInventoryEvent) =>
      event.name ?? event.device ?? event.type;
    notifySystem?.(
      'warning',
      `Inventory: held ${held.length} uncertain change${held.length === 1 ? '' : 's'} (${held.map(describe).join(', ')}). Add by hand in the Inventory panel if correct.`,
    );
  }

  if (confident.length === 0) {
    return turnId
      ? applyDeviceTransition(currentDev, { type: 'record-turn-id', turnId }).state
      : currentDev;
  }

  const startDev = turnId ? beginTurnInventory(currentDev, turnId) : currentDev;
  const updatedDev = validateAndApplyTurnEvents(startDev, turnId, confident, (msg) => {
    notifySystem?.('warning', msg);
  });

  return updatedDev;
}
