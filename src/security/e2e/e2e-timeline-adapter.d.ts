import type { MessageRow } from '../../infrastructure/supabase/message-repository.ts';
export function mergeRimE2ETimelineMessages(serverRows: readonly MessageRow[], localRows: readonly unknown[], userId: string): MessageRow[];
