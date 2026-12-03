# Editor harness

Applies to `packages/editor/`. Read the [root guide](../../AGENTS.md) first.

- Palette drag, plugin insertion, and composition blocks use Shared `createElementId` for new material IDs.

## Ownership

- `src/editor.tsx` composes the editor context and surface. `src/core/editor-core.ts` owns document state and operations, and `src/session/editor-store.ts` exposes their UI projection and interaction state. Public Context commands and selectors are exported from `src/index.ts`. Compose host UI as siblings of `EditorSurface` inside `Editor`, using one provider and one surface per instance. Components, feature Hooks and rules stay beside their owning features.
- `src/components/flow-editor/` is an internal Editor module that owns LogicFlow, React nodes, event tree, node forms and graph translation. Both views share the same engine and edit session. The module reads only its internal session contract; `src/components/flow-editor/flow-editor-loader.tsx` adapts the engine store, supplies schema/materials/catalog/onChange and loads the view dynamically with loading and retry states. Flow node contracts come from Shared; execution belongs to Runtime. HyperInput edits Shared HyperValue envelopes, including context bindings, expressions and functions. Editor never evaluates code; Runtime owns execution.
- `src/core/editor-core.ts` owns the document snapshot, selected node ID, validation, change events and history. It runs without a mounted view. `src/session/editor-store.ts` synchronously projects Core state into the React session and owns material UI metadata, DOM, drag state, overlays and view preferences. The built-in history plugin stores per-instance forward and inverse operations. Replays validate candidates before moving history entries. `editor-instance.ts` scopes commands and event subscriptions to the mounted Provider. Dispose subscriptions on unmount and reject stale asynchronous view transitions.
- `src/interfaces/editor.ts` and `src/interfaces/property-editor.ts` own public editing/extension interfaces. `interfaces/` contains types; runtime plugin helpers belong to `plugins/`. `src/styles.css` registers Editor-owned Tailwind sources. The dynamically loaded FlowEditor loads its LogicFlow styles; the host composes Tailwind and UI foundations.

## Boundaries

- Export components and contract types from `@origamix/editor`. The CSS entry is `@origamix/editor/styles.css`. Keep FlowEditor dynamically loaded and preserve CSS side effects.

- Never import App, Materials, Server, Desktop, Node.js or Electron. Canvas may import DesignRenderer and rendering contracts from the declared @origamix/runtime root; it must never import runtime execution internals. App provides the concrete catalog and material groups; FlowEditor reads the injected catalog rather than Antd imports.
- Editor does not interpret AI Runs or clarification expiry. `targetSelection` receives host-owned candidates, highlight, disabled state and a selection callback. Read-only defaults are generic; App supplies business-specific messages.
- Editor receives the initial Schema and material registration. App owns HTTP, Working recovery, Revision, Apply, and credentials. Keep Working transaction derivation in App.
- `initialSchema` and material registration initialize one `useEditor` instance. The host changes the React key of the component calling the hook when replacing a document or registration. Normal saves, theme, and permission changes preserve the session and its history.
- Attribute edits preserve unrelated stored props. Snapshot diff emits unset operations when fields are explicitly removed. Loading and immutable Revisions are never rewritten.
- Publish accepted local changes once with their current view mode. App decides Working submission priority. Initialization and selection do not publish document changes.
- `components/flow-editor/flow-graph.ts` converts LogicFlow data and reports Shared flow structure errors. It keeps presentation dimensions in `extensions.flowGraph`, stripping `width`/`height` from executable node props so Runtime can validate them against Shared without allowing layout fields in the execution contract.
- Preserve scoped async results, failed drafts and flush rejection before page/mode/preview transitions. Readonly view changes must not reach the host; never add a separate save path to a panel or flow node.
- CodeEditor receives theme explicitly or from the Editor context. CodeEditor loads Monaco on demand and configures its workers before creating models; its package-owned `?worker` imports are transformed by the consuming bundler (currently Vite). If the module fails to load, use the same controlled value and read-only settings in an in-place plain-text editor. App must not maintain a second worker bootstrap. This package must not import App preferences.
- Materials owns its concrete panel configuration types behind its editor entry. `JsonAttributeConfig` is the editor-owned structured-field shape; no imports back into Materials are allowed. Custom attribute renderers receive the current field value, read-only selected-element props/field names and an onChange callback; key draft controls by element/field/value so local edits cannot cross selection or external updates. Live custom controls may set `resetOnValueChange: false` to keep input focus; they must reconcile external value changes themselves. Existing JSON attribute fields remain available.
- Property controls remain limited to selected-element props. Do not expose raw engine, HTTP, filesystem, App Store or a generic host SDK.

