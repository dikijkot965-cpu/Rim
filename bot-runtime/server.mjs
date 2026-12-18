import http from 'node:http';
import crypto from 'node:crypto';
import ivm from 'isolated-vm';
import { createClient } from '@supabase/supabase-js';
import { assertUpdatePayloadSize, createOperationTracker, getNextBotCursor, isRuntimeReady, normalizeBotCommands } from './worker-utils.mjs';

const required = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'RIM_RUNTIME_SHARED_SECRET'];
for (const key of required) if (!process.env[key]) throw new Error(`Missing ${key}`);

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const instance = process.env.RIM_RUNTIME_INSTANCE || crypto.randomUUID();
const port = Number(process.env.PORT || 8787);
const pollMs = Math.max(500, Number(process.env.RIM_POLL_INTERVAL_MS || 1200));
const maxBotsPerTick = Math.min(32, Math.max(1, Number(process.env.RIM_RUNTIME_BOTS_PER_TICK || 8)));
const leaseMs = Math.max(30000, Number(process.env.RIM_RUNTIME_LEASE_MS || 90000));
const memoryMb = Math.min(128, Math.max(16, Number(process.env.RIM_BOT_MEMORY_MB || 64)));
const timeoutMs = Math.min(5000, Math.max(250, Number(process.env.RIM_BOT_TIMEOUT_MS || 1500)));
const readinessStaleMs = Math.max(60_000, pollMs * 10);
let busy = false;
let shuttingDown = false;
let activeTickPromise = null;
let shutdownPromise = null;
let lastSuccessfulTickAt = 0;
let lastBotCursor = null;
const runtimes = new Map();

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const reply = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};

async function log(bot, level, event, message, metadata = {}) {
  const { error } = await db.from('rim_bot_runtime_logs').insert({
    bot_id: bot.id,
    owner_id: bot.owner_id,
    level,
    event,
    message: String(message || '').slice(0, 4000),
    metadata
  });
  if (error) console.error('runtime-log-write-failed', error.message);
}

async function sendMessage(botId, chatId, text) {
  if (typeof chatId !== 'string' || !/^[0-9a-f-]{36}$/i.test(chatId)) throw new Error('Invalid chat_id');
  if (typeof text !== 'string' || !text.trim() || text.length > 4096) throw new Error('Text must be 1..4096 characters');
  const limit = await db.rpc('rim_bot_check_rate_limit', { p_bot_id: botId, p_limit: 30, p_window_seconds: 60 });
  if (limit.error || limit.data !== true) throw new Error('Bot send rate limit reached');
  const { data, error } = await db.rpc('rim_bot_send_message', { p_bot_id: botId, p_chat_id: chatId, p_text: text });
  if (error) throw new Error('Message rejected: bots cannot access E2E/secret conversations and must be group members');
  return { message_id: data, chat: { id: chatId } };
}

