# App harness

Applies to `packages/app/`. Read the [root guide](../../AGENTS.md) first.

## Ownership and entry points

- Keep feature UI and its hooks under `src/features/`. Shared chat presentation belongs to `src/components/chat/`, host checks to `src/lib/workbench-host.ts`. Keep the isolated iframe entry in `src/preview/` separate from host controls in `src/features/preview/`.

- `src/app.tsx` coordinates page transitions and global dialogs; `src/features/workspace/app-layout/index.tsx` owns full-page initialization feedback and mounts the Sidebar and Workspace together after project and page data are loaded.
- `src/features/workspace/index.tsx` owns restoration and the top/content structure; `page-tabs.tsx` owns the top tab bar, and `workspace-content.tsx` selects restoration, empty and retained page sessions. `page-session.tsx` owns each retained page session and chat/edit/preview views; `page-toolbar.tsx`, `toolbar/`, `src/features/history/` and `src/features/preview/` own its controls and auxiliary surfaces.
- `src/features/project/sidebar/sidebar-navigation.tsx` owns Sidebar and SidebarToggle with one `useSidebarNavigation` instance; its narrow ref handle closes temporary navigation for page selection and global dialogs. Mode changes preserve the user-selected sidebar collapse preference. Persisted collapse preferences remain in the preferences store.
- `src/services/request.ts` and sibling services: typed HTTP requests and errors.
- `src/store/`: window-scoped workspace and preference projections; `pending-operations.ts` retains unresolved Apply/Agent request identities in memory across view unmounts.
- `src/hooks/`: cross-component workflow orchestration; page orchestration lives in the retained Workspace page session. The editor queue and Agent transport stay beside their feature components.
- `src/features/usage/` owns the chat-page usage summary and the Settings daily report with the shadcn/ui Chart. Both use the same Server statistics and the workbench time zone.
- `src/features/page-agent/`, `src/features/settings/`: feature-owned UI and state; `src/features/editor/` owns only host composition and persistence coordination.
- `src/preview/layout-effect.tsx` adapts draft and preview data to the shared Ant Design shell from `@origamix/materials/antd/layout`, also used by Template.
- `@origamix/editor` internal FlowEditor: LogicFlow canvas, compact React nodes, accordion event tree/node palette and event graph translation; event entry comes from the selected material’s `contextConfig.events`. Declarative actions execute in Runtime. Layouts live in Schema extensions and share the existing Working save session. Palette nodes use LogicFlow DnD (Enter/Space also adds at canvas center); edges connect through canvas anchors. Canvas-scoped Delete/Backspace preserves the start node, and keyboard undo/redo commits through the same Working pipeline. PageEditor wires `beforeViewChange` to the draft flush. Both views share one mounted document. WorkspaceToolbar owns tool dialogs and uses Editor-exported editing content. PageEditor keys the component calling `useEditor` with snapshot and material-set identity and retains mode preferences across mounts; PageSession owns viewport width.
- Flow node types, titles, descriptions, insertion defaults, execution status and connection metadata come from `@origamix/shared`. Editor owns the forms and reads property choices/bounds from that catalog; do not maintain a second node catalog. Clone defaults before editing nested setter drafts.
- `src/features/editor/`: App-owned PageEditor composition, concrete material registration and HTTP-backed Working persistence in `use-working-draft.ts`; editing implementation lives in `@origamix/editor`; `src/preview/` and `src/features/preview/page-preview-frame.tsx`: reusable runtime rendering and the retained iframe preview surface. Keep snapshot transfer, observation filtering and port cleanup in `use-preview-channel.ts`. Page Run admission and retry identity belong to `features/page-agent/use-agent-submission.ts`.
- `dev-server.ts`, `vite.config.ts`, `scripts/`: Vite development proxy and workbench build tooling. Server serves the built workbench and owns production login and cookie sessions.

- `@origamix/editor` provides public mode, tool, history and command-handle types. Canvas, panels and FlowEditor belong to Editor. See the [architecture contract](../../site/docs/architecture/development.md) for ownership boundaries; HTTP and Working sessions remain in App.

## Runtime boundaries

- Workbench routes use browser paths over HTTP and hash routes for Desktop `file:` documents. Resolve `preview.html` beside the workbench document, including Desktop's packaged Renderer directory. `preview-document.ts` emits the preview's script and styles inside that document so its opaque origin can boot under both HTTP and `file:`. Vite rebuilds the document after source edits and asks retained preview frames to reload.

- `src/materials/` owns the literal built-in import allowlist and async editor registration. Resolve stack through `projectsService.stack`, load editor materials only in editing mode, and keep module caches keyed by material-set identity/version. Material loaders accept only the material-set reference and verify the loaded module identity/version; stack compatibility belongs to the project-service boundary. Rejected loads must remain retryable; a previous project's completion must not install a registration into the current project. Delay Working-session readiness until the material registration mounts. Preview receives the resolved stack only in host snapshots and loads runtime separately without credentials or HTTP.

