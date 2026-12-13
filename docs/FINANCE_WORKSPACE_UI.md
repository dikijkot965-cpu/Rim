# RIM Finance workspace UI

This iteration refreshes the finance product surface and Tools navigation over existing finance services. Only destinations with existing application entry points are enabled; unfinished destinations remain visibly unavailable.

The production catalogue currently stores the legacy code `RUB-RIM`. Customer-facing labels render it as `RUB`, with the name `Российский рубль` and symbol `₽`. RPC payloads retain the existing stored code so existing accounts and ledger references remain addressable. This presentation alias is not a canonical database rename. A canonical rename requires a reviewed migration covering every foreign key, ledger reference, historical record, market constraint and stored function. The RUB exchange guard is staged under `supabase/archive/unapplied/`; it has not been applied to the production database. It must be reviewed and applied through the project's production migration process before claiming server-side enforcement.

Cash-in/out request records are not proof of an external bank transfer. Real RUB settlement requires an approved payment provider, verified settlement events, reconciliation and refund handling. The UI must not mark an external payment completed solely because a request was submitted.

Desktop uses a fixed left navigation rail; mobile uses a horizontal section rail and full-height panel.
