import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transformSync } from 'esbuild';

const edgePath = new URL('../supabase/functions/rim-rin/index.ts', import.meta.url);

test('RIN shared conversation consent is unanimous and fails closed on incomplete membership data', async () => {
  const edge = await readFile(edgePath, 'utf8');
  const helperStart = edge.indexOf('async function getSharedConversationConsentStatus');
  const helperEnd = edge.indexOf('async function listSharedChats', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, 'shared consent helper must exist before chat listing');
  const helper = edge.slice(helperStart, helperEnd);
  assert.match(helper, /conversation_members/);
  assert.match(helper, /count: "exact"/);
  assert.match(helper, /range\(0, 9999\)/);
  assert.match(helper, /userId !== botUserId/);
  assert.match(helper, /rim_rin_chat_consents/);
  assert.match(helper, /readConsentedCount === participantIds\.length/);
  assert.match(helper, /backgroundReadConsentedCount === participantIds\.length/);
  assert.match(helper, /complete: false/);
  assert.match(helper, /allReadConsented: false/);
});

test('on-demand shared analysis checks every participant before and after reading plaintext', async () => {
  const edge = await readFile(edgePath, 'utf8');
  const start = edge.indexOf('} else if (source === "shared_analysis")');
  const end = edge.indexOf('} else if (mode === "server" && source === "chat")', start);
  assert.ok(start >= 0 && end > start, 'shared-analysis branch must exist');
  const branch = edge.slice(start, end);
  const firstConsent = branch.indexOf('getSharedConversationConsentStatus');
  const firstMessageRead = branch.indexOf('db.from("chat_messages")');
  const secondConsent = branch.indexOf('postReadConsentStatus');
  assert.ok(firstConsent >= 0 && firstConsent < firstMessageRead, 'all-participant consent must be checked before message content is read');
  assert.ok(secondConsent > firstMessageRead, 'consent must be rechecked after the plaintext query');
  assert.match(branch, /all_participants_must_enable_rin_read_access/);
  assert.match(branch, /consentStatus\.allBackgroundReadConsented && postReadConsentStatus\.allBackgroundReadConsented/);
});

test('background capture requires unanimous read and background consent and purges on a revoke race', async () => {
  const edge = await readFile(edgePath, 'utf8');
  const start = edge.indexOf('if (action === "capture_shared_message")');
  const end = edge.indexOf('if (action === "trigger_chat")', start);
  assert.ok(start >= 0 && end > start, 'shared-message capture branch must exist');
  const branch = edge.slice(start, end);
  const firstConsent = branch.indexOf('getSharedConversationConsentStatus');
  const messageRead = branch.indexOf('db.from("chat_messages")');
  const save = branch.indexOf('rim_rin_shared_context").upsert');
  const secondConsent = branch.indexOf('postCaptureConsentStatus');
  assert.ok(firstConsent >= 0 && firstConsent < messageRead, 'consent must be checked before reading the message');
  assert.ok(save > messageRead && secondConsent > save, 'consent must be rechecked after saving');
  assert.match(branch, /!consentStatus\.allReadConsented \|\| !consentStatus\.allBackgroundReadConsented/);
  assert.match(branch, /participant_consent_revoked/);
  assert.match(branch, /delete\(\)\.eq\("conversation_id", id\)/);
});

test('revoking any participant consent purges every cached copy for that conversation', async () => {
  const edge = await readFile(edgePath, 'utf8');
  const backgroundStart = edge.indexOf('if (action === "set_background_read")');
  const grantStart = edge.indexOf('if (action === "grant_chat_access")');
  const revokeStart = edge.indexOf('if (action === "revoke_chat_access")');
  assert.ok(backgroundStart >= 0 && grantStart > backgroundStart && revokeStart > grantStart);
  const background = edge.slice(backgroundStart, grantStart);
  const grant = edge.slice(grantStart, revokeStart);
  assert.match(background, /delete\(\)\.eq\("conversation_id", id\)/);
  assert.match(background, /background_read_enabled: enabled && consentStatus\.allBackgroundReadConsented/);
  assert.match(grant, /delete\(\)\.eq\("conversation_id", id\)/);
  assert.doesNotMatch(background, /delete\(\)\.eq\("user_id", actor\.id\)\.eq\("conversation_id", id\)/);
  assert.doesNotMatch(grant, /delete\(\)\.eq\("user_id", actor\.id\)\.eq\("conversation_id", id\)/);
});

test('shared-chat UI status reflects all participants rather than only the requesting user', async () => {
  const edge = await readFile(edgePath, 'utf8');
  const start = edge.indexOf('async function listSharedChats');
  const end = edge.indexOf('async function handleAction', start);
  assert.ok(start >= 0 && end > start);
  const listing = edge.slice(start, end);
  assert.match(listing, /consentMap\.get\(String\(conversation\.id\) \+ ":" \+ userId\)/);
  assert.match(listing, /analysis_available: analysisAvailable/);
  assert.match(listing, /background_read_enabled: backgroundReadAvailable/);
  assert.match(listing, /read_consented_count/);
  assert.match(listing, /other_participant_consent_required: !analysisAvailable/);
  assert.doesNotMatch(listing, /analysis_available: ownConsent\?\.read_enabled/);
});


test('RIN fails closed when membership or consent query results are incomplete', async () => {
  const edge = await readFile(edgePath, 'utf8');
  const helperStart = edge.indexOf('async function getSharedConversationConsentStatus');
  const helperEnd = edge.indexOf('async function listSharedChats', helperStart);
  const helper = edge.slice(helperStart, helperEnd);
  assert.match(helper, /memberCount === \(members \|\| \[\]\)\.length/);
  assert.match(helper, /if \(!memberSetComplete \|\| participantIds\.length === 0\)/);
  assert.match(helper, /consentCount !== \(consents \|\| \[\]\)\.length/);

  const listingStart = edge.indexOf('async function listSharedChats');
  const listingEnd = edge.indexOf('async function handleAction', listingStart);
  const listing = edge.slice(listingStart, listingEnd);
  assert.match(listing, /memberCount === \(members \|\| \[\]\)\.length && consentCount === \(consents \|\| \[\]\)\.length/);
  assert.match(listing, /analysisAvailable = dataComplete && participantIds\.length > 0 && readConsentedCount === participantIds\.length/);
  assert.match(listing, /backgroundReadAvailable = analysisAvailable && backgroundReadConsentedCount === participantIds\.length/);
});

test('RIN Edge Function source parses as TypeScript before deployment', async () => {
  const edge = await readFile(edgePath, 'utf8');
  assert.doesNotThrow(() => transformSync(edge, {
    loader: 'ts',
    target: 'es2022',
    logLevel: 'silent'
  }));
});
