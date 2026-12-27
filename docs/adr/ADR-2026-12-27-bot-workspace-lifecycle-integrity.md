# ADR — Bot workspace lifecycle and project path integrity

- Status: accepted
- Date: 2026-12-27
- Scope: browser-side RIM Bot Platform controller

## Context

The bot workspace performs asynchronous project reads, writes, runtime requests, token operations and editor autosaves while the user can navigate between bots or leave the workspace. A late response could update a newer editor context. Project paths were also normalized by silently deleting traversal segments, and snapshot writes were not checked before reporting a successful save.

## Decision

- Reject absolute, traversal, empty, control-character, overlong and unsupported project file paths; never silently rewrite a caller-supplied path.
- Require an authenticated owner before writing project files or snapshots.
- Capture the selected bot/project for each asynchronous save and reject a save if the active context changes.
- Use a monotonically increasing view epoch to discard stale list, editor, runtime and upload responses.
- Treat project-version snapshot failures as save failures rather than reporting success.
- Invalidate pending UI work on navigation/disposal and clear the file-input change handler.

## Consequences

The UI cannot display stale data from a previous bot after navigation. Failed snapshot persistence is visible as a failed save. Existing database RPCs, bot token handling, isolated runtime, project schema and execution model are unchanged.
