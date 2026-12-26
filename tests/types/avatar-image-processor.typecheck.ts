import { prepareAvatarImage } from '../../src/application/avatar-image-processor.js';

const input = new Blob(['avatar'], { type: 'image/png' });
const output: Promise<File | Blob | null> = prepareAvatarImage(input, {
  outputSize: 256,
  maxBytes: 3 * 1024 * 1024,
  maxPixels: 20_000_000
});
void output;
