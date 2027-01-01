declare global {
  interface Window {
    readPassage: () => { amps: number[]; tail: number; seconds: number };
  }
}
// Installed in Chromium before starting the paired audition. The render
// thread keeps collecting decoded speaker samples while the page is blocked.
export async function capturePassage() {
  const ctx = new AudioContext({ sampleRate: 48000 });
  const script = URL.createObjectURL(
    new Blob(
      [
        `
    class SpeakerTap extends AudioWorkletProcessor {
      constructor() { super(); this.block = new Float32Array(2048); this.at = 0; }
      process(inputs, outputs) {
        const out = outputs[0][0];
        if (inputs[0][0]) out.set(inputs[0][0]);
        this.block.set(out, this.at);
        this.at += out.length;
        if (this.at === this.block.length) {
          this.port.postMessage(this.block);
          this.at = 0;
        }
        return true;
      }
    }
    registerProcessor("speaker-tap", SpeakerTap);
  `,
      ],
      { type: "text/javascript" },
    ),
  );
  await ctx.audioWorklet.addModule(script);
  URL.revokeObjectURL(script);
  const tap = new AudioWorkletNode(ctx, "speaker-tap", {
    channelCount: 1,
    channelCountMode: "explicit",
    outputChannelCount: [1],
  });
  tap.connect(ctx.destination);
  const chunks: Float32Array[] = [];
  tap.port.onmessage = (e) => chunks.push(e.data);
  const connected = new WeakSet<HTMLMediaElement>();
  document.addEventListener(
    "play",
    (e) => {
      const el = e.target;
      if (
        el instanceof HTMLMediaElement &&
        el.closest(".compareEdits") &&
        !connected.has(el)
      ) {
        connected.add(el);
        ctx.createMediaElementSource(el).connect(tap);
      }
    },
    true,
  );
  await ctx.resume();
  Object.assign(window, {
    readPassage: () => {
      const pcm = new Float32Array(2048 * chunks.length);
      chunks.forEach((chunk, i) => pcm.set(chunk, i * 2048));
      const window = 1920;
      const amps = [400, 900, 1500, 1800, 2200, 2600, 3400, 4200, 5400].map(
        (f) => {
          let peak = 0;
          for (let t = 0; t + window <= pcm.length; t += window / 2) {
            let a = 0,
              b = 0;
            for (let i = 0; i < window; i++) {
              const angle = (2 * Math.PI * i * f) / ctx.sampleRate;
              const weight = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / window);
              const sample = weight * pcm[t + i];
              a += sample * Math.sin(angle);
              b += sample * Math.cos(angle);
            }
            peak = Math.max(peak, (4 * Math.hypot(a, b)) / window);
          }
          return peak;
        },
      );
      const tail = pcm.subarray(-ctx.sampleRate * 0.3);
      return {
        amps,
        tail: Math.max(...tail.map(Math.abs)),
        seconds: pcm.length / ctx.sampleRate,
      };
    },
  });
}
