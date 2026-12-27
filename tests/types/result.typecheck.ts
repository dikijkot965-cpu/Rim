import { Err, Ok, fromSupabase, type Result, type SupabaseResponse } from '../../src/core/result.js';

const success: Result<number, string> = Ok(7);
const failure: Result<number, string> = Err('unavailable');
const response: SupabaseResponse<{ id: string }, string> = { data: { id: 'c1' }, error: null };
const mapped: Result<{ id: string } | null, string> = fromSupabase(response);

function consume(result: Result<number, string>): number {
  return result.ok ? result.value : result.error.length;
}

const value: number = consume(success);
const errorLength: number = consume(failure);
void mapped;
void value;
void errorLength;

// @ts-expect-error Result values are readonly.
success.value = 8;
// @ts-expect-error successful values retain their declared type.
const invalid: Result<number, string> = Ok('seven');
// @ts-expect-error Supabase response errors are explicitly nullable.
const malformed: SupabaseResponse<number, string> = { data: 1, error: 42 };
void invalid;
void malformed;
