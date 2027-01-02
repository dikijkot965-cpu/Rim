import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const checkOnly = process.argv.includes('--check');

const modules = [
  ['src/security/e2e/e2e-timeline-adapter.ts', 'src/security/e2e/e2e-timeline-adapter.js'],
  ['src/security/e2e/scope-policy.ts', 'src/security/e2e/scope-policy.js'],
  ['src/security/e2e/protocol-provider.ts', 'src/security/e2e/protocol-provider.js'],
  ['src/security/e2e/media-crypto.ts', 'src/security/e2e/media-crypto.js'],
  ['src/security/e2e/e2e-diagnostics-reporter.ts', 'src/security/e2e/e2e-diagnostics-reporter.js'],
  ['src/infrastructure/supabase/e2e-scope-repository.ts', 'src/infrastructure/supabase/e2e-scope-repository.js'],
  ['src/infrastructure/supabase/e2e-device-repository.ts', 'src/infrastructure/supabase/e2e-device-repository.js'],
  ['src/features/android-music-bridge.ts', 'src/features/android-music-bridge.js'],
  ['src/features/music-provider-registry.ts', 'src/features/music-provider-registry.js'],
  ['src/features/music-media-converter.ts', 'src/features/music-media-converter.js'],
  ['src/features/audius-catalog.ts', 'src/features/audius-catalog.js'],
  ['src/features/youtube-music-catalog.ts', 'src/features/youtube-music-catalog.js'],
  ['src/features/musicbrainz-metadata-catalog.ts', 'src/features/musicbrainz-metadata-catalog.js'],
  ['src/application/rim-mcp-oauth-bridge.ts', 'src/application/rim-mcp-oauth-bridge.js'],
  ['src/core/container.ts', 'src/core/container.js'],
  ['src/core/errors.ts', 'src/core/errors.js'],
  ['src/core/config.ts', 'src/core/config.js'],
  ['src/core/auth-state-subscription.ts', 'src/core/auth-state-subscription.js'],
  ['src/core/health.ts', 'src/core/health.js'],
  ['src/core/html.ts', 'src/core/html.js'],
  ['src/core/result.ts', 'src/core/result.js'],
  ['src/core/disposable-scope.ts', 'src/core/disposable-scope.js'],
  ['src/core/logger.ts', 'src/core/logger.js'],
  ['src/core/global-lease.ts', 'src/core/global-lease.js'],
  ['src/domain/auth-credentials.ts', 'src/domain/auth-credentials.js'],
  ['src/domain/username.ts', 'src/domain/username.js'],
  ['src/domain/recovery-phrase.ts', 'src/domain/recovery-phrase.js'],
  ['src/domain/currency.ts', 'src/domain/currency.js'],
  ['src/domain/banking.ts', 'src/domain/banking.js'],
  ['src/domain/banking-operations.ts', 'src/domain/banking-operations.js'],
  ['src/domain/exchange-order-book.ts', 'src/domain/exchange-order-book.js'],
  ['src/domain/ledger.ts', 'src/domain/ledger.js'],
  ['src/domain/financial-account.ts', 'src/domain/financial-account.js'],
  ['src/core/event-bus.ts', 'src/core/event-bus.js'],
  ['src/domain/message.ts', 'src/domain/message.js'],
  ['src/domain/outbox.ts', 'src/domain/outbox.js'],
  ['src/application/message-outbox-service.ts', 'src/application/message-outbox-service.js'],
  ['src/application/offline-message-cache.ts', 'src/application/offline-message-cache.js'],
  ['src/application/message-command-service.ts', 'src/application/message-command-service.js'],
  ['src/application/message-send-queue-service.ts', 'src/application/message-send-queue-service.js'],
  ['src/application/e2e-message-outbox-service.ts', 'src/application/e2e-message-outbox-service.js'],
  ['src/application/message-search-controller.ts', 'src/application/message-search-controller.js'],
  ['src/application/message-timeline-controller.ts', 'src/application/message-timeline-controller.js'],
  ['src/application/forward-message-service.ts', 'src/application/forward-message-service.js'],
  ['src/application/pinned-messages-controller.ts', 'src/application/pinned-messages-controller.js'],
  ['src/application/read-receipt-controller.ts', 'src/application/read-receipt-controller.js'],
  ['src/application/typing-presence-controller.ts', 'src/application/typing-presence-controller.js'],
  ['src/application/conversation-open-service.ts', 'src/application/conversation-open-service.js'],
  ['src/application/conversation-list-controller.ts', 'src/application/conversation-list-controller.js'],
  ['src/application/conversation-state-controller.ts', 'src/application/conversation-state-controller.js'],
  ['src/application/message-list-renderer.ts', 'src/application/message-list-renderer.js'],
  ['src/application/message-decorations-controller.ts', 'src/application/message-decorations-controller.js'],
  ['src/application/voice-message-controller.ts', 'src/application/voice-message-controller.js'],
  ['src/application/conversation-shell-controller.ts', 'src/application/conversation-shell-controller.js'],
  ['src/application/own-presence-controller.ts', 'src/application/own-presence-controller.js'],
  ['src/application/connection-status-controller.ts', 'src/application/connection-status-controller.js'],
  ['src/application/peer-avatar-service.ts', 'src/application/peer-avatar-service.js'],
  ['src/application/paint-direct-peer-header.ts', 'src/application/paint-direct-peer-header.js'],
  ['src/application/resolve-chat-header.ts', 'src/application/resolve-chat-header.js'],
  ['src/application/legacy-entrypoint-registry.ts', 'src/application/legacy-entrypoint-registry.js'],
  ['src/application/financial-recipient-resolver.ts', 'src/application/financial-recipient-resolver.js'],
  ['src/application/shell-page-controller.ts', 'src/application/shell-page-controller.js'],
  ['src/application/community-creation-service.ts', 'src/application/community-creation-service.js'],
  ['src/application/feed-post-command-service.ts', 'src/application/feed-post-command-service.js'],
  ['src/application/appearance-preferences-service.ts', 'src/application/appearance-preferences-service.js'],
  ['src/application/block-list-service.ts', 'src/application/block-list-service.js'],
  ['src/application/notification-preferences-service.ts', 'src/application/notification-preferences-service.js'],
  ['src/application/privacy-settings-service.ts', 'src/application/privacy-settings-service.js'],
  ['src/application/member-card-controller.ts', 'src/application/member-card-controller.js'],
  ['src/application/navigation-section-controller.ts', 'src/application/navigation-section-controller.js'],
  ['src/application/reply-target-controller.ts', 'src/application/reply-target-controller.js'],
  ['src/application/profile-realtime-controller.ts', 'src/application/profile-realtime-controller.js'],
  ['src/application/avatar-image-processor.ts', 'src/application/avatar-image-processor.js'],
  ['src/application/session-lifecycle-service.ts', 'src/application/session-lifecycle-service.js'],
  ['src/application/auth-form-controller.ts', 'src/application/auth-form-controller.js'],
  ['src/application/auth-entrypoint.ts', 'src/application/auth-entrypoint.js'],
  ['src/application/telegram-auth-service.ts', 'src/application/telegram-auth-service.js'],
  ['src/application/direct-chat-service.ts', 'src/application/direct-chat-service.js'],
  ['src/application/compose-chat-service.ts', 'src/application/compose-chat-service.js'],
  ['src/application/report-service.ts', 'src/application/report-service.js'],
  ['src/application/recovery-codes-service.ts', 'src/application/recovery-codes-service.js'],
  ['src/application/channel-feed-formatters.ts', 'src/application/channel-feed-formatters.js'],
  ['src/application/channel-settings-renderer.ts', 'src/application/channel-settings-renderer.js'],
  ['src/application/channel-settings-controller.ts', 'src/application/channel-settings-controller.js'],
  ['src/application/channel-feed-input-policy.ts', 'src/application/channel-feed-input-policy.js'],
  ['src/application/channel-tab-policy.ts', 'src/application/channel-tab-policy.js'],
  ['src/application/channel-plaintext-policy.ts', 'src/application/channel-plaintext-policy.js'],
  ['src/application/channel-feed-render-utils.ts', 'src/application/channel-feed-render-utils.js'],
  ['src/application/channel-media-renderer.ts', 'src/application/channel-media-renderer.js'],
  ['src/application/channel-publication-renderer.ts', 'src/application/channel-publication-renderer.js'],
  ['src/application/channel-create-controller.ts', 'src/application/channel-create-controller.js'],
  ['src/application/viewport-controller.ts', 'src/application/viewport-controller.js'],
  ['src/application/conversation-navigation-controller.ts', 'src/application/conversation-navigation-controller.js'],
  ['src/application/conversation-open-coordinator.ts', 'src/application/conversation-open-coordinator.js'],
  ['src/application/tabbar-controller.ts', 'src/application/tabbar-controller.js'],
  ['src/application/profile-controller.ts', 'src/application/profile-controller.js'],
  ['src/application/profile-controller-runtime.ts', 'src/application/profile-controller-runtime.js'],
  ['src/application/app-bootstrap-controller.ts', 'src/application/app-bootstrap-controller.js'],
  ['src/application/app-bootstrap-controller-runtime.ts', 'src/application/app-bootstrap-controller-runtime.js'],
  ['src/application/device-lock-service.ts', 'src/application/device-lock-service.js'],
  ['src/application/device-lock-service-runtime.ts', 'src/application/device-lock-service-runtime.js'],
  ['src/application/search-controller.ts', 'src/application/search-controller.js'],
  ['src/application/search-controller-runtime.ts', 'src/application/search-controller-runtime.js'],
  ['src/application/channel-command-service.ts', 'src/application/channel-command-service.js'],
  ['src/application/channel-directory-controller.ts', 'src/application/channel-directory-controller.js'],
  ['src/application/financial-core-service.ts', 'src/application/financial-core-service.js'],
  ['src/domain/delivery.ts', 'src/domain/delivery.js'],
  ['src/domain/connection.ts', 'src/domain/connection.js'],
  ['src/domain/conversation.ts', 'src/domain/conversation.js'],
  ['src/domain/channel.ts', 'src/domain/channel.js'],
  ['src/domain/membership.ts', 'src/domain/membership.js'],
  ['src/infrastructure/supabase/message-repository.ts', 'src/infrastructure/supabase/message-repository.js'],
  ['src/infrastructure/supabase/conversation-repository.ts', 'src/infrastructure/supabase/conversation-repository.js'],
  ['src/domain/send-policy.ts', 'src/domain/send-policy.js'],
  ['src/domain/money.ts', 'src/domain/money.js'],
  ['src/domain/music-track.ts', 'src/domain/music-track.js'],
  ['src/domain/music-statistics.ts', 'src/domain/music-statistics.js'],
  ['src/domain/marketplace-product.ts', 'src/domain/marketplace-product.js'],
  ['src/domain/username-marketplace.ts', 'src/domain/username-marketplace.js'],
  ['src/domain/central-bank-policy.ts', 'src/domain/central-bank-policy.js'],
  ['src/application/central-bank-policy-service.ts', 'src/application/central-bank-policy-service.js'],
  ['src/infrastructure/supabase/central-bank-policy-repository.ts', 'src/infrastructure/supabase/central-bank-policy-repository.js'],
  ['src/application/banking-service.ts', 'src/application/banking-service.js'],
  ['src/infrastructure/supabase/banking-repository.ts', 'src/infrastructure/supabase/banking-repository.js'],
  ['src/application/username-market-service.ts', 'src/application/username-market-service.js'],
  ['src/infrastructure/supabase/username-market-repository.ts', 'src/infrastructure/supabase/username-market-repository.js'],
  ['src/application/marketplace-service.ts', 'src/application/marketplace-service.js'],
  ['src/infrastructure/supabase/marketplace-repository.ts', 'src/infrastructure/supabase/marketplace-repository.js'],
  ['src/domain/channel-securities.ts', 'src/domain/channel-securities.js'],
  ['src/application/channel-securities-service.ts', 'src/application/channel-securities-service.js'],
  ['src/infrastructure/supabase/channel-securities-repository.ts', 'src/infrastructure/supabase/channel-securities-repository.js'],
  ['src/infrastructure/supabase/financial-ledger-repository.ts', 'src/infrastructure/supabase/financial-ledger-repository.js'],
  ['src/application/zladen-bot-service.ts', 'src/application/zladen-bot-service.js'],
  ['src/infrastructure/supabase/group-directory-repository.ts', 'src/infrastructure/supabase/group-directory-repository.js'],
  ['src/application/group-directory-controller.ts', 'src/application/group-directory-controller.js'],
  ['src/application/group-command-service.ts', 'src/application/group-command-service.js'],
  ['src/application/group-settings-controller.ts', 'src/application/group-settings-controller.js'],
  ['src/application/imperial-cabinet-controller.ts', 'src/application/imperial-cabinet-controller.js'],
  ['src/application/imperial-session-controller.ts', 'src/application/imperial-session-controller.js'],
  ['src/application/zladen-settings-controller.ts', 'src/application/zladen-settings-controller.js'],
  ['src/application/admin-command-service.ts', 'src/application/admin-command-service.js'],
  ['src/application/imperial-features-controller.ts', 'src/application/imperial-features-controller.js'],
  ['src/application/calls-placeholder-controller.ts', 'src/application/calls-placeholder-controller.js'],
  ['src/application/shell-modal-controller.ts', 'src/application/shell-modal-controller.js'],
  ['src/application/zladen-group-console-controller.ts', 'src/application/zladen-group-console-controller.js'],
  ['src/application/bot-platform-controller.ts', 'src/application/bot-platform-controller.js'],
  ['src/application/navigation-pages-controller.ts', 'src/application/navigation-pages-controller.js'],
  ['src/application/settings-shell-controller.ts', 'src/application/settings-shell-controller.js'],
  // Read-only profile/group projections and chat-info presentation controller.
  ['src/infrastructure/supabase/profile-repository.ts', 'src/infrastructure/supabase/profile-repository.js'],
  ['src/infrastructure/supabase/group-repository.ts', 'src/infrastructure/supabase/group-repository.js'],
  ['src/application/chat-info-controller.ts', 'src/application/chat-info-controller.js'],
  // Scoped MCP management service and settings UI controller.
  ['src/application/mcp-connection-service.ts', 'src/application/mcp-connection-service.js'],
  ['src/application/mcp-connection-controller.ts', 'src/application/mcp-connection-controller.js'],
  // Read-only channel projections and strict compatibility/E2E marker boundaries.
  ['src/infrastructure/supabase/channel-repository.ts', 'src/infrastructure/supabase/channel-repository.js'],
  ['src/infrastructure/supabase/channel-settings-repository.ts', 'src/infrastructure/supabase/channel-settings-repository.js'],
  ['src/infrastructure/supabase/channel-profile-details.ts', 'src/infrastructure/supabase/channel-profile-details.js'],
  ['src/infrastructure/supabase/channel-feed-enrichment.ts', 'src/infrastructure/supabase/channel-feed-enrichment.js'],
  ['src/infrastructure/supabase/channel-admin-read-model.ts', 'src/infrastructure/supabase/channel-admin-read-model.js'],
  ['src/infrastructure/supabase/channel-comments-read-model.ts', 'src/infrastructure/supabase/channel-comments-read-model.js'],
  ['src/infrastructure/supabase/channel-scheduled-posts.ts', 'src/infrastructure/supabase/channel-scheduled-posts.js'],
  ['src/infrastructure/supabase/channel-posts-search-read-model.ts', 'src/infrastructure/supabase/channel-posts-search-read-model.js'],
  ['src/infrastructure/supabase/channel-feed-repository.ts', 'src/infrastructure/supabase/channel-feed-repository.js'],
  ['src/compatibility/legacy-bridge.ts', 'src/compatibility/legacy-bridge.js'],
  ['src/security/e2e/e2e-lab-marker.ts', 'src/security/e2e/e2e-lab-marker.js'],
  ['src/application/composer-chrome-controller.ts', 'src/application/composer-chrome-controller.js'],
  ['src/application/channel-directory-controller-runtime.ts', 'src/application/channel-directory-controller-runtime.js'],
  ['src/composition/message-timeline-surface.ts', 'src/composition/message-timeline-surface.js'],
  ['src/composition/message-commands-surface.ts', 'src/composition/message-commands-surface.js'],
  ['src/composition/chat-audience.ts', 'src/composition/chat-audience.js'],
  ['src/application/report-service-runtime.ts', 'src/application/report-service-runtime.js'],
  ['src/application/recovery-codes-service-runtime.ts', 'src/application/recovery-codes-service-runtime.js'],
  ['src/composition/feed-surface.ts', 'src/composition/feed-surface.js'],
  ['src/composition/legacy-entrypoint-surface.ts', 'src/composition/legacy-entrypoint-surface.js'],
  ['src/composition/conversation-session-surface.ts', 'src/composition/conversation-session-surface.js'],
  ['src/composition/chat-runtime-surface.ts', 'src/composition/chat-runtime-surface.js'],
  ['src/composition/channels-surface.ts', 'src/composition/channels-surface.js'],
  ['src/composition/groups-surface.ts', 'src/composition/groups-surface.js'],
  ['src/composition/conversation-open-surface.ts', 'src/composition/conversation-open-surface.js'],
  ['src/composition/features-surface.ts', 'src/composition/features-surface.js'],
  ['src/composition/social-surface.ts', 'src/composition/social-surface.js'],
  ['src/composition/community-creation-surface.ts', 'src/composition/community-creation-surface.js'],
  ['src/features/favorites-workspace.ts', 'src/features/favorites-workspace.js']
];

