# Desktop harness

Applies to `apps/desktop/`. Read the [root guide](../../AGENTS.md) first.

## Ownership and entry points

- `src/main/index.ts`: windows, trusted IPC, directory authorization and model settings. `src/main/backend-lifecycle.ts` owns backend startup, pause, resume, crash recovery and shutdown.
- `src/preload/index.ts`: workbench bridge. Page previews are Renderer-owned sandboxed iframe documents and do not have a Desktop bridge.
- Root `scripts/dev-desktop.ts` and `scripts/build-desktop.ts` own cross-package development and build orchestration. Desktop `scripts/launch.ts`, `scripts/build.ts`, `scripts/build-options.ts`, `scripts/assemble-resources.ts`, `scripts/copy-server-artifact.ts`, `electron-builder.yml`: Electron launch, compilation and resource assembly. Shared multi-entry compilation is implemented in root `scripts/lib/build-entries.ts`. Template npm-version preparation comes from Server tooling rather than a Desktop-owned recipe.

## Boundaries

- Main is the desktop host, not a second business backend. Project CRUD, SQL and Schema commits belong to Server; contracts belong to Shared.
- `src/main/workbench-security.ts` owns trusted-document and IPC caller checks. Register privileged handlers through the Main workbench wrapper, which requires the owned window, its main frame and the configured entry document. Block navigation/redirects to other documents; only HTTP(S) new-window URLs may open externally. Hash routing within the entry document remains supported.
- Expose only named domain methods through `contextBridge`. Validate payloads and sending window/frame before privileged operations; types alone do not authorize callers.
- Keep `nodeIntegration: false`, `contextIsolation: true` and preview sandboxing. Restrict navigation, new windows and permissions; load trusted application routes, not Renderer-provided URLs or paths.
- Directory pickers return grants for Backend use. Keep credentials under Main's safeStorage ownership; previews and logs receive neither secrets nor desktop tokens.
- Main loads the model catalog from Server’s declared model-catalog entry. Provider and site changes select a separate encrypted credential. A change to the Server catalog rebuilds Main during desktop development.
- Main owns the selected Agent model and its credential. The Server Utility Process requests the current model reference when starting each Run, so settings changes apply to the next Run without restarting the backend; persist the chosen reference on that Run.
- Page tabs and their retained iframe previews belong to the Renderer. Main must not own page-tab state or create a second preview-window lifecycle. Preview data access stays in the trusted workbench; the iframe document receives page snapshots through postMessage and has no Desktop bridge or backend credentials.
- Use exported Server build/runtime entry points. Server compiles its own artifacts; Desktop assembles them. Do not import Server business implementation into Main or create another Server compiler configuration.
- Clean up owned handlers, windows, timers, watchers and child processes on shutdown/restart. Never kill unrelated processes to free a port.
- An unexpected Server Utility Process exit is recovered through the serialized backend bootstrap in Main. The replacement must receive a fresh token and service-instance ID; intentional application shutdown must never trigger that restart path.

## Build and package contract

- Root `pnpm build` builds required workspace packages and assembles Desktop resources, stopping at `dist`. Desktop delivery currently targets macOS 13+ arm64 only. Root `pnpm package:dir` creates a locally ad-hoc-signed unpacked application; `pnpm package:mac` (also invoked by `pnpm package`) creates DMG and ZIP trial builds after all checks. Package commands explicitly select macOS/arm64 and disable publishing. Keep the local ad-hoc profile distinct from Developer ID signing/notarization; `hardenedRuntime: false` belongs to this trial profile and must be reviewed when preparing public signed releases. Package-local `build` compiles Main/Preload and assembles existing Server/library inputs; root `build` prepares those inputs in order. Package-local `package:dir` / `package:mac` only package existing resources; use root commands for a complete build.
- Main/Preload/Server ship as self-contained bundles in `app.asar`; electron-builder excludes the duplicate `node_modules` tree, enforced by `test:resources`; Renderer and the clean template are external resources. Preserve development/packaged path resolution, relative Renderer assets and the template allowlist.
- Maintain icons in root `build/`. Do not repair packaging by patching generated `dist/` or `release/`.

## Verification

