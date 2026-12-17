# ADR-0007: Immutable release tags and release provenance

- Status: Accepted for implementation
- Date: 2026-12-17
- Scope: GitHub Actions release publisher for RIM

## Context

The v4.1.8-iteration.242 Git tag resolves to `96126dab51161de4f79797b281b0b36f12da59d8`, while the corresponding GitHub Release metadata advertises `174bd5de811b95d7349a650bbddaddf9bced3c40`. The previous publisher also used asset clobbering and release retargeting, so an existing release could be mutated after publication.

A release must be reproducible and traceable to a specific verified source/build. A Git tag is a durable reference; changing Release metadata does not change the tag's target.

## Decision

1. Treat every published version tag and GitHub Release as immutable.
2. Before publishing, fail if either the tag or Release already exists. Never use `--clobber` and never edit an existing Release target.
3. Publish only after build, browser smoke, architecture/syntax, full unit/regression, Signal Relay integration and source packaging checks pass.
4. After creating a new Release, fetch the Git tag and compare its peeled commit with the intended published commit. Fail if they differ.
5. Keep the historical v242 tag and Release untouched. Correct future releases through a new unique version, not by rewriting history.
6. Do not bump package/build markers or publish a new release as part of this source-only correction; release versioning must include all shipped changes and pass the full verification pipeline.

## Consequences

- Duplicate release attempts fail closed and require a new version.
- A stale or mismatched tag cannot be silently retargeted by the publisher.
- The v242 provenance mismatch remains visible as historical debt and must be documented in release records.
- CI must verify the exact main commit and its generated browser bundle before release publication.

## Validation

The workflow change is source-reviewed. Its runtime behavior must be confirmed by the GitHub Actions run on the commit that introduces it. No production schema, Edge Function, secret, Auth setting or user data is changed by this ADR.
