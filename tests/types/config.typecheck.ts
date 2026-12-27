import { readConfig, type RimConfig } from '../../src/core/config.js';
const config: Readonly<RimConfig> = readConfig({
  supabaseUrl: 'https://rim.example',
  supabaseAnonKey: 'public-key',
  requestTimeoutMs: '12000',
  pageSize: '50'
});
const timeout: number = config.requestTimeoutMs;
const pageSize: number = config.pageSize;
void timeout; void pageSize;
// @ts-expect-error config snapshots are immutable.
config.pageSize = 100;
