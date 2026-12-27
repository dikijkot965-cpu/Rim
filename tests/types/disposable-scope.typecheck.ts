import { DisposableScope, type DisposableObserver } from '../../src/core/disposable-scope.js';

const scope = new DisposableScope({ onError: (error: unknown) => { void error; } });
const target = new EventTarget();
const releaseListener = scope.listen(target, 'custom', () => {});
const observer: DisposableObserver<{ readonly id: string }, { readonly mode: 'observe' }> = {
  observe(_target, _options) {},
  unobserve(_target) {},
  disconnect() {}
};
const releaseObserver = scope.observe(observer, { id: 'target-1' }, { mode: 'observe' });
const releaseTimeout = scope.timeout(() => {}, 10);
const size: number = scope.size;
releaseListener();
releaseObserver();
releaseTimeout();
scope.dispose();
void size;

// @ts-expect-error a disposer must be callable.
scope.add('not-a-disposer');
// @ts-expect-error observe options must satisfy the observer contract.
scope.observe(observer, { id: 'target-2' }, { mode: 'invalid' });
