import type { ScoreV2 } from "walzerjs";

const rate = 48000;
const duration = 5 * rate;

// A damped resonator with two samples of history. Compute coefficients once,
// then use the recurrence instead of evaluating a sine for each audio sample.
function ring(
  out: Float32Array,
  hz: number,
  level: number,
  decay: number,
  phase: number,
) {
  const step = (2 * Math.PI * hz) / rate,
    loss = Math.exp(-1 / (rate * decay));
  const a = 2 * loss * Math.cos(step),
    b = loss * loss;
  let last = level * Math.sin(phase),
    previous = (level * Math.sin(phase - step)) / loss;
  for (let i = 0; i < Math.min(out.length, decay * rate * 8); i++) {
    const y = a * last - b * previous;
    out[i] += y;
    previous = last;
    last = y;
  }
}

// The felt damps high partials. Each key has three slightly unequal strings
// and progressively stretched overtones due to the wire's stiffness.
function strike(key: number) {
  const hz = 440 * 2 ** ((key - 69) / 12);
  const body = new Float32Array(duration);
  const stiffness = 0.00021 + 0.00039 * (hz / 440) ** 2;
  const rolloff = 1.31 + Math.min(hz / 610, 0.73);
  const life = 1.32 * (220 / hz) ** 0.42;
  for (let n = 1; n <= 18; n++) {
    const f = n * hz * Math.sqrt(1 + stiffness * (n * n - 1));
    const power =
      Math.sin((n * Math.PI) / 8) / (n ** rolloff * (1 + (f / 1800) ** 2));
    const strength = power * (1 + 0.225 * Math.sin(1.7 * n * key));
    const decay = life / (1 + 0.15 * (n - 1) + (f / 1900) ** 2);
    const phase = 1.3 * Math.sin(key + n * 11);
    ring(body, f, strength * 0.52, decay, phase);
    ring(
      body,
      f * (1.0013 + 0.0004 * Math.sin(key)),
      strength * 0.26,
      decay * 1.28,
      phase + 0.12,
    );
    ring(body, f * 0.9978, strength * 0.22, decay * 0.49, phase - 0.15);
    // The hammer excites brighter modes briefly before the felt softens them.
    ring(body, f * 1.0019, power * 0.22, 0.068, phase - 1.1);
    ring(
      body,
      f * 0.999,
      (0.019 * (1 - Math.exp(-n))) / (1 + (f / 2200) ** 2),
      0.22,
      phase * 6.7,
    );
  }
  // A low, non-pitched impact under the hammer.
  for (const mode of [96, 153, 218, 307, 473, 761, 1129, 1687, 2311])
    ring(body, mode, 0.087 / (1 + mode / 650), 0.031, key * mode);
  // Seed the hammer noise by key for repeatable offline renders.
  let soft = 0,
    seed = key;
  for (let i = 0; i < 12800; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    soft += 0.076 * (seed / 2147483648 - soft);
    body[i] =
      (body[i] + 0.47 * soft * Math.exp(-i / 1600)) * (1 - Math.exp(-i / 280));
  }
  for (let i = 0; i < 4800; i++) body[duration - 1 - i] *= i / 4800;
  return body;
}

// Mix four room reflections through a lossless Hadamard matrix, then
// absorb a fraction of the high frequencies on each pass.
function reflection(length: number) {
  const delay = new Float32Array(length);
  let cursor = 0,
    last = 0;
  return (dry: number) => {
    last += 0.4 * (delay[cursor] - last);
    delay[cursor] = dry;
    cursor = (cursor + 1) % length;
    return last;
  };
}

function room() {
  const wallA = reflection(1357),
    wallB = reflection(1927),
    wallC = reflection(2311),
    wallD = reflection(2879);
  let a = 0,
    b = 0,
    c = 0,
    d = 0;
  return (pcm: Float32Array) => {
    for (let i = 0; i < pcm.length; i += 2) {
      const mono = (pcm[i] + pcm[i + 1]) * 0.5;
      const sum = a + b,
        diff = a - b,
        side = c + d,
        width = c - d;
      a = wallA(mono + 0.405 * (sum + side));
      b = wallB(mono + 0.405 * (diff + width));
      c = wallC(mono + 0.405 * (sum - side));
      d = wallD(mono + 0.405 * (diff - width));
      pcm[i] += 0.21 * (a + c);
      pcm[i + 1] += 0.21 * (b + d);
    }
  };
}

export function piano(score: ScoreV2, playful: boolean) {
  const bar = score.seconds / score.cycles;
  const notes = score.events
    .map(({ t, note, track, p, d }, index) => {
      if (note === undefined) throw Error("Falta una nota en la partitura.");
      const measure = Math.floor(t / bar + 0.00001);
      const offset = t - measure * bar;
      // Let the bass lead slightly. Rubato stays relative to Walzer’s clock
      // so the performance never drifts away from a film cut.
      const touch = Math.sin(index * 91 + note);
      const timing =
        score.tracks[track].name === "foundation"
          ? 0.004
          : 0.031 + 0.018 * touch;
      const start = Math.round(
        rate * (t + timing + 0.022 * Math.sin(t * 1.57)),
      );
      const swell = 0.94 - 0.12 * Math.cos((t * Math.PI) / (2 * bar));
      const treble = Math.min(1, 2 ** ((64 - note) / 17));
      const accent = offset < 0.05 ? 1 : 0.87;
      const volume =
        Number(p?.gain ?? 0.8) *
        1.32 *
        treble *
        swell *
        accent *
        (1 + 0.11 * touch);
      // Lift the pedal just before the harmony changes. Play uses short gates.
      const hold = playful ? d * 0.86 : Math.max(d, bar - offset - 0.12);
      const pan = (note - 57) * 0.009;
      return { start, note, volume, pan, release: Math.round(rate * hold) };
    })
    .sort((a, b) => a.start - b.start);

  // Cache each key once per render. Storage depends on the pitch palette,
  // while the active notes and room continue across PCM blocks.
  const keys = new Map<number, Float32Array>();
  const reverberate = room();
  const damping = Math.exp(-1 / (rate * (playful ? 0.089 : 0.17)));
  let first = 0;
  return (pos: number, count: number) => {
    const pcm = new Float32Array(2 * count);
    while (first < notes.length && notes[first].start + duration <= pos)
      first++;
    for (let i = first; i < notes.length && notes[i].start < pos + count; i++) {
      const { start, note, volume, pan, release } = notes[i];
      if (!keys.has(note)) keys.set(note, strike(note));
      const tone = keys.get(note)!;
      const from = Math.max(0, pos - start),
        to = Math.min(tone.length, pos + count - start);
      let gain = volume * damping ** Math.max(0, from - release);
      for (let j = from; j < to; j++) {
        const frame = 2 * (j + start - pos);
        const v = tone[j] * gain;
        pcm[frame] += v * (1 - pan);
        pcm[frame + 1] += v * (1 + pan);
        if (j >= release) gain *= damping;
      }
    }
    reverberate(pcm);
    return pcm;
  };
}
