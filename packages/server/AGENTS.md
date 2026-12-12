# Server harness

Applies to `packages/server/`. Read the [root guide](../../AGENTS.md) first.

- Page Agent Runs allocate new element IDs through `allocate_element_ids` or `prepare_block`. Preflight and terminal submission verify the same Run-scoped allocations against the material type before passing the batch to Working.

## Ownership and entry points

- Under `src/agent/`, keep page and project orchestration in `page/` and `project/`. Provider integration belongs to `model/`, context preparation to `context/`, events to `events/`, usage reporting to `usage/` and page Run storage to `persistence/`. Keep the `tools/` dependency restrictions in force.
- Under `src/projects/`, keep file-backed operations in `desktop/`, MySQL operations in `web/`, export assembly in `export/`, and host-independent rules in `shared/`. Keep manifest defaults in `shared/project-manifest.ts`, source text in `shared/page-component.ts`, and filesystem material loading in `desktop/load-project-materials.ts`. Project-wide activity leases remain in `project-activity.ts`.

- [README.md](README.md): onboarding, domain map, request flows and verification guide.

- `src/server.ts` composes the Desktop server and exports only `startServer`. `src/hosts/utility-process.ts` handles Electron control messages. `src/hosts/web/web-server.ts` composes the Web server and exports `startWebServer`. Both use `src/hosts/server-lifecycle.ts` for loopback listening and shutdown.
- Web model settings use the MySQL `model_settings` table. The Web host encrypts provider API keys before handing records to the repository. The deployment supplies the encryption key outside the database and the App process. HTTP exposes only model selection and key presence.
- `/projects/list` returns active projects with their active `pages` records for one-request workspace restoration; page lists remain available for page-scoped refreshes.
- `src/http/server.ts`: shared authentication, error mapping and HTTP response adaptation; `src/http/` registers business domains.
- `src/projects/desktop/project-service.ts`: project use-case facade and orchestration; directory grants, manifest store, scaffold and source modules own grants, manifest changes, initialization and generated source respectively.
- `src/projects/shared/project-materials.ts` is the concrete pure-data catalog assembly point for validation and Agent tools/context. ProjectManifestStore resolves the Shared project stack on reads without rewriting files; incomplete manifests fail without being rewritten. Explicit unsupported stacks fail before writes. `projects/stack/get` checks active project and manifest identity; no database copy of stack metadata is authoritative.
- File-backed page resolution belongs to the Schema service, using scoped project and page records. The Web host supplies its own resolver and checks ownership under the project-row lock.
- `src/agent/model/pi-runtime.ts` owns the built-in Pi providers. The `@origamix/server/model-catalog` entry supplies the credential-free model list to Desktop Main. Server resolves model references using the same list.
- `src/agent/page/page-agent-runtime.ts` composes the page Agent for both hosts. Hosts supply persistence, model credentials and host-specific capabilities.
- `src/projects/shared/project-settings.ts` owns settings and navigation rules shared by Desktop and Web projects. Each host owns its own conflict checks and persistence.
- `src/schema/schema-service.ts`: authoritative edit pipeline and per-page serialization. Working separates the mutable, automatically retained draft (`workingVersion`/`workingHash`) from explicit immutable Revision checkpoints. `src/schema/revision-commit.ts` owns checkpoint commit/recovery under that page queue; `src/schema/schema-hash.ts` owns pure hashing. `src/schema/working-schema-store.ts` owns Working/Revision/journal paths and atomic JSON persistence.
- `src/schema/project-apply-service.ts`: apply orchestration. Initial target creation and explicit apply must share one Target Schema Store; explicit Apply accepts only the current saved Revision when Working is clean and checks both Revision and Working version. `ProjectService` must not retain a separate target `schema.json` writer.
- Agent element summaries expose alias-or-`elementId（Manifest title）` labels; terminal clarification candidates derive labels from the checked Working Schema, while candidate identity and authority remain bound to element IDs and Working versions.
- `origamix.project.json.pages` is the project page standard and `pageDirectory` locates those pages below `src/`. `pageId` is the stable identity; opening a project requires a complete current manifest and may rebuild the SQLite index, but SQLite must never rewrite the manifest.
- `src/schema/validation/material-validation.ts`: generic Materials Manifest enforcement before Schema writes. Server bundles the compiled Materials Manifest; after material contract changes, follow the explicit build and runtime reload workflow in [Materials guidance](../materials/AGENTS.md#required-build-workflow).
- Flow-node parameters must match the Shared current contract before HyperValue expressions/functions are accepted. This allowance applies only to checked flow parameters; material props retain their existing executable-content and URL checks. Server validates configuration without compiling or executing project JavaScript.
- `src/schema/validation/flow-reference-validation.ts` checks page-local element/property/method/variable, independent context.variables/context.writable capabilities and explicit HyperValue/event.payload references against Materials. Drafts may retain disconnected nodes and empty targets. The Working service requires completeness for flows explicitly submitted or newly bound by an Agent commit (even unchanged submissions), including reachability and result dependencies; unrelated retained visual drafts remain editable. Event-specific set/remove operations preserve other bindings and never delete a shared flow implicitly.
- `src/agent/usage/agent-usage-service.ts` aggregates provider-reported page Agent usage for both hosts. The usage repository persists confirmed counts separately from budget metrics. MySQL keeps usage in the existing Run document.
- Domain-local `*-repository.ts` files and `src/database/`: Drizzle's `node-sqlite` driver over Node's `DatabaseSync`, current-schema initialization and safety checks.
- Root `scripts/lib/development-libraries.ts` owns library source watch paths and ordered rebuild propagation. Materials watches include configuration, custom controls, utilities and generation scripts; watchers exclude `packages/materials/antd/generated` to prevent rebuild loops. The shared development library builder explicitly generates Manifest data before invoking Materials tsdown and before Server rebuilds.
- `src/templates/copy-template.ts`: clean scaffold copying; `scripts/`: Server-owned builds and integration checks.
- `src/tooling.ts`: separate export entry for `src/evaluation/` (Agent evaluation, capability probes, privacy evidence and internal-release thresholds). `test/fixtures/` owns deterministic engines and test fixtures; these are not exported by the host runtime. Update internal API callers together; do not retain compatibility aliases.
- `gate:agent` checks synthetic recorded evaluation fixtures and thresholds only; it does not measure live provider quality, runtime security or resource release. Keep its evidence labels explicit. Live page quality runs belong to Desktop `evaluate:agent`, where the existing Main credential boundary can be exercised without exporting credentials.
- `src/agent/page/agent-service.ts` is the sole Run startup/dispatch path; `src/agent/page/run-executor.ts` executes prepared Runs. `run-submission.ts` reconciles terminal tool events with persisted decisions and `run-settlement.ts` handles completion, recovery and metrics. `src/agent/page/run-service.ts` owns state transitions; `agent/tools/` owns tool policy and implementations. `src/conversations/` owns messages and conversation transactions. `src/diagnostics/` owns validation and the process-local diagnostic cache.
- `src/agent/tools/logic-tools.ts` exposes Run-scoped exact logic reads through the existing read-only tool assembly: `get_page_logic_context`, `get_event_flow`, `get_flow_node_manifest`. Large results use contiguous JSON text chunks with Working version, offsets and total length; never compact code or nested flow data. `src/agent/context/flow-guidance.ts` owns generation rules. Context logic summaries are bounded hints, not complete flow facts. Context and read tools share the Run’s starting Working and project manifest. Preflight and commit re-read current Working under the page boundary.
- Schema validation errors expose code/path and, where attributable, operation index through `SchemaValidationError`; terminal tools return JSON repair feedback to the model. Only pre-write validation failures enter repair. The executor retains the previous bounded submission in memory for a new model invocation; never add full submissions to tool audits or SSE. Conflicts and ambiguous persistence failures must not replay a batch.

- `src/infrastructure/` owns reusable keyed queues and atomic file replacement. Queue instances retain domain scope; callers retain path authorization and directory creation.

## Service and security boundaries

- Keep HTTP → services → repositories/filesystem ownership explicit. Do not add business mutations in transport or Electron Main. Server remains usable without Electron/React imports.
- Keep HTTP registration split by Project, Schema, Apply, Runtime and Agent domains; share authentication, project context, error mapping and response envelopes instead of duplicating them in route files.
- Server must not own browser-window navigation state such as the selected project, open/active tabs, per-tab mode or drafts. Those are App `sessionStorage` concerns in both browser and desktop hosts.
- Server may consume the declared serializable `@origamix/materials/*/manifest` and React-free `*/validation` exports for validation; it must not import material runtime components or editor modules.
- Listen only on `127.0.0.1` with an assigned port. Preserve bearer-token, service-instance and Origin checks; CORS alone is not authorization. Directory grants come from the trusted host, never an arbitrary-path HTTP endpoint.
- `src/schema/metadata-path.ts` checks every existing metadata path component before Working, Revision, journal, Agent receipt and Apply receipt access; reject symlinks, including leaf files, before creating directories or writing. Keep this check on reads and cleanup as well as writes.
- Project manifest read-modify-write operations (including project/page rename) and their index reconciliation share the project queue in `project-service.ts`.
- Validate payloads and project/page ownership before filesystem access. Resolve paths inside the authorized project and reject traversal/symlink escapes; client IDs/display paths are not authority.
- JSON business routes are named POST operations; take project/page scope, resource IDs and pagination from validated request bodies. Agent SSE and health checks remain GET. Keep service-level ownership checks for pages, conversations and Runs.
- HTTP JSON uses `{ success, code, data, message? }`: successful bodies use `code: 200`; failures use `data: null` and an HTTP/business code. Keep the HTTP status RESTful and expose request IDs through response headers.
- Use shared TypeBox contracts and runtime validators. Return actionable, redacted errors with request IDs; never log tokens, keys or full private project content.
- Agent JSON requests are registered in `src/http/agent-routes.ts`; `src/http/agent-event-routes.ts` owns the SSE lifecycle. Page activity reads are scoped by project/page and message pagination by conversation. HTTP/SSE preview capabilities remain target work; do not bypass authentication for a new client.
- The desktop host owns model selection and credentials. Resolve its current supported model reference before starting a new Agent Run, validate it against the Server registry and persist it on the Run; retries and execution use that persisted reference rather than re-reading settings.

## Persistence invariants

- Desktop SQLite holds application records/indexes; its Working and Revision files are authoritative editable page data. Web stores its project, page, Working, Revision and Agent records in MySQL. Both stores use `schema/schema-service.ts` for initialization, edits and restore. Applied target Schema is a managed projection: saving, undoing or completing an Agent Run must not write it implicitly.
- The Web bootstrap is `hosts/web/web-server.ts`, with initialization DDL in `database/mysql-web.ts`. Existing Origamix tables must match the marker and structure. Web page ownership, version checks and Schema writes share a project-row lock. Desktop and Web deliver the same source manifest. Desktop rejects the template placeholder and directory conflicts before registering a project.
- Web ZIP export reads the saved page snapshot under its project lock. Generate source files, compute hashes and package the template after releasing the lock. Exported files use the same manifest and page-entry generator as Desktop.
- Visual-editor draft updates submit typed Operation Batches with an expected Working version. Agent edits submit their complete typed Operation Batch only through `complete_page_run`, bound to the Run's starting Working version. Both paths validate the final candidate and atomically replace the sole Working state without creating a Revision. Explicit save-version creates an immutable full-schema checkpoint and is idempotent when Working already matches the latest saved checkpoint. Preserve valid data on rejection/failure.
- External target changes must not be imported during reconciliation. Reloading from the project is an explicit, confirmed operation that replaces the affected page's Working Schema; missing, moved or invalid manifest-owned files stop only that page's operation with an actionable error. Do not scan for a guessed replacement path, silently recreate files or overwrite user changes.
- A single-file rename does not make multiple files plus SQLite one transaction. Changes to this path need explicit recovery/concurrency tests; do not claim existing code is crash-safe solely because it uses atomic rename.
- Desktop Agent Working writes use page-owned durable receipts under `.origamix/pages/<pageId>/agent-commits/`: prepare the receipt before replacing Working, then mark it committed afterward. Live and startup recovery share the receipt checks for scope, Operation digest, Working version and Working hash. An unconfirmed Run remains eligible for startup reconciliation and cannot be retried directly. Recovery reads existing evidence without replaying Operations or resuming a model request. Receipts remain as audit/recovery evidence for the lifetime of the page and are removed with that page; do not introduce an independent cleanup path.
- Web writes Working and Agent commit receipts in the same transaction. Startup recovery shares the Run state machine and reads both records under one project lock. A committed receipt can confirm an earlier edit after Working advances, with matching run identity, page, base version and operation digest. A single Web host owns an Agent database during recovery and execution.
- Agent tool audits persist only safe metadata: tool/phase/timing/error classification and Operation count/type/digest. Never persist full tool arguments, Schema, model context or credentials in audit rows. Run failure stages and recovered-commit markers must remain sufficient to distinguish protocol, validation, commit and recovery failures.
- **No `FOREIGN KEY`, `REFERENCES`, cascading deletes or updates in the schema.** Keep generated-DDL and live-database safety checks effective; do not disable checks or hide equivalent relationships in triggers.
- Services enforce parent existence, ownership, deletion order and orphan handling. Use indexes, uniqueness constraints and SQL transactions for related database changes.
- `src/database/schema.ts` is the SQLite table-model source of truth. All six SQLite business tables have autoincrement integer `id` primary keys, and inter-table references use those keys. Projects, pages and Agent Runs also keep unique string `project_id`, `page_id` and `run_id` for project files and external requests. Conversation and message API IDs are derived from their integer keys. Database startup uses initialize.ts: current-schema creation and exact-version validation. Startup derives the expected columns and unique indexes from the initialization DDL using an in-memory SQLite database. The schema check compares that DDL with the Drizzle model. Unknown versions and structures fail without reset.
- `src/templates/copy-template.ts` uses an allowlist. Exclude dependencies, generated output, secrets, caches and symlinks. Do not copy vendor archives; new scaffold assets require deliberate allowlist changes/tests, not copying the entire tree.
- The authenticated template download route is registered only when a host supplies a prepared archive. Requests select the supplied version and never supply filesystem paths.
- Stop listeners and close databases on failed startup, restart and exit. Use package-owned build scripts/exports; generated artifacts are not source.
- Manual and Agent deletion share checkPageDeletion and revalidate before mutation. Preserve navigation checks across Working, latest Revision and Desktop source. Desktop archives source under .origamix/page-trash/<pageId>/ before metadata cleanup. Page deletion uses `projects/desktop/page-deletion-store.ts` to retain pending, files-removed and completed stages under `.origamix/page-deletions/`. Validate source ancestors (including `src`) and metadata destinations before destructive access. Resume only on explicit delete; completed retries must not touch a replacement page with the same slug. Schema access rejects deletion-marked page IDs. Keep completed receipts so retries survive index rebuilds and restarts.
- Server shutdown fences Agent admission, aborts and drains owned execution, ends hijacked SSE responses, then closes the database. A bounded drain timeout rejects shutdown and leaves the database available for the outstanding task and an explicit close retry; never close persistence underneath background work. Agent errors use generic messages for unexpected exceptions and `agent/events/safe-error.ts` for controlled/legacy failure redaction, including before SSE publication.
- `projects/project-activity.ts` coordinates Run admission and Schema/Apply leases with exclusive project-mutation ownership. ProjectService's project queue serializes exclusive owners; AsyncLocalStorage permits only the active exclusive owner to perform nested Schema work. Do not hold the project queue throughout a model request. Admission enforces one active Run per page and four globally, preserving duplicate request identity.
- Agent budgets apply at each provider stream invocation, including SDK tool-loop turns. Count all usage before tools can commit, cap provider output, disable hidden provider retries, abort fatal budget failures and check final candidate Schema bytes before Working writes. Byte-based input estimates are conservative admission checks, not exact token counts. Release evaluation thresholds remain independent.
- Runtime reports require Working version/hash and preview/report identity. Keep the bounded per-page cache and cleanup callbacks; a saved Revision alone cannot identify a draft. SSE terminal recovery must use durable Runs without recreating a live channel for finished work. Read-only history clients can opt in to bounded in-memory progress replay before the durable terminal event. Backpressure must release live subscriptions instead of accumulating writes.

## Mechanical boundaries

- Materials exposes compiled declarations in the workspace and published package; build it before isolated Server typechecks. Runtime imports remain restricted to the pure-data Manifest entry.

- `scripts/eslint-boundaries.ts` is loaded by the root ESLint configuration for Server TypeScript. It rejects runtime imports of test/evaluation/UI modules, upward business → HTTP/startup dependencies, direct HTTP/tool persistence dependencies, and value imports of Schema internals outside their named owners. Type-only references to domain contracts are allowed.
- `src/http/types.ts` exposes only repository reads and the required service methods; tools receive narrow repository/diagnostic interfaces. Keep these capabilities narrow when adding routes/tools.
- `src/server.ts` exports only local `startServer`; the rule and isolated bundle test enforce this. Update callers together when changing internal APIs.
- These are static import/type checks, not a security sandbox or proof of all runtime effects. Runtime authorization and persistence tests remain required. The rule covers static imports, re-exports, literal dynamic imports and direct `require`; computed module paths are rejected in checked production files.

## Verification

From the repository root:

```sh
pnpm --filter @origamix/server lint
pnpm --filter @origamix/materials... build
pnpm --filter @origamix/server typecheck
pnpm --filter @origamix/server test
pnpm --filter @origamix/server build
pnpm --filter @origamix/server gate:agent
```

- Server owns most automated coverage. Use `test/http/agent-schema-flow.test.ts` for a small number of Agent → Working → Revision → Apply paths, service tests for business rules and persistence, and HTTP tests for authentication, request adaptation and representative error mapping. Do not exhaustively repeat a service rule at the HTTP layer.
- Prefer modifying an existing core-flow scenario. Add a new scenario only for an uncovered integrity, authorization, conflict, concurrency or recovery risk, and state why current coverage cannot express it.
- Use temporary directories/databases and fake secrets. Never migrate real app databases or overwrite existing user projects in tests.
- Template/copy changes: `pnpm --filter @origamix/server test:template` (registry access or populated cache required).
- Template smoke covers compiled HTTP draft recovery across restart, explicit save/Apply, stable page shells and standalone installation/build. `ORIGAMIX_KEEP_TEMPLATE_SMOKE=1` retains only its newly created temporary project for graphical checks; default cleanup remains enabled. Keep render evidence separate from build success.
- Development/build lifecycle changes: `pnpm --filter @origamix/server test:dev`; host changes may also need App `test:web` and Desktop `test:main` after root build.
- Run root gates before handoff. Name uncovered failure/concurrency cases; passing current tests does not prove crash-safe multi-file transactions.

- Material semantics additionally reject duplicate identifiers, orphan tab content/default-node references, invalid canonical dates/ranges and duplicate Form field names before a Working write. Keep source rejection atomic; do not rewrite retained projects to hide removed property or enum errors.

## Contract compatibility

- Packages share the application release; `SCHEMA_VERSION` and `MATERIAL_CONTRACT_VERSION` are independent SemVer contracts. Current support is explicit exact matching, never an inferred SemVer range.
- `schema/schema-compatibility.ts` only checks compatibility and content. Opening/reloading/restoring pages never migrates Schema. Unsupported versions preserve Working/target bytes. History snapshots stay immutable.
- `origamix.project.json` declares framework and materialSet { id, version }; no project version or uiLibrary. Missing configuration blocks writes; known projects or retained .origamix directories must not be reinitialized. No database configuration snapshots.
- Project opening accepts only the current manifest contract; no project compatibility inspection or conversion API is exposed. Historical pending write journals remain a read-only mutation fence and require recovery with the original application.
- Page Schema validation runs in the Working service. Agent recovery reads retained Working and durable receipts.
- Root release:version aligns package releases and checks independent contract SemVer, independently of Schema and storage versions. Database versions still advance only on actual storage changes.

## Source organization

- Use Desktop and Web for host entry points and host-specific business adapters. Use SQLite and MySQL for database drivers, connection configuration and schema definitions.
- `src/schema/schema-contracts.ts` owns internal service input/result types; `validation/schema-validation.ts` owns final candidate validation and its error type; `working-schema-result.ts` owns the pure response projection. `working-operations.ts` validates batches and `working-draft.ts` prepares the draft and receipt without I/O. Keep the single page queue and all durable write/recovery sequencing in schema-service.ts.
- `src/schema/validation/` separates shared validation contracts, property/value safety, material semantics, flow-reference checks and the aggregate material-validation entry. Preserve error ordering and Agent executable-flow completeness checks.
- `src/projects/desktop/page-directory.ts` owns directory authorization. `projects/shared/project-validation.ts` owns directory normalization and project name checks; `projects/shared/page-creation.ts` builds the initial schema. ProjectService still owns project queue orchestration.
- Keep host lifecycle scenarios in `test/hosts/`, architecture and build checks in `test/tooling/`, and standalone smoke scripts in `test/integration/`. Reuse `test/fixtures/` and `test/helpers/` in tests. Update affected boundary rules, exports, scripts and documentation when moving files.

- Package `build` compiles only Server; prepare Materials first (or use root `build`). `test` runs schema and architecture checks without an implicit build. Root `test:template` prepares library and Server artifacts for the independent template check; package-local integration/evaluation commands consume existing artifacts.

- Independent SQLite/Web Server development and Desktop share root `scripts/lib/development-libraries.ts` for library watch paths and ordered builds. Root `scripts/lib/child-process.ts` and `scripts/lib/build-entries.ts` provide shared child shutdown and multi-entry compilation. Server launchers prepare libraries on startup and rebuild source changes before replacing the host. Failed builds retain the running host; save a watched source to retry. Tooling script changes require restarting the launcher.

- Web Server owns its MySQL/model configuration, template artifact and lifecycle. `scripts/web-worker.ts` serves both Web development and production. The root `scripts/web.ts` waits for this worker to report its bound port over private supervisor IPC and verifies authenticated health before launching App in development. The production worker serves App build artifacts, cookie login and authenticated API routes on one listener, without starting an App process. Web development defaults the backend port to 1029 and Renderer port to 9685. The Web launcher generates credentials and keeps them stable across worker rebuilds. Desktop uses a system-assigned backend port. Keep loopback-only binding and fail on occupied ports; never connect to or kill the occupying process. Fixed ports do not change the existing development restart policy.

- Materials owns family-specific semantic rules through ProjectMaterials validation callbacks. Server owns generic hierarchy, safety, authorization and atomic writes. Material validator unit tests inject a stable test registry; actual catalog/default consistency belongs to Materials generation and a small integration boundary.

- ProjectService saves login, home and not-found page references through project settings and validates them before page deletion.

- Project manifests require runtime (`origamix` or `external`). Template creation declares origamix; initializing an existing directory declares external and writes no template/application files. Layout/routing mutations reject external projects.

- ProjectService getSettings/updateSettings owns shell/layout/routing changes with project leases, reference validation and manifest hash conflicts. References block page deletion. No layout Working, layout Apply or project preview services. The database requires page ownership for conversations and Runs.

- ProjectService getNavigation returns read-only runtime/page metadata. Material validation checks navigatePage against those page IDs; application configuration, shared-state actions and access-rule APIs are removed.

- A page Agent Run without conversationId creates a conversation. Sending conversationId continues the scoped conversation. Persist the creation intent in the Run so a retry with the original request identity cannot change the intended conversation.

- Agent first-batch efficiency: `agent/model/run-budget.ts` owns validated host budget profiles/overrides, persisted only for new Runs. `get_capability_manifests` shares exact paginated reads; never compact contracts. `validate_page_operations` is read-only candidate preflight and shares `prepareWorkingOperations` with final commit, including Agent executable-flow checks. Do not restore a model-facing full-Schema preflight or add a write path. `agent.model_usage` logs contain numeric measurements and Run identity only; no prompt, arguments, private content or credentials.

- Agent prompt policy lives in `src/agent/context/system-policy.ts`. Use the same page tool set for ordinary requests. The model chooses which tools to call based on the request, including when to submit answer_only directly. Server tool policy and validation remain authoritative.

- `src/agent/project/project-agent.ts` reads saved settings and validates navigation suggestions. `project-agent-service.ts` composes start, resume, decision and history handlers. Keep reservation, cancellation, conditional writes and outcome recovery together in `project-execution.ts`. Its repository stores project Runs separately from page Runs in SQLite and MySQL. Both hosts use the current schema without migration.

- Project Agent tools plan and validate scoped project actions before execution. `project-agent-tools.ts` delegates page changes to the existing Page Agent service and retains per-step receipts. Page creation uses a stable step-derived page ID and ProjectService owns initialization.
