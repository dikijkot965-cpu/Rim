# RIM Finance workspace UI

This iteration refreshes the finance product surface and Tools navigation over existing finance services. Only destinations with existing application entry points are enabled; unfinished destinations remain visibly unavailable.

The production catalogue currently stores the legacy code `RUB-RIM`. Customer-facing labels render it as `RUB`, with the name `Российский рубль` and symbol `₽`. RPC payloads retain the existing stored code so existing accounts and ledger references remain addressable. This presentation alias is not a canonical database rename. A canonical rename requires a reviewed migration covering every foreign key, ledger reference, historical record, market constraint and stored function. RUB must be rejected by the exchange engine server-side, not merely hidden in the interface.

Cash-in/out request records are not proof of an external bank transfer. Real RUB settlement requires an approved payment provider, verified settlement events, reconciliation and refund handling. The UI must not mark an external payment completed solely because a request was submitted.

Desktop uses a fixed left navigation rail; mobile uses a horizontal section rail and full-height panel.
