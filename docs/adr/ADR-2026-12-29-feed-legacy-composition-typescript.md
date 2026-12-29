# ADR — TypeScript feed and legacy entrypoint composition boundaries

- Date: 2026-12-29
- Status: Accepted

## Context

The feed publisher and remaining classic bootstrap wrappers were composition-only JavaScript modules. Their dependencies and lifecycle ownership were implicit even though the services and legacy registry they connect were already TypeScript-owned.

## Decision

Move both composition roots to strict TypeScript-owned source. Derive feed publisher constructor options from its typed service and use the existing typed LegacyEntrypointRegistry boundary. Preserve publisher global ownership restoration, legacy wrapper names/order, background decoration/receipt behavior, and auth startup sequencing. Generate JavaScript compatibility artifacts through the central manifest.

## Consequences

Feed publisher and classic bootstrap wiring are checked against the existing service and registry APIs. No post rendering, report, messaging, authorization, database or cryptographic behavior changes.

## Verification

Run the pinned TypeScript compiler, generated-runtime parity, feed publisher and legacy entrypoint tests, full unit suite and browser smoke checks.