- Editor CodeEditor loads Monaco on demand and owns its worker initialization; App has no Monaco bootstrap or direct dependency. Pass theme to standalone Editor components such as history CodeEditor; Editor cannot read App preferences. Editor stores are provider-scoped. Mount canvas UI only for the active editing page to preserve existing page activation and portal lifecycle behavior. PageEditor retains its persistence session across activation and mode changes after the transition flush; inactive pages and chat/preview unmount canvas portals. Returning to editing initializes the canvas from the retained current draft. External Working refresh signals explicitly reload clean sessions and preserve dirty/failed drafts with a retry path. Its persistence hook remains available for recovery/flush. Explicit Revision saves acknowledge the returned Working version in the page session without replacing the draft or editor history. The Workspace transition handle exposes only the draft flush. Each page owns a separate Working queue; failed drafts remain visible, and typing must not automatically replay a failed/ambiguous write.

- Nothing under `src/` may import Node.js, Electron, Server or Desktop implementations. Use the typed optional desktop bridge and service-layer business requests.
- The Vite development host proxies HTTP to the independently started Web Server. Never import host modules into browser source or expose tokens via `VITE_*`, Vite `define`, HTML or localStorage.
- App HTML intentionally does not define a Content Security Policy. Treat all external, project and Agent content as untrusted: render text through React escaping, reject unsafe URL schemes and do not introduce raw HTML or dynamic code execution without an explicit sanitizer, focused security tests and a documented review. Server Origin/CORS checks and session credentials protect HTTP access; they do not sanitize Renderer content.
- The Renderer supports browser and desktop hosts. Keep project/tab navigation and per-tab UI state in window `sessionStorage`; never send that state to Server. Desktop owns native capabilities. Production browser API requests use the host's cookie session. Validate the public origin at the host, keep internal Server credentials in the host process, and preserve streaming and ambiguous-write handling. The Web host marker selects database creation and ZIP export. Desktop owns directory grants and Apply.
- `src/store/workspace.ts` owns open-tab navigation and per-tab mode. Mode buttons select `changePageMode` directly with their page ID. Mode changes, selection and closing share one transition barrier that flushes retained editor drafts before navigation. Preview entry flushes only the target page. Its lifecycle status is a transient projection of the page-bound Server apply state: restore it as unknown and never trust a status saved in the window session.
- Keep directory selection and the conditional initialization form in one feature-owned open-project flow. Select the directory first: an existing manifest is opened only after current-format validation, while an absent manifest prompts for initialization details.
- React state and Zustand are projections. Schema mutation goes through Server; update the Working projection only after success. The visual editor derives typed Operation Batches from engine snapshots and automatically retains the resulting version-checked Working draft. The user explicitly creates Revision checkpoints with the explicit Save Revision action. Working draft persistence, Revision checkpoints and applied-to-project state are distinct. Never persist authoritative Schema in a component, store or browser storage; Agent completion, saving a version and restoring history must not auto-apply.
- Components subscribe to Zustand projections at the level that consumes them instead of passing Store state or actions through parents. Use selectors, use `useShallow` when one component selects multiple fields, and extract a feature-specific custom Hook only when the same selector is genuinely repeated; never subscribe to the whole Store for convenience. Keep props for component inputs, callbacks that coordinate multiple owners and state that is not owned by the Store.
- Associate asynchronous work with page identity and revision; stale results must not overwrite another page. Preserve pending edits on failure.
- Resolve edit, preview, Agent, Apply and explicit project reload actions with `projectId` plus stable `pageId`; page names are display labels, not identity. A reload that discards Working Schema needs an explicit user confirmation, and late responses from another page must be ignored.
- JSON business requests use named POST operations and carry project/page scope, resource IDs and pagination in validated request bodies. `src/services/request.ts` serializes those bodies once. Agent SSE and health checks remain GET.
- Keep Workspace apply-state reads, save and Apply projections in the page-bound Apply-state hook keyed by projectId/pageId and, where relevant, revisionId. Refresh on page or Schema changes and explicit actions; ignore late responses for inactive pages instead of letting view components reconcile them ad hoc.
- Page Agent activity starts as unknown and blocks editing, undo, Apply and new submissions until the scoped page status is loaded. Poll the active visible page and recheck on reconnect. Selected-conversation history is a separate read and failures must retain a visible retry path. Pending operation records are never written to browser storage, and remounting must not automatically replay a mutation.
- Agent SSE is a transient typed projection only. Working refreshes exclusively from a committed Working version, while non-writing outcomes never refresh Schema. Reconnect and fast completion converge through durable Run/Message state; ignore events whose Run or page does not match the mounted session.
- Structured clarification choices remain bound to their source Run and base Working version. Expired choices are disabled and Canvas markers removed; selection requests carry the clarification identity and selected Element ID for Server revalidation.
- Retain one Apply request ID for the same page Revision and Working version until the result is known; an ambiguous transport failure must not turn an explicit retry into a different logical operation. Apply is available only for a clean, explicitly saved Revision.
- Renderer transports cache backend authority only as a convenience. After a desktop Server restart, refresh it through the named connection bridge; never replay an ambiguous failed mutation automatically, and recover Agent views from durable Run/Message/Schema state.
- Preview data access stays in the trusted workbench. The iframe allows scripts and has an opaque origin. The workbench accepts readiness only from the current iframe with origin `null`, matching project/page identity and a transferred MessagePort. Send snapshots only through that port and close it when replacing the iframe. The file-mode child uses wildcard targetOrigin only for readiness (including the port) and render reports because a file parent cannot be named as a target origin. Web uses the workbench URL's exact origin. Rendering errors must remain visible without corrupting the editing session.
- Preview entry flushes only the target page. Preview snapshots come from that page’s Working-state read and the project stack and carry Working version/hash and a preview ID. Returning to preview reuses the iframe when the Working version, hash and material stack match. Explicit refresh always opens a new iframe with the latest snapshot. Filter outcomes against the current identity and a monotonic report sequence, and ignore late reads and diagnostic completions. Protocol changes update Shared and Server together.

