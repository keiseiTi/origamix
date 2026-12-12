# Materials maintenance

Read the [root guide](../../AGENTS.md) first. See [README](README.md) for usage and commands.

## Definitions and delivery

- Keep the family in `antd/` and generic helpers in `src/`. Use one `defineMaterial` configuration and a default component export per material. Definitions must load in Node. Use lazy browser components, serializable metadata, deterministic defaults and explicit exceptional schemas. Never edit generated code by hand.
- Derive fields, descriptions, layout, child acceptance, version and lifecycle from definitions. Keep IDs aligned across registry, Manifest and Schema. Use the Shared contract version independently from package releases. No legacy aliases or implicit data conversion.
- Keep runtime, pure Manifest, React-free validation, application shell and internal editor entries separate. Runtime and server-facing entries cannot load UI or Editor. Export only compiled artifacts, inline declared Shared/Runtime build dependencies as configured and prevent private aliases from leaking. Review both export maps and [public README](README.public.md).
- Editor groups and Form plugin belong in `antd/editor.ts`. Keep root materials separate. Form fields declare formField and valueProp. The plugin supplies panels for matching ancestry. Use field-local controlled changes, preserve invalid drafts and reconcile external values. Keep collection dialog drafts isolated. Do not persist callbacks.
- Respect independent read, write, action and event capabilities. Components register actions and initial values before init, publish state before one serializable event payload and synchronize programmatic Form changes. No per-material runtime adapters, schema mutation or network persistence.
- Use Runtime layout frames. Modal and Drawer are direct root children with transient Editor visibility, scoped mounts and native runtime close behavior. Blocks contain pure templates with explicit endpoints, no embedded business services. Template owns routing and authentication policy.
- Use Ant Design for page controls and UI contracts for editor attributes. Verify representative controls in both themes.

## Verification

- After changing definitions run `pnpm --filter @origamix/materials manifest:generate` and commit the generated changes. Root checks verify without regeneration. After implementation, definition or export changes run `pnpm --filter @origamix/materials build` (use `@origamix/materials...` on a clean tree).
- Rebuild Server when validation changes, assemble Desktop for desktop verification and reload the consuming host. Report stale builds or missed reloads. Use `pnpm check` for source changes and `pnpm release:check` for public delivery. Pure documentation edits do not require rebuilding Materials.
