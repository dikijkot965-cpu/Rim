import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareAvatarImage, prepareChatImage } from '../src/application/avatar-image-processor.js';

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


test('chat image processor re-encodes photos without cropping and preserves MIME type', async () => {
  let closed = false;
  let drawArgs = null;
  const bitmap = { width: 4000, height: 2000, close() { closed = true; } };
  const canvas = {
    width: 0,
    height: 0,
    getContext() {
      return {
        imageSmoothingEnabled: false,
        imageSmoothingQuality: 'low',
        drawImage(...args) { drawArgs = args; }
      };
    },
    toBlob(callback, type, quality) {
      assert.equal(type, 'image/jpeg');
      assert.equal(quality, 0.92);
      callback(new Blob(['reencoded'], { type }));
    }
  };
  const result = await prepareChatImage(new Blob(['camera-photo'], { type: 'image/jpeg' }), {
    documentRef: { createElement: () => canvas },
    createImageBitmapRef: async () => bitmap,
    maxDimension: 2560
  });
  assert.equal(result.type, 'image/jpeg');
  assert.equal(canvas.width, 2560);
  assert.equal(canvas.height, 1280);
  assert.deepEqual(drawArgs, [bitmap, 0, 0, 2560, 1280]);
  assert.equal(closed, true);
});

test('chat image processor preserves GIF animation instead of flattening it', async () => {
  const gif = new Blob(['GIF89a-animation'], { type: 'image/gif' });
  const result = await prepareChatImage(gif, {
    documentRef: undefined,
    createImageBitmapRef: undefined
  });
  assert.equal(result, gif);
});

test('chat image processor rejects animated WebP and fails closed without browser image APIs', async () => {
  const bytes = new Uint8Array(20);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  bytes.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  bytes.set([0x41, 0x4e, 0x4d, 0x46], 12); // ANMF
  const animated = new Blob([bytes], { type: 'image/webp' });
  await assert.rejects(prepareChatImage(animated), /Анимированный WebP/);

  await assert.rejects(
    prepareChatImage(new Blob(['jpeg'], { type: 'image/jpeg' }), {
      documentRef: undefined,
      createImageBitmapRef: undefined
    }),
    /не поддерживает безопасную обработку фото/
  );
});