## Interaction contract

- The workbench and generated preview documents opt into `origamix-ui`; shared palette and foundation styles come from `@origamix/ui/styles.css`. App keeps status colors, scrollbar, layout and theme preference. Keep UI primitives and their generator aliases in the UI package rather than recreating `src/components/ui/`.

- Use the shared shadcn/ui components through `@origamix/ui`, backed by Base UI, with Tailwind and Lucide under root rules. Feature code uses the generated shadcn APIs directly and must not import Base UI primitives or add compatibility APIs for replaced component libraries.
- `src/main.css` explicitly includes Materials' Ant Design source in Tailwind scanning. Keep this source declaration when adding package-owned canvas classes; workbench input controls are owned by UI; `@origamix/ui/styles.css` scans its own sources.
- Conversation/editor share one page context. The editor already loads and mutates Working Schema; keep that authority in the service-backed editor session rather than duplicating it in Workspace state.
- Revision history is page-scoped and loaded on demand. Listing returns metadata; viewing fetches one immutable snapshot, while restoring copies it into Working as an unsaved draft. History actions never auto-save or auto-apply.
- Editor fills the work area; overlay navigation must not resize the canvas. When editable state returns, flush pending edits before page/mode switches and preview, block transitions on save failure and safely clear invalid selections after Schema changes.
- Include keyboard operation, overlay focus restoration, Esc dismissal, loading/empty/error states and save feedback. Keep the fixed composer and overlays usable at narrow widths.
- Verify affected surfaces in light and dark themes, including preview and disabled/error states. Avoid hard-coded light-only colors.
- These are acceptance constraints for relevant changes, not claims that all planned editor/Agent features exist. Do not add AI implementation unless requested. Event flow node definitions and forms live in `packages/editor/src/flow-editor/nodes/`. Match the reference node types for requests, properties, methods, visibility, conditions, variables and portal actions; values use Shared HyperValue envelopes. Expressions/functions and customJS execute exclusively in the sandboxed preview or generated page through Runtime; never evaluate them in the trusted workbench.

## Verification

From the repository root:

```sh
pnpm --filter @origamix/app lint
pnpm --filter @origamix/materials... build
pnpm --filter @origamix/app typecheck
pnpm --filter @origamix/app test
pnpm --filter @origamix/app build
```

- App automation is limited to browser-owned core-flow risks that Server cannot prove: stale page responses, failed-save draft retention, stable retry identity, recovery and transition blocking. Prefer extending an existing workflow scenario. Do not add tests for presentation components, layout, ordinary request forwarding or component composition.
- Add a new App scenario only for a distinct uncovered workflow risk, and record why existing workflow coverage cannot express it. Keep new tests under `test/` mirroring their source area.
- Web host/proxy changes: `pnpm --filter @origamix/app test:web`. This opens a Chromium session through the Desktop test launcher and executes a page expression against the real Web proxy. The proxy accepts the workbench origin and rejects cross-origin browser requests before injecting credentials. Supervisor/rebuild changes: also `pnpm --filter @origamix/server test:dev`.
- Use root `pnpm dev:web` for browser interaction checks. The App-only launcher is `pnpm --filter @origamix/app dev`. Directory pickers, settings and independent windows need `pnpm dev` and Desktop smoke checks, not only browser screenshots.
- Run root gates before handoff and report both-theme interaction evidence. Existing unit/smoke tests are not complete visual coverage.

