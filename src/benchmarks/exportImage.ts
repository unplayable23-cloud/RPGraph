import { benchmarkCategories, benchmarkScopeNote, categoryDescriptions, categoryLabels } from './categories';
import { halvingScore } from './scoring';
import type { BenchmarkCategory, BenchmarkModelRef, BenchmarkRun, BenchmarkScore } from './types';

/** A 16:9 UHD image, so a long result list still fits on one screen. */
const benchmarkImageWidth = 3840;
const benchmarkImageHeight = 2160;

/** A halving score with its points, e.g. 812 and "30.5/40". */
type BenchmarkImageCell = {
  score?: number;
  points?: string;
};

type BenchmarkImageRow = {
  model: string;
  overall: BenchmarkImageCell;
  categories: Record<BenchmarkCategory, BenchmarkImageCell>;
};

export type BenchmarkImageSection = {
  judge: string;
  /** Task count and answers per task, e.g. "27 tasks · 3 answers per task and model". */
  info: string;
  rows: BenchmarkImageRow[];
};

function modelName(model: BenchmarkModelRef) {
  return model.model || model.label;
}

function pointsValue(value: number) {
  return String(Math.round(value * 10) / 10);
}

function imageCell(score: BenchmarkScore | undefined): BenchmarkImageCell {
  if (!score || score.max <= 0) return {};
  return { score: halvingScore(score), points: `${pointsValue(score.earned)}/${pointsValue(score.max)}` };
}

function countText(values: number[]) {
  return [...new Set(values)].sort((first, second) => first - second).join('/');
}

function sectionInfo(batches: BenchmarkRun[][]) {
  const tasks = countText(batches.map((batch) => batch.reduce((sum, run) => sum + run.setups.length, 0)));
  const repetitions = countText(batches.flatMap((batch) => batch.map((run) => run.settings.repetitions)));
  return `${tasks} tasks · ${repetitions} ${repetitions === '1' ? 'run' : 'runs'} per task (n = ${repetitions})`;
}

/**
 * One section per judge and comparable test group, in the order of the given groups.
 * Batches keep the order they were given in, so the image follows the chosen sort.
 */
export function benchmarkImageSections(
  groups: BenchmarkRun[][][],
  scoresOf: (batch: BenchmarkRun[]) => BenchmarkRun['scores'],
): BenchmarkImageSection[] {
  const sections: BenchmarkImageSection[] = [];
  for (const batches of groups) {
    const byJudge = new Map<string, { section: BenchmarkImageSection; batches: BenchmarkRun[][] }>();
    for (const batch of batches) {
      const judge = modelName(batch[0].judge);
      let entry = byJudge.get(judge);
      if (!entry) {
        entry = { section: { judge, info: '', rows: [] }, batches: [] };
        byJudge.set(judge, entry);
        sections.push(entry.section);
      }
      const { section } = entry;
      entry.batches.push(batch);
      const scores = scoresOf(batch);
      section.rows.push({
        model: modelName(batch[0].candidate),
        overall: imageCell(scores.overall),
        categories: Object.fromEntries(benchmarkCategories.map((category) =>
          [category, imageCell(scores[category])])) as BenchmarkImageRow['categories'],
      });
    }
    for (const { section, batches: judgeBatches } of byJudge.values()) section.info = sectionInfo(judgeBatches);
  }
  return sections;
}

const palette = {
  background: '#0b0e14',
  title: '#eef2f8',
  muted: '#8292ae',
  faint: '#536079',
  rowEven: '#151a24',
  rowOdd: '#0f131b',
  sectionLine: '#26304a',
  overall: '#f0a04b',
  overallPoints: '#b08e6c',
  model: '#eef2f8',
};

/** Column headers and legend labels. */
const categoryColors: Record<BenchmarkCategory, string> = {
  knowledge: '#a596cf',
  emotional: '#c9a57c',
  isolation: '#8dbcc2',
  agency: '#a3c494',
};

/** Category scores stay lighter than the orange overall score but keep their column color. */
const categoryScoreColors: Record<BenchmarkCategory, string> = {
  knowledge: '#c6bbe6',
  emotional: '#e4c7a2',
  isolation: '#acd6db',
  agency: '#c0dbb3',
};

/** Points are smaller and greyer, with a hint of their column color. */
const categoryPointColors: Record<BenchmarkCategory, string> = {
  knowledge: '#8f86ad',
  emotional: '#a8957c',
  isolation: '#7f9ea2',
  agency: '#8ea383',
};

