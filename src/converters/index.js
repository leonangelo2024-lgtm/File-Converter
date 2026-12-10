import { mp3ToWav } from './mp3ToWav.js';

/**
 * Registry of available conversions. To add a new one, append an entry here:
 * the UI picks it up automatically.
 */
export const converters = [
  {
    id: 'mp3-to-wav',
    label: 'MP3 → WAV',
    from: 'mp3',
    to: 'wav',
    accept: '.mp3,audio/mpeg',
    matches: (file) => /\.mp3$/i.test(file.name) || file.type === 'audio/mpeg',
    convert: mp3ToWav,
  },
];