async function getBotRuntime(bot, project, files) {
  const entry = project.entry_file || 'index.js';
  const source = files.find(file => file.path === entry)?.content;
  if (typeof source !== 'string') throw new Error(`Entry file ${entry} not found`);
  if (new TextEncoder().encode(source).byteLength > 256 * 1024) throw new Error('Bot entry file exceeds 256 KB');
  const digest = crypto.createHash('sha256')
    .update(`${project.runtime_version || 0}\0${source}`)
    .digest('hex');
  const current = runtimes.get(bot.id);
  if (current?.digest === digest) return current;
  if (current) {
    current.isolate.dispose();
    runtimes.delete(bot.id);
  }

  const isolate = new ivm.Isolate({ memoryLimit: memoryMb });
  let activeOperationTracker = null;
  const trackBridgeOperation = operation => {
    if (!activeOperationTracker) throw new Error('Bot bridge is unavailable outside an active update');
    return activeOperationTracker.track(operation);
  };
  try {
    const context = await isolate.createContext();
    const logRef = new ivm.Reference((...args) =>
      log(bot, 'info', 'bot_log', args.map(value => String(value).slice(0, 1000)).join(' '), {})
    );
    const sendRef = new ivm.Reference((chatId, text) =>
      trackBridgeOperation(() => sendMessage(bot.id, String(chatId), String(text)))
    );
    const commandRef = new ivm.Reference(commands => trackBridgeOperation(async () => {
      const normalized = normalizeBotCommands(commands);
      if (!normalized) throw new Error('Invalid bot command list');
      const { error } = await db.from('rim_bots')
        .update({ commands: normalized, updated_at: new Date().toISOString() })
        .eq('id', bot.id);
      if (error) throw new Error('Could not save bot commands');
      return true;
    }));

    await context.global.set('__sendMessage', sendRef);
    await context.global.set('__rimLog', logRef);
    await context.global.set('__setCommands', commandRef);
    await context.eval(`globalThis.RIM = Object.freeze({
      onMessage: fn => { if (typeof fn !== 'function') throw new TypeError('handler must be a function'); globalThis.__rimHandler = fn; },
      sendMessage: (chatId, text) => __sendMessage.apply(undefined, [chatId, text], { arguments: { copy: true }, result: { promise: true, copy: true } }),
      setMyCommands: commands => __setCommands.apply(undefined, [commands], { arguments: { copy: true }, result: { promise: true, copy: true } }),
      log: (...args) => __rimLog.applyIgnored(undefined, args, { arguments: { copy: true } })
    });`, { timeout: timeoutMs });
    await context.eval(source, { timeout: timeoutMs, filename: entry });
    const runtime = {
      isolate,
      context,
      digest,
      projectVersion: project.runtime_version || 0,
      setOperationTracker: tracker => { activeOperationTracker = tracker; }
    };
    runtimes.set(bot.id, runtime);
    return runtime;
  } catch (error) {
    isolate.dispose();
    throw error;
  }
}

async function executeBot(bot, project, files, update) {
  assertUpdatePayloadSize(update);
  const runtime = await getBotRuntime(bot, project, files);
  await runtime.context.global.set('__rimEvent', new ivm.ExternalCopy(update).copyInto());
  const operationTracker = createOperationTracker();
  runtime.setOperationTracker(operationTracker);
  let timer;
  try {
    const execution = runtime.context.eval(
      `(async () => {
        if (typeof globalThis.__rimHandler !== 'function') throw new Error('Register a handler with RIM.onMessage(fn)');
        await globalThis.__rimHandler(globalThis.__rimEvent);
        return true;
      })()`,
      { timeout: timeoutMs, promise: true }
    );
    const executionAndBridgeOperations = (async () => {
      let handlerError = null;
      try {
        await execution;
      } catch (error) {
        handlerError = error;
      }
      let bridgeError = null;
      try {
        await operationTracker.drain();
      } catch (error) {
        bridgeError = error;
      }
      if (handlerError) throw handlerError;
      if (bridgeError) throw bridgeError;
      return true;
    })();
    return await Promise.race([
      executionAndBridgeOperations,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Bot execution timed out')), timeoutMs);
      })
    ]);
  } catch (error) {
    runtime.isolate.dispose();
    runtimes.delete(bot.id);
    throw error;
  } finally {
    clearTimeout(timer);
    runtime.setOperationTracker(null);
  }
}

async function loadActiveBots() {
  const select = () => db.from('rim_bots')
    .select('id,owner_id,bot_user_id,is_active')
    .eq('is_active', true)
    .order('id', { ascending: true })
    .limit(maxBotsPerTick);

  let query = select();
  if (lastBotCursor) query = query.gt('id', lastBotCursor);
  const { data, error } = await query;
  if (error) throw error;

  const bots = data || [];
  if (!bots.length && lastBotCursor) {
    lastBotCursor = null;
    return loadActiveBots();
  }
  lastBotCursor = getNextBotCursor(bots, maxBotsPerTick);
  return bots;
}

async function claimRuntimeLease(botId) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const staleBefore = new Date(now - leaseMs).toISOString();
  const { data, error } = await db.from('rim_bot_runtime_state')
    .update({
      runtime_instance: instance,
      actual_state: 'running',
      heartbeat_at: nowIso,
      updated_at: nowIso
    })
    .eq('bot_id', botId)
    .eq('desired_state', 'running')
    .or(`runtime_instance.eq.${instance},heartbeat_at.is.null,heartbeat_at.lt.${staleBefore}`)
    .select('bot_id')
    .maybeSingle();
  if (error) throw error;
  return Boolean(data?.bot_id);
}

