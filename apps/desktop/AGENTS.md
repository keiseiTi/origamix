# Desktop maintenance

Read the [root guide](../../AGENTS.md) first. See [README](README.md) for usage and commands.

## Privileged boundary

- Main owns windows, IPC registration, directory grants, credentials and backend lifecycle. Keep settings in `src/main/settings/` and caller validation in `workbench-security.ts`. Require the owned window, main frame, configured entry document and validated payload. Block document navigation, redirects and permissions. Preserve hash routes. External windows accept only HTTP(S).
- Keep nodeIntegration off, contextIsolation on and previews sandboxed. Preload exposes named capabilities only. The Renderer owns tabs and iframe previews. Never forward credentials, directory paths as authority, or desktop capabilities to previews.
- Use safeStorage for the local master key. Pass it only to the owned Server at initialization. Server owns the catalog and provider credentials. Resolve settings at Run admission and retain the model for that Run. Backend business operations stay in Server.
- Serialize bootstrap and recovery. Rotate token and service identity on unexpected exit. Never restart during intentional shutdown. Preload exposes status and unsubscribe, getConnection supplies authority. Release handlers, waiters, watchers and owned processes on failure or shutdown.

## Development and delivery

- Root launchers order dependencies. Keep backend replacement on private development control channels (Windows named pipe, stdin elsewhere). Pass actual loopback port and trusted origin. Preserve HMR, backend-only reload, Materials refresh and full restart distinctions in [development](../../site/docs/architecture/development.md). Build before stopping live processes. Pause on timeout. Never kill unrelated processes.
- Server builds its artifacts and prepares the npm-pinned template. Desktop assembles resources. Preserve bundled Main/Preload/Server in app.asar, external Renderer and clean template, no duplicate node_modules. Use packaged paths without development overrides. Maintain source icons under build. No automatic publishing.
- Keep Electron .cts fixtures separate from Node launchers. Clear inherited loader options before starting the application.

## Verification

Run `pnpm check` and `pnpm test:integration desktop` with a graphical session. Verify opaque-frame expressions through frame inspection in both themes. Packaging changes require `pnpm package dir` and `pnpm --filter @origamix/desktop test:resources`. Report signing and graphical limitations. Live evaluate:agent is optional and billable. Preserve actual provider results, exit status, temporary state and failure evidence.