## Verification

Run `pnpm --filter @origamix/editor lint`, `typecheck`, `test`, `build` and all four root gates. Existing snapshot-operation and graph safety tests live in `test/session/`, `test/flow-editor/`; App owns persistence-session failures and stale-response checks. Do not add presentation tests.

UI verification must exercise actual visual/flow switching, event selection, history, code-editor workers, preview and both themes. Successful HTTP is not rendering evidence.

- Flow forms follow the reference value kinds without a JSON kind or separate comparison operators. Requests edit headers/query/body through functions; conditions use expressions/functions. Coalesce LogicFlow model events until the mutation completes, then send the full executable flow and layout through the shared engine change callback using the shared logic view. Do not add panel-owned persistence.

- Flow read candidates come only from Manifest.context.variables; write candidates only from context.writable; method choices only from context.actions. Never merge propsSchema into these lists. Keep event.payload separate from durable element state. Root materials are injected separately and must not enter the draggable palette.

- `src/prototype/` is an internal iframe feasibility experiment. Keep it separate from the production Editor and preview.

- Layout ownership and rollout are documented in [material layout](../materials/src/layout-properties.ts). Material.acceptsChildren comes from Manifest; default occupancy comes from Material.layout. Never reintroduce isContainer/isBlock or design-only layout wrappers. Selection refs/events attach to the shared Runtime layout node; candidate decorations use portals. Parent layout determines insertion axis. A layout cell marked with `data-origamix-grid-cell` provides the drop hit area and horizontal insertion indicator for its direct Runtime frame. Selection still uses the Runtime frame.

- Overlay materials declare editorConfig.presentation as overlay. Session openOverlayIds is transient: selecting an overlay or descendant reveals its ancestor path; closing never changes Schema, history or business events. Overlay insertion/movement targets the Schema root; Ant Design getContainer mounts into its Runtime layout frame, which is positioned relative. Content frames retain selection/drop geometry, and masks stay within the page.

- The host owns tool dialog composition. Export SchemaEditor/GlobalVariablesEditor as context-bound editing content. Public mutations reject detached or read-only sessions. Page and preview transition barriers belong to App. Editor view transitions await the optional host callback.

- `useEditor` combines host plugins and `registration.plugins` with unique IDs. Setup, observers, and Schema transforms are scoped to one canvas connection; disconnect invalidates plugin commands and runs cleanup. `material.extend/getPanels` compose right-to-left. Manifest fields/defaults govern panel extensions. Form matching belongs to Materials. The host assembles the toolbar and owns saving. EditorSurface only consumes the optional canvas width.

- `interfaces/editor-operation.ts` owns public node operations and event payloads; `session/editor-operations.ts` adapts queries/commands to the existing validated session path. `core/editor-events.ts` emits accepted transaction snapshots, isolates observer errors and rejects synchronous reentrant mutation. Drag/delete/panel/history changes share this event path; no plugin persistence path. Schema queries/events use frozen copies, subscriptions and command facades expire on unmount. Preserve final-index move semantics and avoid reporting shifted siblings as moved.

- The source root explicitly references its ambient worker/CSS declarations so editor-facing consumers can typecheck without inheriting Vite client types. These references are type-only; never emit runtime imports of declaration files or require consumer-side copies of the worker declarations.

- Attribute-panel rules and field/event rendering stay local to `components/attribute-panel/`; `use-attribute-panel.ts` coordinates selection and panel state. `components/flow-editor/hooks/use-flow-canvas.ts` owns the LogicFlow lifecycle and shared-session commit bridge. Store consumers require explicit selectors; use `useShallow` for multi-field selections.

- Optional host validateSchema runs synchronously before a candidate enters session history or publishes to the host. It adds target-specific constraints (such as layout outlet uniqueness) to existing structural checks, without giving Editor HTTP, persistence or Agent ownership. Environment changes do not mutate Schema; rejected candidates preserve the prior draft.

- Material registration may provide pure Block definitions. The composition panel and palette expand a Block into one complete Schema candidate/history entry; hand insertion and Agent share Shared instantiateBlock. No BlockInstance node, persisted template link, HTTP or second history. Position props live in the existing material layout protocol; the move handle updates local coordinates inside an absolute-mode Container and accounts for canvas scale.

- EditorPageNavigationContext carries read-only current-project page choices for navigatePage. No application-state fields, access rules or shared-state HyperValue namespace.
