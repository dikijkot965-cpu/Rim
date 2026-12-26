import { LegacyEntrypointRegistry, type LegacyEntrypointTarget } from '../../src/application/legacy-entrypoint-registry.ts';
const target: LegacyEntrypointTarget = { run(value: number) { return value + 1; } };
const registry = new LegacyEntrypointRegistry(target);
const wrapped = registry.wrap('run', original => function (value: number) { return original.call(this, value); });
void wrapped;
void registry.size;
registry.dispose();
// @ts-expect-error a wrapper factory must return a callable function
registry.wrap('run', () => ({ invalid: true }));
