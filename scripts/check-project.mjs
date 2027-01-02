import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const failures = [];
const report = message => failures.push(message);

// Runtime diagnostics must identify the same release as the package and lockfile.
const appEntrypointPath = path.join(root, 'src', 'app.js');
if (fs.existsSync(appEntrypointPath)) {
  const appEntrypoint = fs.readFileSync(appEntrypointPath, 'utf8');
  const loggerVersion = appEntrypoint.match(/new Logger\(\{\s*version:\s*['"]([^'"]+)['"]\s*\}\)/)?.[1];
  if (loggerVersion !== packageJson.version) {
    report(`Runtime logger version mismatch: expected ${packageJson.version}, found ${loggerVersion || '(missing)'}`);
  }
  const publicApiVersion = appEntrypoint.match(/window\.RIM\s*=\s*Object\.freeze\(\{\s*version:\s*['"]([^'"]+)['"]/)?.[1];
  if (publicApiVersion !== packageJson.version) {
    report(`Public window.RIM version mismatch: expected ${packageJson.version}, found ${publicApiVersion || '(missing)'}`);
  }
  const readyEventVersion = appEntrypoint.match(/new CustomEvent\(['"]rim:ready['"],\s*\{\s*detail:\s*\{\s*version:\s*['"]([^'"]+)['"]/)?.[1];
  if (readyEventVersion !== packageJson.version) {
    report(`rim:ready event version mismatch: expected ${packageJson.version}, found ${readyEventVersion || '(missing)'}`);
  }

  const packageIteration = packageJson.version.match(/-iteration\.(\d+)$/)?.[1];
  if (!packageIteration) {
    report(`Package version must end with -iteration.N: ${packageJson.version}`);
  } else {
    const htmlPath = path.join(root, 'index.html');
    const html = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : '';
    const visibleIteration = html.match(/class=["']rim-build-version["'][^>]*>\s*RIM\s*·\s*4\.1\.8\s*·\s*Iteration\s+(\d+)/)?.[1];
    if (visibleIteration !== packageIteration) {
      report(`Visible build marker mismatch: expected Iteration ${packageIteration}, found ${visibleIteration || '(missing)'}`);
    }
    const cacheIterations = [...html.matchAll(/[?&]v=4\.1\.8\.(\d+)-(?:final\d+|push\d+)/g)].map(match => match[1]);
    if (!cacheIterations.length || cacheIterations.some(iteration => iteration !== packageIteration)) {
      report(`HTML asset cache versions do not all match package Iteration ${packageIteration}`);
    }
    const buildInfoPath = path.join(root, 'BUILD_INFO.txt');
    const buildInfo = fs.existsSync(buildInfoPath) ? fs.readFileSync(buildInfoPath, 'utf8') : '';
    if (!buildInfo.startsWith(`RIM 4.1.8 — Iteration ${packageIteration}`)) {
      report(`BUILD_INFO.txt marker mismatch: expected Iteration ${packageIteration}`);
    }
  }
} else {
  report('Missing src/app.js runtime entrypoint');
}

// Keep the manifest, lockfile root package and pinned cryptographic dependency
// in sync. A stale lockfile must fail before CI installs or builds the app.
const lockPath = path.join(root, 'package-lock.json');
if (!fs.existsSync(lockPath)) {
  report('Missing package-lock.json; reproducible npm ci is not possible');
} else {
  try {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    const lockedRoot = lock.packages?.[''];
    if (!lockedRoot) {
      report('package-lock.json is missing its root package entry');
    } else {
      if (lock.name !== packageJson.name || lockedRoot.name !== packageJson.name) {
        report('package-lock.json package name does not match package.json');
      }
      if (lock.version !== packageJson.version || lockedRoot.version !== packageJson.version) {
        report('package-lock.json version does not match package.json');
      }
      const parseVersion = value => String(value || '').split('.').slice(0, 3).map(part => Number.parseInt(part, 10));
      const atLeast = (value, minimum) => {
        const actual = parseVersion(value);
        const required = parseVersion(minimum);
        if (actual.length !== 3 || actual.some(part => !Number.isFinite(part))) return false;
        for (let index = 0; index < 3; index += 1) {
          if (actual[index] > required[index]) return true;
          if (actual[index] < required[index]) return false;
        }
        return true;
      };
      const lockedSupabase = lock.packages?.['node_modules/@supabase/supabase-js']?.version;
      const lockedAuth = lock.packages?.['node_modules/@supabase/auth-js']?.version;
      if (!atLeast(lockedSupabase, '2.50.0')) {
        report(`@supabase/supabase-js must be at least 2.50.0; found ${lockedSupabase || '(missing)'}`);
      }
      if (!atLeast(lockedAuth, '2.70.0')) {
        report(`@supabase/auth-js must be at least 2.70.0 to include the patched Auth SDK; found ${lockedAuth || '(missing)'}`);
      }

      for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
        const declared = packageJson[section] || {};
        const locked = lockedRoot[section] || {};
        for (const [name, version] of Object.entries(declared)) {
          if (locked[name] !== version) {
            report(`package-lock.json ${section} mismatch for ${name}: expected ${version}, found ${locked[name] || '(missing)'}`);
          }
        }
        for (const name of Object.keys(locked)) {
          if (!(name in declared)) report(`package-lock.json has undeclared root ${section}: ${name}`);
        }
      }
    }
  } catch (error) {
    report(`Invalid package-lock.json: ${error.message}`);
  }
}
if (packageJson.dependencies?.['@open-e2ee/signal-protocol-sdk'] !== '14.7.0') {
  report('Signal Protocol SDK must remain pinned to the verified 14.7.0 release');
}

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  const found = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...walk(absolute));
    else if (/\.(?:js|mjs)$/.test(entry.name)) found.push(absolute);
  }
  return found;
}

function walkSql(directory) {
  if (!fs.existsSync(directory)) return [];
  const found = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...walkSql(absolute));
    else if (entry.isFile() && entry.name.endsWith('.sql')) found.push(absolute);
  }
  return found;
}

function walkTypeScript(directory) {
  if (!fs.existsSync(directory)) return [];
  const found = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...walkTypeScript(absolute));
    else if (/\.(?:ts|tsx)$/.test(entry.name)) found.push(absolute);
  }
  return found;
}