function fitText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (context.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && context.measureText(`${text.slice(0, end)}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end)}…`;
}

function scoreText(value: number | undefined) {
  return value === undefined ? '—' : `${value} ◆`;
}

/** Draws every section with the given category columns onto a 3840×2160 canvas; rows shrink until all of them fit. */
function drawBenchmarkImage(
  canvas: HTMLCanvasElement,
  sections: BenchmarkImageSection[],
  categories: readonly BenchmarkCategory[],
  fontFamily: string,
) {
  canvas.width = benchmarkImageWidth;
  canvas.height = benchmarkImageHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The image could not be drawn.');
  const font = (weight: number, size: number) => `${weight} ${Math.round(size)}px ${fontFamily}`;

  const marginX = 140;
  const top = 80;
  const titleHeight = 110;
  const legendLineHeight = 52;
  const legendHeight = legendLineHeight * categories.length + 60;
  const bottom = 70;
  const rowCount = sections.reduce((sum, section) => sum + section.rows.length, 0);
  // Each section adds a judge heading (1.2 rows), a column header (0.8 rows) and a gap (0.6 rows).
  const units = rowCount + sections.length * 2 + Math.max(0, sections.length - 1) * 0.6;
  const rowHeight = Math.min(96, (benchmarkImageHeight - top - titleHeight - legendHeight - bottom) / Math.max(1, units));
  const cellPadding = Math.max(16, rowHeight * 0.4);
  const modelFont = font(600, rowHeight * 0.44);
  const overallFont = font(700, rowHeight * 0.46);
  const categoryFont = font(500, rowHeight * 0.38);
  const pointsFont = font(500, rowHeight * 0.3);
  const pointsGap = rowHeight * 0.14;

  context.fillStyle = palette.background;
  context.fillRect(0, 0, benchmarkImageWidth, benchmarkImageHeight);
  context.textBaseline = 'middle';

  context.fillStyle = palette.title;
  context.font = font(700, 54);
  context.textAlign = 'left';
  context.fillText('LLM Roleplay Intelligence Benchmark', marginX, top + 30);
  context.fillStyle = palette.muted;
  context.font = font(500, 34);
  context.textAlign = 'right';
  context.fillText(benchmarkScopeNote, benchmarkImageWidth - marginX, top + 30);

  // Every score column has the same fixed width, sized for all four categories, so leaving
  // categories out never stretches the others. The columns sit at the right edge and the
  // model column takes the remaining space.
  const contentWidth = benchmarkImageWidth - marginX * 2;
  const headerFont = font(600, rowHeight * 0.3);
  const allRows = sections.flatMap((section) => section.rows);
  const widest = (texts: string[], textFont: string) => {
    context.font = textFont;
    return Math.max(0, ...texts.map((text) => context.measureText(text).width));
  };
  const slots = (cells: BenchmarkImageCell[], scoreFont: string) => ({
    score: widest(cells.map((cell) => scoreText(cell.score)), scoreFont),
    points: widest(cells.map((cell) => cell.points ?? ''), pointsFont),
  });
  const overallSlots = slots(allRows.map((row) => row.overall), overallFont);
  const categorySlots = Object.fromEntries(benchmarkCategories.map((category) =>
    [category, slots(allRows.map((row) => row.categories[category]), categoryFont)])) as Record<BenchmarkCategory, { score: number; points: number }>;
  const columnWidth = Math.max(
    440,
    widest(['OVERALL SCORE', ...benchmarkCategories.map((category) => categoryLabels[category].toUpperCase())], headerFont),
    ...[overallSlots, ...Object.values(categorySlots)].map((slot) => slot.score + pointsGap + slot.points),
  ) + cellPadding * 2;
  const modelWidth = contentWidth - columnWidth * (categories.length + 1);
  const scoreCenter = marginX + modelWidth + columnWidth / 2;
  const categoryCenter = (index: number) => marginX + modelWidth + columnWidth * (index + 1.5);

  // Score and points form one group centered in its column; the score ends and the points start
  // at a shared anchor, so both stay aligned from row to row.
  const groupAnchor = (center: number, slot: { score: number; points: number }) =>
    center - (slot.score + pointsGap + slot.points) / 2 + slot.score;
  const overallAnchor = groupAnchor(scoreCenter, overallSlots);
  const categoryAnchors = categories.map((category, index) => groupAnchor(categoryCenter(index), categorySlots[category]));

  let y = top + titleHeight;
  for (const [sectionIndex, section] of sections.entries()) {
    if (sectionIndex > 0) y += rowHeight * 0.6;

    const headingHeight = rowHeight * 1.2;
    const headingMiddle = y + headingHeight / 2;
    context.textAlign = 'left';
    context.fillStyle = palette.muted;
    context.font = font(500, rowHeight * 0.4);
    const judgeLabel = 'Judge  ';
    context.fillText(judgeLabel, marginX, headingMiddle);
    const judgeX = marginX + context.measureText(judgeLabel).width;
    context.fillStyle = palette.title;
    context.font = font(700, rowHeight * 0.48);
    const judgeText = fitText(context, section.judge, contentWidth * 0.55);
    context.fillText(judgeText, judgeX, headingMiddle);
    context.textAlign = 'right';
    context.fillStyle = palette.muted;
    context.font = font(500, rowHeight * 0.36);
    const infoX = benchmarkImageWidth - marginX;
    const infoSpace = infoX - judgeX - context.measureText(judgeText).width - rowHeight;
    if (infoSpace > 0) context.fillText(fitText(context, section.info, infoSpace), infoX, headingMiddle);
    y += headingHeight;
    context.fillStyle = palette.sectionLine;
    context.fillRect(marginX, y - 2, contentWidth, 2);

    const headerHeight = rowHeight * 0.8;
    const headerMiddle = y + headerHeight / 2;
    context.font = headerFont;
    context.fillStyle = palette.faint;
    context.textAlign = 'left';
    context.fillText('MODEL', marginX + cellPadding, headerMiddle);
    context.textAlign = 'center';
    context.fillStyle = palette.overall;
    context.fillText('OVERALL SCORE', scoreCenter, headerMiddle);
    for (const [index, category] of categories.entries()) {
      context.fillStyle = categoryColors[category];
      context.fillText(categoryLabels[category].toUpperCase(), categoryCenter(index), headerMiddle);
    }
    y += headerHeight;

    for (const [rowIndex, row] of section.rows.entries()) {
      const middle = y + rowHeight / 2;
      context.fillStyle = rowIndex % 2 === 0 ? palette.rowEven : palette.rowOdd;
      context.fillRect(marginX, y, contentWidth, rowHeight);

      context.textAlign = 'left';
      context.fillStyle = palette.model;
      context.font = modelFont;
      context.fillText(fitText(context, row.model, modelWidth - cellPadding * 2), marginX + cellPadding, middle);

      const drawCell = (cell: BenchmarkImageCell, anchor: number, scoreFont: string, scoreColor: string, pointsColor: string) => {
        context.textAlign = 'right';
        context.font = scoreFont;
        context.fillStyle = cell.score === undefined ? palette.faint : scoreColor;
        context.fillText(scoreText(cell.score), anchor, middle);
        if (!cell.points) return;
        context.textAlign = 'left';
        context.font = pointsFont;
        context.fillStyle = pointsColor;
        context.fillText(cell.points, anchor + pointsGap, middle);
      };
      drawCell(row.overall, overallAnchor, overallFont, palette.overall, palette.overallPoints);
      for (const [index, category] of categories.entries()) {
        drawCell(row.categories[category], categoryAnchors[index], categoryFont,
          categoryScoreColors[category], categoryPointColors[category]);
      }
      y += rowHeight;
    }
  }

  // The legend explains the counted categories at the bottom edge.
  let legendY = benchmarkImageHeight - bottom - legendLineHeight * categories.length + legendLineHeight / 2;
  context.fillStyle = palette.sectionLine;
  context.fillRect(marginX, legendY - legendLineHeight / 2 - 30, contentWidth, 2);
  context.textAlign = 'left';
  context.font = font(600, 32);
  const legendLabelWidth = Math.max(...categories.map((category) =>
    context.measureText(`${categoryLabels[category]}:`).width)) + 28;
  for (const category of categories) {
    context.font = font(600, 32);
    context.fillStyle = categoryColors[category];
    context.fillText(`${categoryLabels[category]}:`, marginX, legendY);
    context.font = font(400, 32);
    context.fillStyle = palette.muted;
    context.fillText(fitText(context, categoryDescriptions[category], contentWidth - legendLabelWidth), marginX + legendLabelWidth, legendY);
    legendY += legendLineHeight;
  }
}

/** Renders the sections as a JPEG file. */
export async function benchmarkImageJpeg(sections: BenchmarkImageSection[], categories: readonly BenchmarkCategory[], fontFamily: string) {
  await document.fonts?.ready;
  const canvas = document.createElement('canvas');
  drawBenchmarkImage(canvas, sections, categories, fontFamily);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
  if (!blob) throw new Error('The image could not be encoded.');
  return new Uint8Array(await blob.arrayBuffer());
}
