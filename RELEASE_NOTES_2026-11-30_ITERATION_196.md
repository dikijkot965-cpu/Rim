# RIM 4.1.8 — Iteration 196

Date: 2026-11-30
Focus: deterministic first-login startup, one community-creation workflow, and one authoritative feed-post writer.

## First-login startup
- AppBootstrapController returns one shared in-flight promise to concurrent callers. The auth-state callback and explicit sign-in flow await the same hydration.
- Supabase INITIAL_SESSION is handled so restored sessions use the same startup path as fresh sign-ins.
- Unexpected initialization failures are surfaced to the sign-in flow after safe UI fallback and diagnostics.

## Unified group and channel creation
- One modal and one floating action: **Группа или канал**.
- The form selects entity kind and visibility: public, private, or secret (E2E-required).
- Group usernames are normalized, validated, deduplicated and bounded. Channel handles follow the production 3–24 character rule.
- Existing atomic Supabase RPC adapters are reused. Optional Zladen invitation is retained for non-secret groups; secret groups disable the bot invitation.

## Feed publication
- FeedPostCommandService is the only client-side component inserting into feed_posts.
- Removed the local-only publishing fallback and duplicate inline SQL/media writer. Missing modular persistence now produces a visible error.
- Removed channel-to-home-feed mirroring, including checkbox, per-post action and hidden cross-post writer.
- The Feed has one explicit Twitter-style **Написать** action. Draft persistence and cached reads remain.

## SQL and deployment safety
- No production SQL migration was added. Existing group/channel RPCs already create ownership/membership atomically and set secret scopes to e2e_mode='required'.
- Historical cross-post SQL remains immutable migration history; the client write path is retired.
- Do not run supabase db push until the 54 missing historical SQL sources are recovered and schema equivalence is verified.
- GitHub Actions must run the full suite, restore locked dependencies and build/deploy generated assets. No local full build, Android browser acceptance or live two-account production E2E is claimed.