const sourceFiles = [
  ...walk(path.join(root, 'src')),
  ...walk(path.join(root, 'scripts')),
  ...walk(path.join(root, 'tests')),
  // Bundler-generated chunks may contain dependency runtime shims such as
  // Function constructors. Security policy is enforced against authored source
  // modules above and against the unbundled legacy scripts; emitted chunks are
  // verified by build integrity and dependency pinning instead.
  ...walk(path.join(root, 'assets', 'js')).filter(file => !file.split(path.sep).includes('chunks'))
];

// Keep migration filenames unique and catch stale SQL fixture paths before the
// test runner reaches an opaque ENOENT failure.
const migrationsRoot = path.join(root, 'supabase', 'migrations');
const migrationNames = fs.existsSync(migrationsRoot)
  ? fs.readdirSync(migrationsRoot).filter(name => name.endsWith('.sql')).sort()
  : [];
const migrationVersions = new Map();
for (const name of migrationNames) {
  const match = /^(\d{14})_[a-z0-9][a-z0-9_]*\.sql$/.exec(name);
  if (!match) {
    report(`Invalid migration filename: ${name}`);
    continue;
  }
  if (migrationVersions.has(match[1])) {
    report(`Duplicate migration version ${match[1]}: ${migrationVersions.get(match[1])} and ${name}`);
  } else {
    migrationVersions.set(match[1], name);
  }
}
// Verify literal Supabase RPC calls against local SQL declarations in applied or
// staged sources. Staged declarations satisfy source-contract validation only;
// production migration counts below still include supabase/migrations exclusively.
// Dynamically computed RPC names are intentionally outside this static check.
const declaredRpcFunctions = new Set();
const stagedRoot = path.join(root, 'supabase', 'staged');
const stagedSqlFiles = walkSql(stagedRoot);
const sqlContractFiles = [
  ...migrationNames.map(name => path.join(migrationsRoot, name)),
  ...stagedSqlFiles
];
for (const file of sqlContractFiles) {
  const sql = fs.readFileSync(file, 'utf8');
  const declarationPattern = /\bcreate\s+(?:or\s+replace\s+)?function\s+(?:(?:public|private)\.)?([a-z_][a-z0-9_]*)\s*\(/gi;
  for (const match of sql.matchAll(declarationPattern)) {
    declaredRpcFunctions.add(match[1].toLowerCase());
  }
}
const rpcSourceFiles = [
  ...walk(path.join(root, 'src')),
  ...walk(path.join(root, 'assets', 'js')),
  ...walkTypeScript(path.join(root, 'supabase', 'functions'))
];
// Optional RPC fallbacks remain explicit while their forward migrations are local but pending production.
// Applied RPCs must be declared by executable SQL.
const optionalRpcFallbacks = new Map([
  ['rim_music_shared_tracks_ready', {
    source: 'src/features/local-music.js',
    marker: 'sharedAccessReady = !readiness?.error && readiness?.data === true',
    stagedMigration: 'supabase/archive/unapplied/20261208191600_rim_music_track_e2e_share_guard.sql'
  }],
  ['rim_touch_own_presence', {
    source: 'src/application/own-presence-controller.js',
    marker: '#legacyHeartbeatFallback',
    stagedMigration: 'supabase/migrations/20270101110000_rim_server_authoritative_presence.sql'
  }],
  ['rim_e2e_cancel_direct_invitation', {
    source: 'src/infrastructure/supabase/e2e-scope-repository.js',
    marker: 'async cancelDirectInvitation',
    stagedMigration: 'supabase/archive/unapplied/20261207010000_rim_e2e_direct_invitation_consent_guard.sql'
  }],
  ['rim_e2e_decline_direct_invitation', {
    source: 'src/infrastructure/supabase/e2e-scope-repository.js',
    marker: 'async declineDirectInvitation',
    stagedMigration: 'supabase/archive/unapplied/20261207010000_rim_e2e_direct_invitation_consent_guard.sql'
  }],
  ['rim_rin_issue_worker_token', {
    source: 'supabase/functions/rim-rin/index.ts',
    marker: 'rim_rin_issue_worker_token',
    stagedMigration: 'supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql'
  }],
  ['rim_rin_consume_worker_token', {
    source: 'supabase/functions/rim-rin/index.ts',
    marker: 'rim_rin_consume_worker_token',
    stagedMigration: 'supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql'
  }],
  ['rim_rin_claim_trigger', {
    source: 'supabase/functions/rim-rin/index.ts',
    marker: 'rim_rin_claim_trigger',
    stagedMigration: 'supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql'
  }],

  ['rim_exchange_create_market', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_exchange_create_market', stagedMigration: 'supabase/migrations/20261209043314_rim_exchange_v1.sql' }],
  ['rim_exchange_list_markets', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_exchange_list_markets', stagedMigration: 'supabase/migrations/20261209043314_rim_exchange_v1.sql' }],
  ['rim_exchange_order_book', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_exchange_order_book', stagedMigration: 'supabase/migrations/20261209043314_rim_exchange_v1.sql' }],
  ['rim_exchange_my_orders', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_exchange_my_orders', stagedMigration: 'supabase/migrations/20261209043314_rim_exchange_v1.sql' }],
  ['rim_exchange_place_limit_order', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_exchange_place_limit_order', stagedMigration: 'supabase/migrations/20261209043314_rim_exchange_v1.sql' }],
  ['rim_exchange_cancel_order', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_exchange_cancel_order', stagedMigration: 'supabase/migrations/20261209043314_rim_exchange_v1.sql' }],

  ['rim_mcp_check_rate_limit', { source: 'supabase/functions/rim-mcp/index.ts', marker: 'rim_mcp_check_rate_limit', stagedMigration: 'supabase/migrations/20261209045346_rim_mcp_v1.sql' }],
  ['rim_mcp_list_financial_accounts', { source: 'supabase/functions/rim-mcp/index.ts', marker: 'rim_mcp_list_financial_accounts', stagedMigration: 'supabase/migrations/20261209045346_rim_mcp_v1.sql' }],
  ['rim_mcp_list_exchange_markets', { source: 'supabase/functions/rim-mcp/index.ts', marker: 'rim_mcp_list_exchange_markets', stagedMigration: 'supabase/migrations/20261209045346_rim_mcp_v1.sql' }],
  ['rim_mcp_get_order_book', { source: 'supabase/functions/rim-mcp/index.ts', marker: 'rim_mcp_get_order_book', stagedMigration: 'supabase/migrations/20261209045346_rim_mcp_v1.sql' }],
  ['rim_mcp_my_orders', { source: 'supabase/functions/rim-mcp/index.ts', marker: 'rim_mcp_my_orders', stagedMigration: 'supabase/migrations/20261209045346_rim_mcp_v1.sql' }],
  ['rim_rin_get_trigger_context', {
    source: 'supabase/functions/rim-rin/index.ts',
    marker: 'rim_rin_get_trigger_context',
    stagedMigration: 'supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql'
  }],
  ['rim_rin_fail_trigger', {
    source: 'supabase/functions/rim-rin/index.ts',
    marker: 'rim_rin_fail_trigger',
    stagedMigration: 'supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql'
  }],
  ['rim_rin_complete_trigger', {
    source: 'supabase/functions/rim-rin/index.ts',
    marker: 'rim_rin_complete_trigger',
    stagedMigration: 'supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql'
  }],
  ['rim_finance_open_my_wallet', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_open_my_wallet', stagedMigration: 'supabase/migrations/20261209024610_rim_financial_core_v1.sql' }],
  ['rim_finance_my_accounts', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_my_accounts', stagedMigration: 'supabase/migrations/20261209024610_rim_financial_core_v1.sql' }],
  ['rim_finance_my_transactions', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_my_transactions', stagedMigration: 'supabase/migrations/20261209024610_rim_financial_core_v1.sql' }],
  ['rim_finance_transfer', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_transfer', stagedMigration: 'supabase/migrations/20261209024610_rim_financial_core_v1.sql' }],
  ['rim_finance_create_hold', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_create_hold', stagedMigration: 'supabase/migrations/20261209024610_rim_financial_core_v1.sql' }],
  ['rim_finance_release_my_hold', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_release_my_hold', stagedMigration: 'supabase/migrations/20261209024610_rim_financial_core_v1.sql' }],
  ['rim_finance_create_currency', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_create_currency', stagedMigration: 'supabase/migrations/20261209024610_rim_financial_core_v1.sql' }],
  ['rim_finance_issue_to_user', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_issue_to_user', stagedMigration: 'supabase/migrations/20261209024610_rim_financial_core_v1.sql' }],
  ['rim_finance_create_my_currency', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_create_my_currency', stagedMigration: 'supabase/archive/unapplied/20261216110000_rim_user_owned_currencies_v1.sql' }],
  ['rim_finance_my_issued_currencies', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_my_issued_currencies', stagedMigration: 'supabase/archive/unapplied/20261216110000_rim_user_owned_currencies_v1.sql' }],
  ['rim_finance_issue_my_currency', { source: 'src/infrastructure/supabase/financial-ledger-repository.js', marker: 'rim_finance_issue_my_currency', stagedMigration: 'supabase/archive/unapplied/20261216110000_rim_user_owned_currencies_v1.sql' }],
  ['rim_rin_mutate_message_version', {
    source: 'supabase/functions/rim-rin/index.ts',
    marker: 'rim_rin_mutate_message_version',
    stagedMigration: 'supabase/archive/unapplied/20261217090000_rim_rin_message_versions_atomic_rpc.sql'
  }],
  ['rim_rin_get_trigger_context', {
    source: 'supabase/functions/rim-rin/index.ts',
    marker: 'rim_rin_get_trigger_context',
    stagedMigration: 'supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql'
  }]
]);;
const rpcReferences = new Map();
 const literalRpcPattern = /\.rpc\s*\(\s*(['"])([a-z_][a-z0-9_]*)\1/gi;
for (const file of rpcSourceFiles) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(literalRpcPattern)) {
    const functionName = match[2].toLowerCase();
    if (!rpcReferences.has(functionName)) rpcReferences.set(functionName, new Set());
    rpcReferences.get(functionName).add(path.relative(root, file).split(path.sep).join('/'));
  }
}
for (const [functionName, callers] of rpcReferences) {
  if (!declaredRpcFunctions.has(functionName)) {
    const fallback = optionalRpcFallbacks.get(functionName);
    if (!fallback) {
      report(`Supabase RPC has no local SQL function declaration: ${functionName} (called by ${[...callers].join(', ')})`);
      continue;
    }
    const fallbackPath = path.join(root, fallback.source);
    const migrationPath = path.join(root, fallback.stagedMigration);
    if (!fs.existsSync(fallbackPath)
      || !fs.readFileSync(fallbackPath, 'utf8').includes(fallback.marker)
      || !fs.existsSync(migrationPath)
      || !fs.readFileSync(migrationPath, 'utf8').includes(`function public.${functionName}`)) {
      report(`Optional RPC fallback contract is incomplete: ${functionName}`);
    }
  }
}

for (const file of walk(path.join(root, 'tests'))) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(/supabase\/(?:migrations|staged|archive\/(?:unapplied|unmapped))\/[A-Za-z0-9_.-]+\.sql/g)) {
    if (!fs.existsSync(path.join(root, match[0]))) {
      report(`Missing SQL test fixture ${match[0]} referenced by ${path.relative(root, file)}`);
    }
  }
}

const migrationLedgerPath = path.join(root, 'supabase', 'PRODUCTION_MIGRATION_LEDGER_2026-11-30.json');
if (!fs.existsSync(migrationLedgerPath)) {
  report('Missing production migration ledger snapshot');
} else {
  try {
    const ledger = JSON.parse(fs.readFileSync(migrationLedgerPath, 'utf8'));
    const entries = Array.isArray(ledger.migrations) ? ledger.migrations : [];
    const byVersion = new Map();
    for (const entry of entries) {
      if (byVersion.has(entry.version)) report(`Duplicate production ledger version: ${entry.version}`);
      byVersion.set(entry.version, entry);
    }
    const pendingEntries = Array.isArray(ledger.pending_local_migrations) ? ledger.pending_local_migrations : [];
    const pendingByVersion = new Map();
    for (const entry of pendingEntries) {
      if (pendingByVersion.has(entry.version)) report(`Duplicate pending local migration version: ${entry.version}`);
      pendingByVersion.set(entry.version, entry);
    }
    const localPendingVersions = [];
    for (const name of migrationNames) {
      const version = name.slice(0, 14);
      const expectedPath = `supabase/migrations/${name}`;
      const entry = byVersion.get(version);
      if (entry) {
        if (entry.source_status !== 'present' || entry.source_path !== expectedPath) {
          report(`Applied migration source is not reconciled with production ledger: ${name}`);
        }
        continue;
      }
      const pending = pendingByVersion.get(version);
      if (!pending || pending.source_status !== 'pending' || pending.source_path !== expectedPath || pending.name !== name.slice(15, -4) || !String(pending.reason || '').trim()) {
        report(`Migration is not reconciled with production ledger or explicit pending list: ${name}`);
      } else {
        localPendingVersions.push(version);
      }
    }
    for (const entry of entries) {
      if (entry.source_status === 'present' && (!entry.source_path || !fs.existsSync(path.join(root, entry.source_path)))) {
        report(`Production ledger source file is missing: ${entry.version} ${entry.name}`);
      }
      if (entry.source_status === 'missing' && entry.source_path !== null) {
        report(`Missing-source ledger entry must not claim a local path: ${entry.version}`);
      }
    }
    for (const entry of pendingEntries) {
      if (byVersion.has(entry.version) || !entry.source_path || !fs.existsSync(path.join(root, entry.source_path))) {
        report(`Pending migration entry conflicts with applied ledger or missing source: ${entry.version}`);
      }
    }
    const presentCount = entries.filter(entry => entry.source_status === 'present').length;
    const missingCount = entries.filter(entry => entry.source_status === 'missing').length;
    const pendingCount = pendingEntries.length;
    const declaredPending = [...(ledger.unregistered_local_migration_versions || [])].map(String).sort();
    if (JSON.stringify(declaredPending) !== JSON.stringify([...localPendingVersions].sort())) {
      report('Production ledger pending migration version list is stale');
    }
    const legacyDeclaredPending = [...(ledger.unregistered_local_versions || [])].map(String).sort();
    if (JSON.stringify(legacyDeclaredPending) !== JSON.stringify([...localPendingVersions].sort())) {
      report('Production ledger unregistered local version list is stale');
    }
    if (ledger.pending_local_migration_count !== pendingCount || pendingCount !== localPendingVersions.length) {
      report('Production ledger pending migration count is stale');
    }
    if (ledger.production_applied_migration_count !== entries.length) {
      report('Production migration ledger count does not match its applied entries');
    }
    if (ledger.repository_migration_file_count !== migrationNames.length || ledger.exact_version_matches !== presentCount) {
      report('Production migration ledger repository counts are stale');
    }
    if (ledger.applied_migrations_missing_local_source !== missingCount) {
      report('Production migration ledger missing-source count is stale');
    }
    if ((missingCount > 0 || pendingCount > 0) && ledger.db_push_allowed !== false) {
      report('Production db push must remain blocked while historical sources are missing or local migrations are pending');
    }
    for (const archivedPath of ledger.archived_source_snapshots || []) {
      if (!archivedPath.startsWith('supabase/archive/') || !fs.existsSync(path.join(root, archivedPath))) {
        report(`Missing or invalid archived SQL source snapshot: ${archivedPath}`);
      }
    }
    if (ledger.archived_source_snapshot_count !== (ledger.archived_source_snapshots || []).length) {
      report('Archived migration snapshot count is stale');
    }
    // Keep the human-facing current-status page aligned with the machine-readable
    // migration ledger. Historical audit snapshots elsewhere in the document remain
    // untouched; this check targets the explicit current-state summary line only.
    const currentStatusPath = path.join(root, 'docs', 'CURRENT_STATUS.md');
    if (!fs.existsSync(currentStatusPath)) {
      report('Missing docs/CURRENT_STATUS.md migration-ledger summary');
    } else {
      const currentStatus = fs.readFileSync(currentStatusPath, 'utf8');
      const statusLine = currentStatus.match(/^- Production migration ledger: (\d+) applied production migrations; (\d+) local SQL sources; (\d+) exact version matches(?:; \d+ pending migrations?)?; db push (blocked|allowed)\.$/m);
      if (!statusLine) {
        report('docs/CURRENT_STATUS.md is missing its canonical production migration ledger summary');
      } else {
        const expectedPushState = ledger.db_push_allowed === true ? 'allowed' : 'blocked';
        const actual = statusLine.slice(1, 5);
        const expected = [
          String(ledger.production_applied_migration_count),
          String(ledger.repository_migration_file_count),
          String(ledger.exact_version_matches),
          expectedPushState
        ];
        if (actual.some((value, index) => value !== expected[index])) {
          report(`docs/CURRENT_STATUS.md migration ledger summary is stale: expected ${expected.join('/')}, found ${actual.join('/')}`);
        }
      }
    }
  } catch (error) {
    report(`Invalid production migration ledger: ${error.message}`);
  }
}

// Telegram Edge Function helpers are split into a pure module so the
// MIME fallback remains testable and cannot silently reference a private map.
const telegramBridgePath = path.join(root, 'supabase', 'functions', 'telegram-channel-bridge', 'index.ts');
const telegramMediaPath = path.join(root, 'supabase', 'functions', 'telegram-channel-bridge', 'telegram-media.js');
if (fs.existsSync(telegramBridgePath) && fs.existsSync(telegramMediaPath)) {
  const telegramBridge = fs.readFileSync(telegramBridgePath, 'utf8');
  const telegramMedia = fs.readFileSync(telegramMediaPath, 'utf8');
  if (telegramBridge.includes('MIME_BY_EXTENSION[extension]')) {
    report('Telegram Edge Function must use the exported MIME helper, not a private MIME map');
  }
  if (telegramBridge.includes('mimeTypeForExtension(extension)') &&
      !telegramMedia.includes('export function mimeTypeForExtension')) {
    report('Telegram media helper does not export mimeTypeForExtension');
  }
  if (!telegramBridge.includes('AbortSignal.timeout(8000)')) {
    report('Telegram Bot API requests must have an explicit timeout');
  }
  if (!telegramBridge.includes('p_limit: 10') || !telegramBridge.includes('Promise.all((jobs ?? []).map')) {
    report('Telegram notification dispatch must use bounded concurrent batches');
  }
}

for (const file of sourceFiles) {
  const source = fs.readFileSync(file, 'utf8');
  if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(source)) {
    report(`Forbidden dynamic execution: ${path.relative(root, file)}`);
  }
}

// The architecture map is a complete inventory, not merely a list of selected files.
const mapPath = path.join(root, 'RIM_MODULE_MAP.json');
if (!fs.existsSync(mapPath)) {
  report('Missing RIM_MODULE_MAP.json');
} else {
  let moduleMap;
  try {
    const moduleMapSource = fs.readFileSync(mapPath, 'utf8');
    const iterationKeys = [...moduleMapSource.matchAll(/^  "(iteration_\d+)"\s*:/gm)].map(match => match[1]);
    const seenIterationKeys = new Set();
    for (const key of iterationKeys) {
      if (seenIterationKeys.has(key)) report(`Duplicate top-level architecture iteration key: ${key}`);
      seenIterationKeys.add(key);
    }
    moduleMap = JSON.parse(moduleMapSource);
  } catch (error) {
    report(`Invalid RIM_MODULE_MAP.json: ${error.message}`);
  }

  if (moduleMap) {
    const mapped = new Map();
    for (const [layer, entries] of Object.entries(moduleMap.layers || {})) {
      if (!Array.isArray(entries)) {
        report(`Architecture layer must be an array: ${layer}`);
        continue;
      }
      for (const entry of entries) {
        if (mapped.has(entry)) report(`Duplicate module map entry: ${entry} (${mapped.get(entry)} and ${layer})`);
        mapped.set(entry, layer);
        if (!fs.existsSync(path.join(root, entry))) report(`Missing module map entry: ${entry}`);
      }
    }

    const actualModules = walk(path.join(root, 'src'))
      .map(file => path.relative(root, file).split(path.sep).join('/'));
    for (const file of actualModules) {
      if (!mapped.has(file)) report(`Unmapped source module: ${file}`);
    }
    for (const file of mapped.keys()) {
      if (file.startsWith('src/') && !actualModules.includes(file)) {
        report(`Stale source module map entry: ${file}`);
      }
    }
    if (moduleMap.version !== packageJson.version) {
      report(`Module map version is stale: ${moduleMap.version || '(missing)'}`);
    }

    // The architecture map is operational documentation: its production migration
    // counters must agree with the reconciled source-of-truth ledger.
    const documentedLedger = moduleMap.verification?.production_migration_ledger;
    if (!documentedLedger || typeof documentedLedger !== 'object') {
      report('Architecture map is missing structured production migration verification');
    } else {
      try {
        const ledger = JSON.parse(fs.readFileSync(migrationLedgerPath, 'utf8'));
        const expected = {
          applied: ledger.production_applied_migration_count,
          repository_sources: ledger.repository_migration_file_count,
          exact_matches: ledger.exact_version_matches,
          missing_sources: ledger.applied_migrations_missing_local_source,
          duplicate_local_versions: (ledger.duplicate_local_versions || []).length,
          unregistered_local_versions: (ledger.unregistered_local_versions || []).length,
          pending_local_versions: (ledger.pending_local_migrations || []).length,
          db_push_allowed: ledger.db_push_allowed
        };
        for (const [key, value] of Object.entries(expected)) {
          if (documentedLedger[key] !== value) {
            report(`Architecture map production migration counter is stale: ${key} (expected ${value}, found ${documentedLedger[key] ?? '(missing)'})`);
          }
        }
      } catch (error) {
        report(`Unable to verify architecture map migration counters: ${error.message}`);
      }
    }
  }
}

// Enforce the most important dependency boundaries without requiring a build system.
const forbiddenImports = [
  { layer: 'domain', pattern: /^src\/(?:core|application|infrastructure|features|compatibility)\//, reason: 'domain must remain framework- and infrastructure-independent' },
  { layer: 'core', pattern: /^src\/(?:application|infrastructure|features|compatibility)\//, reason: 'core must not depend on outer layers' },
  { layer: 'infrastructure', pattern: /^src\/(?:application|features|compatibility)\//, reason: 'infrastructure must implement boundaries, not depend on use cases or UI' }
];
const importPattern = /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
for (const file of walk(path.join(root, 'src'))) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  const layer = relative.split('/')[1];
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(importPattern)) {
    const specifier = match[1];
    if (!specifier.startsWith('.')) continue;
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier));
    const rule = forbiddenImports.find(item => item.layer === layer && item.pattern.test(target));
    if (rule) report(`Dependency boundary violation in ${relative}: ${specifier} (${rule.reason})`);
  }
}

// Resolve local HTML assets. External URLs, fragments, data URLs and root-relative URLs are intentionally skipped.
const htmlPath = path.join(root, 'index.html');
if (!fs.existsSync(htmlPath)) report('Missing index.html');
else {
  const html = fs.readFileSync(htmlPath, 'utf8');
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const reference = match[1];
    if (/^(?:https?:|#|data:|\/|mailto:|tel:)/i.test(reference) || reference.includes('${')) continue;
    const localPath = reference.split(/[?#]/, 1)[0];
    if (!localPath) continue;
    if (!fs.existsSync(path.join(root, localPath))) {
      // Browser bundles are generated by build:cloudflare. Older lightweight
      // integrity workflows run before that build, so validate the source
      // entrypoint here and let the dedicated build check the emitted asset.
      const generatedSources = new Map([
        ['assets/js/rim-auth-entrypoint.js', 'src/application/auth-entrypoint.js']
      ]);
      const sourcePath = generatedSources.get(localPath.replace(/^\.\//, ''));
      if (!sourcePath || !fs.existsSync(path.join(root, sourcePath))) {
        report(`Missing local HTML asset: ${reference}`);
      }
    }
  }
}

// Count src/ innerHTML review risks (interpolation without escape helper nearby).
const SAFE_ESC = /escapeHtml|escapeAttr|escapeJsString|escHtml|\besc\b|sanitizeHtml|CSS\.escape/;
function countSrcInnerHtmlReview() {
  let review = 0;
  const srcRoot = path.join(root, 'src');
  const files = walk(srcRoot);
  for (const file of files) {
    const lines = fs.readFileSync(file, 'utf8').split(/\n/);
    lines.forEach((line, i) => {
      if (!/innerHTML\s*=/.test(line) && !/\.innerHTML\s*\+=/.test(line)) return;
      const window = lines.slice(Math.max(0, i - 1), Math.min(lines.length, i + 4)).join('\n');
      if (/\$\{/.test(window) && !SAFE_ESC.test(window)) review += 1;
    });
  }
  return review;
}
const reviewCount = countSrcInnerHtmlReview();
if (reviewCount > 12) {
  report(`Too many src/ innerHTML review sites: ${reviewCount} (budget 12)`);
}

if (failures.length) {
  for (const failure of failures) console.error(`Project check failed: ${failure}`);
  process.exit(1);
}

const moduleCount = walk(path.join(root, 'src')).length;
const legacyCount = fs.existsSync(path.join(root, 'assets/js/legacy'))
  ? fs.readdirSync(path.join(root, 'assets/js/legacy')).filter(name => name.endsWith('.js')).length
  : 0;
console.log(`Project check passed: ${moduleCount} mapped source modules; ${legacyCount} legacy scripts; dependency boundaries, lockfile consistency, pinned Signal SDK, migration inventory, SQL fixtures and local HTML assets verified.`);