- Map Agent clarification candidates and expiry to Editor `targetSelection` in the page host; keep all Run/clarification business decisions here. Supply the specific read-only reason rather than making Editor infer Agent state.

- Editor logic-mode changes request immediate Working queue admission via the change callback’s logic view metadata; retain the same version checks, serial queue, failed-draft retention and explicit retry behavior as visual edits. Node position, properties, node/edge insertion/deletion and edge adjustment are draft changes, never Revision requests.
- Runtime material loading returns components and the material-family Provider together; preview passes the snapshot theme to that Provider so Ant Design text, controls and portals match the host theme.

- Material loaders register rootMaterials/rootManifests separately from draggable groups. Keep the root in Editor and validation context without allowing duplicate root insertion; runtime loading still returns the standalone components and Provider together.

- The Node-only Web host prepares its template and download archive using Server's exported template-artifact tooling. Keep the archive outside static Renderer assets and reuse the preparation code in the Web build. Generated projects must not contain workspace dependency paths.

- Package `config.ts` resolves Node-only values supplied by host launchers and code defaults. Vite envDir is disabled. Desktop and Web consume the same App dist. The Renderer detects Desktop through the preload backend bridge.

- In Desktop mode, Vite ignores Materials/Shared/Runtime changes: the Desktop supervisor rebuilds dependencies and restarts the development instance after preparing matching artifacts instead of refreshing Renderer against an older running backend. App/Editor/UI retain source HMR. Keep this coordination in Node-side tooling, without adding development lifecycle methods to the product bridge or business sessions.

- Desktop receives its backend port from Main and defaults the Renderer development port to 9685. Web development proxies to a loopback backend on port 1029 by default. Production Server handles the workbench and API on one loopback listener. Keep loopback-only binding and fail on occupied ports; never connect to or kill the occupying process. Fixed ports do not change the existing development restart policy.

- App owns one backend-status subscription. On replacement invalidate the in-memory connection generation; old getConnection replies and late HTTP responses cannot install stale authority or confirm a write. Recovery re-reads durable state and reconnects SSE, preserving pending request identities and editor drafts. Never use ApiRequestError for an ambiguous replaced-service response, since 4xx handling can retire retry identities.

- PageEditor renders `WorkspaceToolbar` and EditorSurface as siblings under Editor. `workspace-toolbar.tsx` owns dialogs and composes App-owned ModeTools/ViewportTools/HistoryTools. The toolbar receives live host values as React props. Save buttons and edit-mode shortcuts use the host saveVersion callback; App saveVersion already flushes, so do not add a second flush. Only the active page current-mode toolbar handles save shortcuts. Chat keeps PageToolbarShell; both use WorkbenchToolbar layout.

- Editor material loaders forward the family editorPlugins as registration.plugins; Editor snapshots material plugins when mounting a document. Do not create an App-only Form panel or install a second Form plugin manually.

- Set the login page, home page and not-found page in the layout form. Sidebar page forms manage page names and creation.

- Click a project name to open its retained workspace tab. The Project Agent uses its own run and conversation endpoints. Its expanded page-delegation step reads the scoped child Run event stream for display only. Window session storage retains the selected project conversation identity. The window memory pending-operation store retains uncertain Project Agent start requests across tab unmounts. Reopening checks the durable Run and an explicit retry reuses its original request ID. Server owns messages and recoverable Run state. The layout form and layout preview share a tab-local draft and save explicitly through ProjectService.

- Layout settings retain a tab-local form draft and save through ProjectService.

- The Web App configures the upstream port and service credentials. The independent Web Server configures MySQL. The Renderer offers database project creation and Working/Revision controls in both. Directory grants and file Apply belong to Desktop. Validate the database Web path with `pnpm test:integration web` against a disposable MySQL database and retain Desktop integration checks.

- `src/services/project-export.ts` downloads the Server-generated source ZIP and preserves the API error details used by the export dialog.

- Local sync retries reuse the prepared snapshot and the browser’s file-creation checkpoint. Verify managed files against both the last baseline and the prepared output before writes. Complete the receipt only after verification. Preserve Desktop Apply, template user files and unrelated local page files.

- Preview repair sends the selected execution through the existing page Agent session. Confirm a replay only on the repair Run's result Working version and hash, with a complete new execution that reached the target node and explicit user confirmation of the result.

- Shared host-side iframe identity and MessagePort helpers live in `src/preview/frame-channel.ts`. The page preview owns diagnostic repair and replay. The application preview waits for the active snapshot render outcome and supports retry after a failure or timeout.

- Project conversation state and controls live in `src/features/project-agent/`. `use-project-history.ts` owns cursor paging, restoration, polling and receipt refresh. Keep page list synchronization in `use-project-pages.ts`. Project settings compose this feature alongside the layout and application preview.