let failed = false;
for (const [sourcePath, outputPath] of modules) {
  const source = fs.readFileSync(path.join(root, sourcePath), 'utf8');
  const transformed = esbuild.transformSync(source, {
    loader: 'ts',
    format: 'esm',
    target: 'es2022',
    legalComments: 'none',
    sourcemap: false,
    sourcefile: sourcePath
  });
  // Keep the browser/Node ESM compatibility surface on .js specifiers. The
  // TypeScript source uses explicit .ts imports for strict compiler resolution.
  const javascript = transformed.code.replace(
    /(["'])(\.\.?\/[^"']+)\.ts\1/g,
    (_match, quote, specifier) => `${quote}${specifier}.js${quote}`
  );
  if (/from\s*['"][^'"]+\.ts['"]/.test(javascript)) {
    throw new Error(`Unrewritten TypeScript import in generated module: ${outputPath}`);
  }

  const destination = path.join(root, outputPath);
  if (checkOnly) {
    const current = fs.existsSync(destination) ? fs.readFileSync(destination, 'utf8') : '';
    if (current !== javascript) {
      failed = true;
      console.error(`Generated JavaScript is stale: ${outputPath} (run npm run sync:typescript)`);
      if (process.env.RIM_TYPESCRIPT_DEBUG_OUTPUT === '1') {
        let firstDifference = 0;
        while (firstDifference < Math.min(current.length, javascript.length) &&
          current.charCodeAt(firstDifference) === javascript.charCodeAt(firstDifference)) firstDifference += 1;
        console.error(`[typescript-runtime] parity diagnostic ${outputPath}: current=${current.length}, generated=${javascript.length}, firstDifference=${firstDifference}, currentCode=${current.charCodeAt(firstDifference)}, generatedCode=${javascript.charCodeAt(firstDifference)}`);
        console.error(javascript);
      }
    }
  } else {
    fs.writeFileSync(destination, javascript);
    console.log(`[typescript-runtime] Generated ${outputPath} from ${sourcePath}`);
  }
}

if (failed) process.exit(1);
if (checkOnly) console.log('[typescript-runtime] Generated JavaScript matches TypeScript sources.');
