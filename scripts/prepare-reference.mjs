import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const wav = fileURLToPath(new URL('../worker/haru-reference.wav.bin', import.meta.url));
const flac = fileURLToPath(new URL('../worker/haru-reference.flac.bin', import.meta.url));
const source = statSync(flac, { throwIfNoEntry: false });
const converted = statSync(wav, { throwIfNoEntry: false });

if (source?.size && (!converted?.size || converted.mtimeMs < source.mtimeMs)) {
  const temporary = wav + '.' + randomUUID();
  try {
    const conversion = spawnSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-i', flac, '-map', '0:a:0', '-t', '60',
      '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', '-map_metadata', '-1',
      '-fflags', '+bitexact', '-flags:a', '+bitexact', '-f', 'wav', temporary,
    ], { stdio: 'inherit' });
    if (conversion.error) throw conversion.error;
    if (conversion.status !== 0) throw new Error('参照音声を WAV に変換できませんでした。');
    renameSync(temporary, wav);
  } finally {
    rmSync(temporary, { force: true });
  }
} else if (!converted) {
  // A saved voice can be used without a local recording.
  writeFileSync(wav, '', { flag: 'a' });
}
