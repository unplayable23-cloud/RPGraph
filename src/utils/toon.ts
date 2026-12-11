import { decode } from '@toon-format/toon';
import { isRecord } from './records';

const FULL_FENCE_PATTERN = /^```[a-z0-9_-]*[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/i;
const EMBEDDED_FENCE_PATTERN = /(?:^|\r?\n)```[a-z0-9_-]*[ \t]*\r?\n([\s\S]*?)\r?\n```(?:\s|$)/i;
const EMPTY_TOON_ARRAY_PATTERN = /^([A-Za-z_][A-Za-z0-9_]*)\[0?\](?:\{[^}]*\})?:?\s*$/;
const TABULAR_HEADER_PATTERN = /^([ \t]*)([A-Za-z_][A-Za-z0-9_]*)\[(\d+)\]\{([^}]*)\}:\s*$/;
const TRAILING_TOON_HEADER_PATTERN = /(?:^|\r?\n)([A-Za-z_][A-Za-z0-9_]*\[\d*\](?:\{[^}]*\})?:[\s\S]*)$/;

export function stripStructuredResponse(text: string) {
  const trimmed = text.trim();
  const fullFenced = trimmed.match(FULL_FENCE_PATTERN);
  if (fullFenced) {
    return fullFenced[1].trim();
  }
  const embeddedFenced = trimmed.match(EMBEDDED_FENCE_PATTERN);
  if (embeddedFenced) {
    return embeddedFenced[1].trim();
  }
  return trimmed;
}

/**
 * Fixes harmless LLM formatting slips in TOON tabular blocks (unindented rows
 * directly under `key[N]{cols}:`, blank lines between rows, or more rows than the
 * declared `[N]`). A count that is too high is kept, so truncated rows still fail.
 */
function normalizeToonTabularBlocks(text: string): string {
  const lines = text.split(/\r?\n/);
  const output: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const headerMatch = line.match(TABULAR_HEADER_PATTERN);
    if (!headerMatch) {
      output.push(line);
      i += 1;
      continue;
    }

    const baseIndent = headerMatch[1];
    const rowIndent = `${baseIndent}  `;
    const colCount = headerMatch[4]
      .split(',')
      .map((col) => col.trim())
      .filter(Boolean).length;

    const headerIndex = output.length;
    const isRow = (text: string) =>
      colCount > 0 && !text.includes(':') && text.split(',').length === colCount;
    let rowCount = 0;
    output.push(line);
    i += 1;

    while (i < lines.length) {
      const candidate = lines[i];
      if (!candidate.trim()) {
        // Peek ahead: drop blank lines only when another tabular row follows.
        let lookahead = i + 1;
        while (lookahead < lines.length && !lines[lookahead].trim()) {
          lookahead += 1;
        }
        const nextLine = lines[lookahead] ?? '';
        const nextLooksIndented = nextLine.startsWith(`${baseIndent} `) || nextLine.startsWith(`${baseIndent}\t`);
        const nextLooksUnindentedRow = !!nextLine.trim() && isRow(nextLine);
        if (nextLooksIndented || nextLooksUnindentedRow) {
          i += 1;
          continue;
        }
        break;
      }

      if (candidate.startsWith(`${baseIndent} `) || candidate.startsWith(`${baseIndent}\t`)) {
        if (isRow(candidate)) rowCount += 1;
        output.push(candidate);
        i += 1;
        continue;
      }

      if (isRow(candidate)) {
        rowCount += 1;
        output.push(`${rowIndent}${candidate.trim()}`);
        i += 1;
        continue;
      }

      break;
    }
    if (rowCount > Number(headerMatch[3])) {
      output[headerIndex] = line.replace(/\[\d+\]/, `[${rowCount}]`);
    }
  }
  return output.join('\n');
}

function decodeToonCandidate(candidate: string) {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith('{')) {
    throw new Error('The model did not return TOON.');
  }
  // A declared-empty TOON array header is an empty array — whether the length is
  // omitted (`name[]{}`) or explicitly zero with declared fields and an optional
  // header colon (`dialogue[0]{quoteId,speakerId}:`).
  const emptyArrayObject = trimmed.match(EMPTY_TOON_ARRAY_PATTERN);
  if (emptyArrayObject) {
    return { [emptyArrayObject[1]]: [] };
  }
  const normalized = normalizeToonTabularBlocks(trimmed);
  const decoded = decode(normalized);
  if (!isRecord(decoded)) {
    throw new Error('The model did not return TOON.');
  }
  return decoded;
}

export function parseToonObject(text: string) {
  const stripped = stripStructuredResponse(text);
  try {
    return decodeToonCandidate(stripped);
  } catch (primaryError) {
    const trailingMatch = stripped.match(TRAILING_TOON_HEADER_PATTERN);
    if (trailingMatch && trailingMatch[1].trim() !== stripped) {
      try {
        return decodeToonCandidate(trailingMatch[1]);
      } catch {
        // Fall through to throw the primary TOON error.
      }
    }
    throw primaryError;
  }
}
