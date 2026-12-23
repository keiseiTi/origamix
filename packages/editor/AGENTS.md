# Editor maintenance

Read the [root guide](../../AGENTS.md) first. See [README](README.md) for usage and commands.

## Session

- Export through `src/index.ts` and `styles.css`. Do not import App, Materials, Server, Desktop, Node or Electron. Use only declared Runtime design exports. Inject materials, navigation and catalogs through the host.
- `core/editor-core.ts` owns snapshots, selection, validation, operations and history without React. `session/editor-store.ts` composes the document slice and transient UI in one vanilla store. Publish selection, history and overlays together. Keep the public instance in the session and derive selected elements by ID. Use narrow selectors and useShallow for groups.
- Each useEditor instance initializes once. Replace documents or registration by key. Compose host controls and one EditorView under Editor. App owns Working derivation, save, preview and transition barriers. Await host transitions, reject stale completions and retain failed drafts.
- Use Shared createElementId for new IDs, instantiateBlock for a single complete candidate and history entry. Preserve unrelated props and explicit unsets. Validate structural and host constraints synchronously before publishing an accepted change once with its mode. No changes on selection, initialization or read-only sessions.
- Preserve final-index moves and distinguish shifted siblings. Freeze query/event snapshots. Isolate observers, reject synchronous reentrancy and detached commands. History revalidates forward/inverse replay before advancing. Plugin IDs are unique, setup and cleanup follow the canvas connection, panel extensions compose right to left.

## Views and extensions

- Keep FlowEditor lazy with retry and CSS. Its loader bridges the same session. Coalesce LogicFlow events before committing full flows and diagram layout. Presentation dimensions belong in extensions.flowGraph. Shared owns graph and HyperValue contracts. Runtime alone executes code. Read variables, writable fields, actions and event payload separately. Use the injected project page list for navigation.
- Restrict custom controls to selected props and field metadata. Key drafts by selection, field and value. Live controls reconcile external changes. No persistence or raw engine access. Editor owns Monaco worker loading and controlled plain-text fallback. Keep ambient declarations type-only.
- Preserve shared Runtime layout frames, portal decorations, grid hit areas, scaled positioning and parent insertion axis. Child acceptance and occupancy are independent. Overlay visibility is transient. Overlays target the root and mount within their frame. Keep experimental iframe examples outside production.
- Expose generic targetSelection and readOnly contracts. App owns Agent messages, clarification expiry, persistence and dialogs.

## Verification

Run `pnpm check`. Verify affected canvas, logic, history, overlay, plugin cleanup and worker fallback interactions in both themes.
