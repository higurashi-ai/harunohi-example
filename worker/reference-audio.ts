import wav from './haru-reference.wav.bin';

export const referenceAudio = wav;
export const REFERENCE_RATE = 24_000;

function duration(audio: ArrayBuffer): number {
  const pcmBytes = audio.byteLength - 44;
  if (pcmBytes <= 0 || pcmBytes % 2 !== 0) return 0;
  const header = String.fromCharCode(...new Uint8Array(audio, 0, 44));
  const view = new DataView(audio);
  if (header.slice(0, 4) !== 'RIFF' || header.slice(8, 16) !== 'WAVEfmt ' || header.slice(36, 40) !== 'data' ||
      view.getUint32(4, true) !== audio.byteLength - 8 || view.getUint32(16, true) !== 16 ||
      view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1 ||
      view.getUint32(24, true) !== REFERENCE_RATE || view.getUint32(28, true) !== REFERENCE_RATE * 2 ||
      view.getUint16(32, true) !== 2 || view.getUint16(34, true) !== 16 || view.getUint32(40, true) !== pcmBytes) {
    return 0;
  }
  return pcmBytes / (REFERENCE_RATE * 2);
}

export const referenceSeconds = duration(wav);
