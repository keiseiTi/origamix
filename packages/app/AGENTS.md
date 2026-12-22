# App maintenance

Read the [root guide](../../AGENTS.md) first. See [README](README.md) for usage and commands.

## Workbench ownership

- Keep state ownership visible. Feature hooks coordinate effects, pure functions decide how to merge responses, and components render independently understandable regions. Name cross-feature notifications by the change they announce.

- `src/features/` owns product UI and feature hooks. Keep common chat controls under `components/chat` and cross-feature workflows under `hooks`. `src/app.tsx` and workspace controllers coordinate page transitions. App owns navigation, theme, status colors, feedback and toolbar composition.
- Renderer code uses declared browser exports only. No Node, Electron, Desktop or Server imports. Consume UI primitives through `@origamix/ui`, keep Tailwind scanning for Materials, and set the workbench theme class on each document. Escape external content, reject unsafe URLs and avoid raw HTML or dynamic execution in the trusted workbench.
- Use the allowlisted loader for the resolved material family. Keep root materials outside the palette. Pass editor plugins, Manifest and node catalog through registration. Use one Editor provider with WorkspaceToolbar and EditorView. Editor owns Monaco workers. Preserve per-page view mode, viewport width, history and focus on saves.

## Sessions and writes

- Zustand holds projections. Select narrow slices. Keep open tabs and unsent drafts window-scoped. Never persist credentials or pending operation records in browser storage. Preserve retained tabs across navigation. Scope async work by project, page, session and revision. Discard stale responses.
- Page session derives typed operations from confirmed Working and editor snapshots. Logic edits request immediate queue admission. Flush required changes before transitions and explicit save. Failed flush retains edits and blocks transition. Replacing a document remounts the session. History inspection never mutates it. Apply requires clean saved content. Retain the same request ID for the same Revision and Working version until confirmed.
- Unknown Agent activity blocks edits, undo, Apply and submissions. Recheck visible activity and reconnect from durable Run and message state. Separate page activity from selected conversation and expose retries. SSE never authorizes a write. Refresh Schema only from committed Working evidence. Bind clarifications to source Run, element and version. Clear expired markers.
- `features/page-agent/use-agent-submission.ts` owns submission and retry identity. Project history owns cursor paging. The project-agent session owns polling and receipt refresh. Keep page synchronization in `use-project-pages.ts`. Reopen uncertain requests by checking the retained Run. Never replay writes automatically. Layout forms retain a tab-local draft and save explicitly through ProjectService.
- Desktop alone receives directory grants and file Apply. Web downloads the Server ZIP. Preserve export errors, sync baselines and creation checkpoints. Verify managed files before writing or completing receipts. Protect unrelated user files.

## Transport and preview

- Keep named POST requests in services, serialize once and validate responses. Use GET for health and SSE. Subscribe once to backend status. Invalidate old connection generations, reacquire authority through the bridge and reconnect safe reads. Replaced-service responses are ambiguous, never definitive mutation rejections.
- Preview flushes only the target page. Fetch snapshots in the trusted workbench. Accept readiness only from the current opaque iframe with null origin, matching scope and transferred port. Send snapshots only on that port and close it on replacement. Web targets the exact parent origin. File-mode wildcard is limited to readiness and reports.
- `features/preview/use-preview-channel.ts` owns snapshots, channel cleanup and report filtering. Reuse matching Working version/hash and stack. Explicit refresh replaces the frame. Match preview ID and monotonic sequence, ignore stale async results. Repair replay requires the committed version and hash, a new execution through the target node and user confirmation. Keep layout effects separate from application preview. The latter waits for the selected snapshot outcome and supports retry on failure or timeout.
- Vite proxies to an independent Web Server. Keep credentials and environment in Node tooling. Desktop uses the actual Main-provided endpoint. Use browser paths for HTTP and hash routing for file hosting.

## Verification

Run `pnpm check`. Exercise both themes, narrow layouts, keyboard, focus restoration, failed saves, tab transitions and retained previews as relevant. Keep App tests limited to client-owned core risks. Web changes need `pnpm test:integration web` with disposable MySQL. Run Desktop and dev integration targets for affected hosts.
