import test from 'node:test';
import assert from 'node:assert/strict';
import { ReportService } from '../src/application/report-service.js';

test('report form uses delegated actions and escapes a prefilled username', () => {
  let html = ''; let clickHandler = null; let closed = 0; let submitted = 0;
  const root = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const service = new ReportService({
    client: {}, getUser: () => ({ id: 'u1' }), documentRef: document,
    showModal: value => { html = value; }, closeModal: () => { closed += 1; },
    windowRef: { document }
  });
  service.submitFromDom = async () => { submitted += 1; return { ok: true }; };
  service.openForm({ username: 'x\" autofocus onfocus=\"alert(1)' });
  assert.doesNotMatch(html, /\sonclick\s*=/i);
  assert.match(html, /data-rim-report-action="submit"/);
  assert.match(html, /value="x&quot; autofocus onfocus=&quot;alert\(1\)"/);
  assert.equal(typeof clickHandler, 'function');
  const dispatch = action => clickHandler({ target: { closest: selector => selector === '[data-rim-report-action]' ? { dataset: { rimReportAction: action } } : null } });
  dispatch('close'); dispatch('submit');
  assert.equal(closed, 1); assert.equal(submitted, 1);
});