async function setRuntimeError(bot, code, message) {
  await log(bot, 'error', 'runtime_unavailable', message, { code });
  const now = new Date().toISOString();
  const { error } = await db.from('rim_bot_runtime_state')
    .update({ actual_state: 'error', last_error_code: code, heartbeat_at: now, updated_at: now })
    .eq('bot_id', bot.id)
    .eq('runtime_instance', instance);
  if (error) console.error('runtime-state-write-failed', error.message);
}

async function cleanupRuntimeInstances() {
  const botIds = [...runtimes.keys()];
  if (!botIds.length) return;
  const [botsResult, statesResult] = await Promise.all([
    db.from('rim_bots').select('id').in('id', botIds).eq('is_active', true),
    db.from('rim_bot_runtime_state').select('bot_id,desired_state,runtime_instance').in('bot_id', botIds)
  ]);
  if (botsResult.error) throw botsResult.error;
  if (statesResult.error) throw statesResult.error;
  const active = new Set((botsResult.data || []).map(row => row.id));
  const states = new Map((statesResult.data || []).map(row => [row.bot_id, row]));
  for (const [botId, runtime] of runtimes) {
    const state = states.get(botId);
    if (!active.has(botId) || state?.desired_state !== 'running' || state.runtime_instance !== instance) {
      runtime.isolate.dispose();
      runtimes.delete(botId);
    }
  }
}

async function processBot(bot) {
  if (!await claimRuntimeLease(bot.id)) return;

  const stateResult = await db.from('rim_bot_runtime_state')
    .select('desired_state,actual_state')
    .eq('bot_id', bot.id)
    .maybeSingle();
  if (stateResult.error) throw stateResult.error;
  if (stateResult.data?.desired_state !== 'running') {
    const old = runtimes.get(bot.id);
    if (old) { old.isolate.dispose(); runtimes.delete(bot.id); }
    return;
  }

  const projectResult = await db.from('rim_bot_projects')
    .select('id,entry_file,runtime_version')
    .eq('bot_id', bot.id)
    .maybeSingle();
  if (projectResult.error) throw projectResult.error;
  const project = projectResult.data;
  if (!project) {
    await setRuntimeError(bot, 'BOT_PROJECT_MISSING', 'Create a project and entry file before starting this bot.');
    return;
  }

  const filesResult = await db.from('rim_bot_project_files')
    .select('path,content')
    .eq('project_id', project.id);
  if (filesResult.error) throw filesResult.error;
  const files = filesResult.data || [];
  if (!files.length) {
    await setRuntimeError(bot, 'BOT_ENTRY_FILE_MISSING', 'The bot project has no saved source files.');
    return;
  }

  const claimResult = await db.rpc('rim_bot_claim_updates', {
    p_bot_id: bot.id,
    p_runtime_instance: instance,
    p_limit: 10
  });
  if (claimResult.error) throw claimResult.error;

  let hadError = false;
  for (const update of claimResult.data || []) {
    try {
      await executeBot(bot, project, files, update.payload);
      const finish = await db.rpc('rim_bot_finish_update', {
        p_bot_id: bot.id,
        p_update_id: update.update_id,
        p_runtime_instance: instance,
        p_success: true,
        p_error: null
      });
      if (finish.error) throw finish.error;
      if (finish.data !== 'consumed') {
        await log(bot, 'warn', 'update_claim_lost', 'The update lease expired before acknowledgement.', { update_id: update.update_id });
      }
    } catch (error) {
      hadError = true;
      const message = error?.message || 'Bot update failed';
      await log(bot, 'error', 'update_failed', message, { update_id: update.update_id, attempt: update.attempt_count });
      const finish = await db.rpc('rim_bot_finish_update', {
        p_bot_id: bot.id,
        p_update_id: update.update_id,
        p_runtime_instance: instance,
        p_success: false,
        p_error: message
      });
      if (finish.error) {
        console.error('bot-update-finish-failed', finish.error.message);
      } else if (finish.data === 'dead_lettered') {
        await log(bot, 'error', 'update_dead_lettered', 'Update moved to the dead-letter state after five failed attempts.', { update_id: update.update_id });
      }
    }
  }

  const now = new Date().toISOString();
  const { error } = await db.from('rim_bot_runtime_state')
    .update({
      actual_state: hadError ? 'error' : 'running',
      last_error_code: hadError ? 'BOT_UPDATE_FAILED' : null,
      heartbeat_at: now,
      updated_at: now
    })
    .eq('bot_id', bot.id)
    .eq('runtime_instance', instance);
  if (error) console.error('runtime-state-write-failed', error.message);
}

