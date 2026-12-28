// Original synthesized shutter: a soft mechanical scrape between two impacts.
function makeShutterBuffer(context) {
  const rate = 24000;
  const buffer = context.createBuffer(1, rate * 0.095, rate);
  const samples = buffer.getChannelData(0);
  let previousNoise = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const afterLatch = Math.max(0, t - 0.033);
    const strike = Math.exp(-t / 0.008);
    const latch = Math.min(1, afterLatch / 0.001) * Math.exp(-afterLatch / 0.012);
    const noise = Math.random() * 2 - 1;
    const scrape = (noise - previousNoise) * 0.11 * Math.exp(-t / 0.024);
    const body = Math.sin(2 * Math.PI * 780 * t) * 0.24 * strike;
    const impacts = noise * (0.27 * strike + 0.37 * latch);
    const fade = Math.min(1, t / 0.0008, (samples.length - 1 - i) / (rate * 0.004));
    samples[i] = (scrape + body + impacts) * fade;
    previousNoise = noise;
  }
  return buffer;
}

let context;
let buffer;

export function prepareShutterSound() {
  try {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) return;
    if (!context || context.state === 'closed') {
      context = new Audio({ latencyHint: 'interactive' });
      buffer = undefined;
    }
    // Mobile browsers may require a fresh user gesture after an interruption.
    if (context.state !== 'running') void context.resume().catch(() => {});
    buffer ??= makeShutterBuffer(context);
  } catch { /* Audio is optional when the output device is unavailable. */ }
}

export function playShutterSound() {
  prepareShutterSound();
  if (!buffer) return;
  try {
    // Each shot has its own playback cursor, so rapid taps can overlap.
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => source.disconnect();
    source.start();
  } catch { /* A sound failure must never cancel the captured image. */ }
}
