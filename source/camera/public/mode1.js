import { densityRamp, fitRect, rgbaToASCII } from './legacy.js';

const foreground = '#e3f4e8';
const background = '#080d12';
const family = 'TASL Noto Mono';
let fontReady;

export function loadFont() {
  if (!fontReady) {
    const face = new FontFace(family, 'url("' + new URL('./fonts/mode1.otf', import.meta.url) + '")');
    (globalThis.document?.fonts ?? globalThis.fonts).add(face);
    fontReady = face.load().catch(error => { fontReady = undefined; throw error; });
  }
  return fontReady;
}

// Same integer grids as the Player's 3:4 and 4:3 presets, portrait px mode,
// and 16:9 landscape solver. Other landscape ratios use the same score.
export function gridFor(pixelWidth, pixelHeight, px) {
  if (!Number.isInteger(px) || px < 16 || px > 256) throw Error('文字サイズが範囲外です');
  if (!(pixelWidth > 0 && pixelHeight > 0)) throw Error('映像の準備中です');
  const aspect = pixelWidth / pixelHeight;
  if (pixelWidth * 4 === pixelHeight * 3 || pixelWidth * 3 === pixelHeight * 4) {
    const portrait = aspect < 1;
    const unitWidth = portrait ? 3 : 8;
    const unitHeight = portrait ? 2 : 3;
    const target = (portrait ? 1080 : 1440) / (px * .6);
    const maximum = Math.min(Math.floor(160 / unitWidth), Math.floor(100 / unitHeight));
    const minimum = Math.max(Math.ceil(4 / unitWidth), Math.ceil(4 / unitHeight));
    const multiple = Math.max(minimum, Math.min(maximum, Math.round(target / unitWidth)));
    return { columns: unitWidth * multiple, rows: unitHeight * multiple };
  }
  if (aspect <= 1) {
    const referenceWidth = Math.min(1080, Math.round(1920 * aspect));
    let columns = Math.max(4, Math.min(160, Math.round(referenceWidth / (px * .6))));
    let rows = Math.round(columns * .5 / aspect);
    if (rows > 100) { rows = 100; columns = Math.round(rows * aspect / .5); }
    return { columns: Math.max(1, columns), rows: Math.max(1, rows) };
  }
  const target = Math.min(160, Math.min(1920, 1080 * aspect) / (px * .6));
  let bestScore = Infinity;
  let best;
  for (let columns = 4; columns <= 160; columns++) {
    const rows = Math.round(columns * .5 / aspect);
    if (rows < 4 || rows > 100) continue;
    const score = 40 * Math.abs((columns * .5 / rows) / aspect - 1) + Math.abs(columns / target - 1);
    if (score < bestScore) { bestScore = score; best = { columns, rows }; }
  }
  if (!best) throw Error('このカメラの縦横比には対応していません');
  return best;
}

function paint(context, lines, cellWidth, cellHeight, left, top) {
  const { width, height } = context.canvas;
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = foreground;
  context.font = (cellHeight * 20 / 24) + 'px "' + family + '"';
  context.textBaseline = 'top';
  for (let row = 0; row < lines.length; row++) {
    for (let column = 0; column < lines[row].length; column++) {
      context.fillText(lines[row][column], left + column * cellWidth, top + row * cellHeight, cellWidth);
    }
  }
}

export function calibrate() {
  const canvas = document.createElement('canvas');
  canvas.width = 12;
  canvas.height = 24;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return densityRamp(char => {
    paint(context, [char], 12, 24, 0, 0);
    const pixels = context.getImageData(0, 0, 12, 24).data;
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4) sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
    return sum;
  });
}

export function capture(source, pixelWidth, pixelHeight, px, ramp, canvas) {
  const { columns, rows } = gridFor(pixelWidth, pixelHeight, px);
  const sample = 4;
  if (canvas.width !== columns * sample) canvas.width = columns * sample;
  if (canvas.height !== rows * sample) canvas.height = rows * sample;
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  const rect = fitRect(pixelWidth, pixelHeight, canvas.width, canvas.height);
  context.fillStyle = '#000';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, rect.x, rect.y, rect.width, rect.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const frame = rgbaToASCII(pixels, columns, rows, { ramp, edge: .6, sample });
  return { pixelWidth, pixelHeight, columns, rows, lines: frame.slice(0, -2).split('\r\n') };
}

export function drawPhoto(canvas, shot) {
  if (canvas.width !== shot.pixelWidth) canvas.width = shot.pixelWidth;
  if (canvas.height !== shot.pixelHeight) canvas.height = shot.pixelHeight;
  // Undo the sampler's contain padding. One uniform scale preserves the
  // 12:24 glyph geometry even if grid rounding changed the frame ratio.
  const cellHeight = Math.max(canvas.height / shot.rows, 2 * canvas.width / shot.columns);
  const cellWidth = cellHeight / 2;
  paint(canvas.getContext('2d'), shot.lines, cellWidth, cellHeight,
    (canvas.width - shot.columns * cellWidth) / 2, (canvas.height - shot.rows * cellHeight) / 2);
}
