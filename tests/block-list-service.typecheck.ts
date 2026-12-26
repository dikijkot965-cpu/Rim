import { BlockListService, type BlockListClient, type BlockListOptions } from '../src/application/block-list-service.js';

const client: BlockListClient = {
  from(_table) {
    const query: ReturnType<BlockListClient['from']> = {
      select(_columns: string) { return query; },
      eq(_column: string, _value: string) { return query; },
      async in(_column: string, _values: readonly string[]) { return { data: [], error: null }; },
      async order(_column: string, _options: { ascending: boolean }) { return { data: [], error: null }; },
      async maybeSingle() { return { data: null, error: null }; },
      async insert(_values: { blocker_id: string; blocked_id: string }) { return { error: null }; },
      delete() {
        return {
          eq(_column: string, _value: string) {
            return { eq: async (_nextColumn: string, _nextValue: string) => ({ error: null }) };
          }
        };
      }
    };
    return query;
  }
};
const options: BlockListOptions = { client, getUser: () => ({ id: 'user-1' }) };
const service = new BlockListService(options);
const listed = service.list();
void listed;
void service.addByUsername('@another-user');
void service.remove('another-user');