async function tick() {
  if (busy || shuttingDown) return;
  busy = true;
  const currentTick = (async () => {
    try {
      const bots = await loadActiveBots();
      lastSuccessfulTickAt = Date.now();
      for (const bot of bots) {
        try {
          await processBot(bot);
          lastSuccessfulTickAt = Date.now();
        } catch (error) {
          const message = error?.message || 'Runtime processing failed';
          console.error('runtime-bot-failed', bot.id, message);
          try { await setRuntimeError(bot, 'BOT_RUNTIME_ERROR', message); } catch (logError) {
            console.error('runtime-bot-error-report-failed', logError?.message || logError);
          }
        }
      }
      await cleanupRuntimeInstances();
      lastSuccessfulTickAt = Date.now();
    } catch (error) {
      console.error('runtime-tick-failed', error?.message || error);
    } finally {
      busy = false;
    }
  })();
  activeTickPromise = currentTick;
  try {
    await currentTick;
  } finally {
    if (activeTickPromise === currentTick) activeTickPromise = null;
  }
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return reply(res, 200, { ok: true, instance });
  if (req.method === 'GET' && req.url === '/ready') {
    const ready = isRuntimeReady(lastSuccessfulTickAt, Date.now(), readinessStaleMs);
    return reply(res, ready ? 200 : 503, ready ? { ok: true } : { ok: false, reason: 'database_poll_stale' });
  }
  if (req.method !== 'POST' || req.url !== '/admin/stop') return reply(res, 404, { error: 'not_found' });
  if (!safeEqual(req.headers.authorization?.replace(/^Bearer\s+/i, ''), process.env.RIM_RUNTIME_SHARED_SECRET)) {
    return reply(res, 401, { error: 'unauthorized' });
  }
  void stopRuntime().then(
    () => process.exit(0),
    error => {
      console.error('runtime-shutdown-failed', error?.message || error);
      process.exit(1);
    }
  );
  return reply(res, 202, { ok: true, stopping: true });
});

server.listen(port, '0.0.0.0', () => console.log(`RIM bot runtime ${instance} listening on ${port}`));
const poller = setInterval(() => { void tick(); }, pollMs);
void tick();

function closeHttpServer() {
  if (!server.listening) return Promise.resolve();
  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(forceCloseTimer);
      resolve();
    };
    const forceCloseTimer = setTimeout(() => {
      server.closeAllConnections?.();
      finish();
    }, 5000);
    server.close(finish);
    server.closeIdleConnections?.();
  });
}

function stopRuntime() {
  if (shutdownPromise) return shutdownPromise;
  shuttingDown = true;
  clearInterval(poller);
  shutdownPromise = (async () => {
    await closeHttpServer();
    const tick = activeTickPromise;
    if (tick) {
      let timedOut = false;
      let timeout;
      await Promise.race([
        tick.catch(() => {}),
        new Promise(resolve => {
          timeout = setTimeout(() => {
            timedOut = true;
            resolve();
          }, 10000);
        })
      ]);
      clearTimeout(timeout);
      if (timedOut) console.error('runtime-shutdown-tick-timeout', 'An in-flight tick did not finish within 10 seconds; claimed updates will be recovered after their lease expires.');
    }
    for (const runtime of runtimes.values()) {
      try { runtime.isolate.dispose(); } catch (error) {
        console.error('runtime-isolate-dispose-failed', error?.message || error);
      }
    }
    runtimes.clear();
  })();
  return shutdownPromise;
}

function shutdown() {
  void stopRuntime().then(
    () => process.exit(0),
    error => {
      console.error('runtime-shutdown-failed', error?.message || error);
      process.exit(1);
    }
  );
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