From the repository root:

```sh
pnpm --filter @origamix/desktop lint
pnpm --filter @origamix/desktop typecheck
pnpm --filter @origamix/desktop test
pnpm build
pnpm --filter @origamix/desktop test:main
```

- The Main integration check needs compiled artifacts and a graphical session. It exercises real Main/IPC/backend paths with a temporary directory picker, including iframe preview isolation, backend recovery and shutdown. Verify theme persistence and preview exit controls through manual interaction in both themes when changed.
- `evaluate:agent` is an opt-in, billable live-model quality run, not a default test. Its harness reuses real Main credential injection with copied encrypted settings and temporary app/project state. Preserve failure reports, nonzero failure exits, cleanup and the distinction between automated evidence and manual visual acceptance; never replace provider results with fixed observations to obtain a pass. Usage limitations and invocation belong in the Desktop README.
- The Main and packaged-resource smoke checks load the preview document from disk and execute a temporary project's page expression in both themes. Use Electron's frame inspection to observe the material and expression result, since the parent document cannot inspect the opaque frame. Keep the production IPC checks in the Main smoke. Preview exit controls belong to the host.
- For packaging changes, also run `pnpm package:dir` and the packaged-resource check in the root README. Resource checks do not prove signed-installer launch.
- Run root gates before handoff; report unavailable graphical or signing checks.

- Desktop development prepares the same npm-pinned template as packaged builds before launching Electron and points ORIGAMIX_TEMPLATE_DIR at dist/template. Keep preparation delegated to Server tooling; source templates use workspace dependencies, which preparation pins to registry versions.

- `src/main/config.ts` owns Desktop env parsing and resolved paths. Dev scripts load package `.env` then optional `.env.local`, with process overrides; the packaged Main reads only shipped `dist/.env`. Build/resource assembly must copy only `.env`, never personal files. Renderer navigation and IPC authority must use the same resolved entry.

- Desktop development regenerates the Materials Manifest once in each ordered library build that includes Materials. Ignore generated writes in source watchers.
- The development launcher classifies each rebuilt batch before updating the running processes. Desktop development watches Shared/Runtime/Materials/Server/Main/Preload sources and build configurations, rebuilding dependencies in order. App/Editor/UI retain HMR. For Server-only batches, use the private supervisor/Main stdio control channel to stop the backend, replace its artifact and resume it without replacing the Renderer document. Materials/Server-only batches stage templates, independently restart Server, restart Vite and reload the owned workbench while retaining Electron. Batches involving Shared/Runtime/Main/Preload/template/env retain full Electron/Vite restarts after ordered builds and staging. Changes to the Server template copier also stage resources and restart fully. Build failures preserve the live instance; exit timeout pauses updates without force-killing Electron. The terminal p command pauses/resumes automatic restart. Do not promise transient draft or Agent continuity across a development restart. Keep development tooling out of Renderer business sessions and the public desktop bridge. `pnpm test:dev` checks this lifecycle and listener cleanup. Main passes the trusted document origin to Server, including configured development ports.

- Development/build and Node integration launchers are TypeScript run with package-local tsx. Electron-hosted TypeScript fixtures use .cts and are loaded through tsx/cjs registered by the Node launcher. Clear inherited NODE_OPTIONS before starting the application/backend so resource isolation checks do not depend on the test loader.

- Default backend port is 1029 and Renderer development port is 9685. Hosts parse ORIGAMIX_SERVER_PORT and pass it into startServer; explicit 0 is reserved for OS-assigned ports in isolated integrations. Keep loopback-only binding and fail on occupied ports; never connect to or kill the occupying process. Fixed ports do not change the existing development restart policy.

- Main sends status-only backend notifications to the owned trusted workbench; getConnection remains the authority boundary. Preload exposes a named subscription with unsubscribe, never restart commands or raw IPC. Startup/update failure must not leave orphan Utility Processes or endlessly pending connection waiters.

- Project preview windows and DesktopApi capability are removed. Renderer page preview remains supported; project settings show fixed layout effects.

- Main uses `src/main/settings/` for model credentials and profile persistence. Window and IPC registration remain in `src/main/index.ts`.
