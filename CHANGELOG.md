# Changelog

## 4.1.8-iteration.236 — 2026-12-09

### Added
- Bank-owner deposit and loan product definition forms with exact minor-unit amount parsing and basis-point rate handling.
- Platform-admin bank review directory with approve, pause and resume controls.
- Authenticated active-currency catalogue and wallet/product currency selectors.
- Initial closed-loop RUB-RIM currency with zero supply and no external redemption promise.
- MCP messages:read permission and a scoped ordinary-conversation message reader.

### Security
- MCP message reads require explicit messages:read scope, token-owner membership, is_secret=false, e2e_mode=off, and null encryption_version/encrypted_payload.
- MCP message sending remains unavailable; E2E keys and ciphertext are never exposed.
- Bank administration uses an authenticated-only SECURITY DEFINER RPC with an admin/superadmin check; direct private-table access remains denied.
- Signal SDK 14.7.0 device slot is passed as identity.deviceId; secondary-device and relay tests were updated.

### Verification
- GitHub Actions run 1877: build, architecture/syntax checks, browser smoke tests, 1,377 unit/regression tests and 6 Signal Relay integration tests passed.
- PostgreSQL 17 MCP integration, financial-ledger integration and production SQL migration checks passed.
- GitHub Pages deployment run 1553 succeeded.
- Full source archive: RIM_4.1.8_ITERATION_236.zip; SHA-256: 6e8fdb8cb94c331004c9f9905c665523b81eb2585249eb682630468b7ac3e717.

### Explicitly not completed in this iteration
- Deposit contracts, loan applications/disbursements, repayment schedules and interest accrual.
- Central-bank monetary policy, reserve management and interbank settlement.
- Tradable currency markets, 1:1 LUN/RUB-RIM reference-rate configuration and market liquidity.
- Equity/bond issuance and trading, dividends and corporate governance.
- Channel revenue, recurring donations, advertising, insurance, shop and external payment rails.
- MCP message sending.
- RIN/neural-network implementation (handled separately).
