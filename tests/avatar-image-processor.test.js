import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareAvatarImage } from '../src/application/avatar-image-processor.js';

function imageFixture({ width = 800, height = 600, context = true } = {}) {
  let closed = false;
  let drawArgs = null;
  const bitmap = { width, height, close() { closed = true; } };
  const canvas = {
    width: 0,
    height: 0,
    getContext(type) {
      assert.equal(type, '2d');
      if (!context) return null;
      return {
        imageSmoothingEnabled: false,
        imageSmoothingQuality: 'low',
        drawImage(...args) { drawArgs = args; }
      };
    },
    toBlob(callback, type, quality) {
      assert.equal(type, 'image/webp');
      assert.equal(quality, 0.9);
      callback(new Blob(['avatar'], { type }));
    }
  };
  return {
    bitmap,
    canvas,
    get closed() { return closed; },
    get drawArgs() { return drawArgs; },
    documentRef: { createElement: tag => {
      assert.equal(tag, 'canvas');
      return canvas;
    }},
    createImageBitmapRef: async () => bitmap
  };
}

test('avatar processor validates MIME type and output dimensions before decoding', async () => {
  const fixture = imageFixture();
  await assert.rejects(
    prepareAvatarImage(new Blob(['x'], { type: 'text/plain' }), fixture),
    /Поддерживаются только JPG/
  );
  await assert.rejects(
    prepareAvatarImage(new Blob(['x'], { type: 'image/png' }), { ...fixture, outputSize: 2048 }),
    /Недопустимый размер выходного изображения/
  );
  assert.equal(fixture.closed, false);
});

test('avatar processor rejects oversized decoded images and releases the bitmap', async () => {
  const fixture = imageFixture({ width: 9000, height: 6000 });
  await assert.rejects(
    prepareAvatarImage(new Blob(['x'], { type: 'image/png' }), {
      ...fixture,
      maxPixels: 20_000_000
    }),
    /Изображение слишком большое/
  );
  assert.equal(fixture.closed, true);
  assert.equal(fixture.drawArgs, null);
});

test('avatar processor center-crops and exports bounded WebP output', async () => {
  const fixture = imageFixture({ width: 800, height: 600 });
  const result = await prepareAvatarImage(new Blob(['x'], { type: 'image/png' }), {
    ...fixture,
    outputSize: 256
  });
  assert.equal(result.type, 'image/webp');
  assert.equal(fixture.canvas.width, 256);
  assert.equal(fixture.canvas.height, 256);
  assert.deepEqual(fixture.drawArgs.slice(1), [100, 0, 600, 600, 0, 0, 256, 256]);
  assert.equal(fixture.closed, true);
});

test('avatar processor returns original file when browser image APIs are unavailable', async () => {
  const file = new Blob(['x'], { type: 'image/jpeg' });
  const result = await prepareAvatarImage(file, {
    documentRef: undefined,
    createImageBitmapRef: undefined
  });
  assert.equal(result, file);
});
