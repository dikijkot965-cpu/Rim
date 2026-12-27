import {
  HealthRegistry,
  type HealthCheck,
  type HealthReport,
  type HealthRegistryOptions
} from '../../src/core/health.js';

const options: HealthRegistryOptions = { timeoutMs: 250 };
const registry = new HealthRegistry(options);
const check: HealthCheck = async () => ({ healthy: true });
const dispose: () => boolean = registry.register('database', check, { timeoutMs: '500' });
const report: Promise<HealthReport> = registry.run();
dispose();
void report;

// @ts-expect-error a health check must be callable.
registry.register('invalid', 42);
