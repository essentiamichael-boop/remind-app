import fs from 'node:fs';
import path from 'node:path';

const output = path.join('android', 'app', 'src', 'main', 'res', 'raw');
fs.mkdirSync(output, { recursive: true });

function makeTone(frequencies, duration = 0.42, volume = 0.22) {
  const rate = 44100;
  const frames = Math.floor(rate * duration);
  const data = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    const fadeIn = Math.min(1, t / 0.012);
    const fadeOut = Math.min(1, (duration - t) / 0.12);
    const envelope = Math.max(0, Math.min(fadeIn, fadeOut));
    let sample = 0;
    for (const [frequency, weight] of frequencies) {
      sample += Math.sin(2 * Math.PI * frequency * t) * weight;
    }
    const value = Math.max(-1, Math.min(1, sample * volume * envelope));
    data.writeInt16LE(Math.round(value * 32767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

const tones = {
  remind_default: [[523.25, 0.6], [659.25, 0.4]],
  remind_chime: [[880, 0.65], [1320, 0.35]],
  remind_bell: [[660, 0.6], [990, 0.4]],
  remind_digital: [[1046.5, 0.7], [1568, 0.3]]
};

for (const [name, frequencies] of Object.entries(tones)) {
  fs.writeFileSync(path.join(output, name + '.wav'), makeTone(frequencies));
}
console.log('Generated bundled reminder notification sounds.');
