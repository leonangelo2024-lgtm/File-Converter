import { encodeWav } from '../lib/wav.js';

const MPEG_SAMPLE_RATES = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};

/**
 * Read the sample rate from the first MP3 frame header so the WAV keeps the
 * original rate (decodeAudioData otherwise resamples to the context's rate).
 */
export function detectMp3SampleRate(bytes) {
  let i = 0;
  // Skip ID3v2 tag if present
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size =
      ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    i = 10 + size + (bytes[5] & 0x10 ? 10 : 0);
  }
  const limit = Math.min(bytes.length - 4, i + 64 * 1024);
  for (; i < limit; i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const version = (bytes[i + 1] >> 3) & 0x03;
      const layer = (bytes[i + 1] >> 1) & 0x03;
      const rateIndex = (bytes[i + 2] >> 2) & 0x03;
      const bitrateIndex = (bytes[i + 2] >> 4) & 0x0f;
      if (version === 1 || layer === 0 || rateIndex === 3 || bitrateIndex === 0x0f) continue;
      return MPEG_SAMPLE_RATES[version][rateIndex];
    }
  }
  return null;
}

/**
 * Convert an MP3 File to a WAV Blob entirely in the browser.
 * @param {File} file
 * @returns {Promise<Blob>}
 */
export async function mp3ToWav(file) {
  const arrayBuffer = await file.arrayBuffer();
  const sampleRate = detectMp3SampleRate(new Uint8Array(arrayBuffer)) ?? 44100;

  // An OfflineAudioContext at the source rate decodes without resampling.
  const ctx = new OfflineAudioContext(2, 1, sampleRate);
  let audioBuffer;
  try {
    audioBuffer = await ctx.decodeAudioData(arrayBuffer);
  } catch {
    throw new Error('Could not decode this file. Is it a valid MP3?');
  }
  return encodeWav(audioBuffer);
}
