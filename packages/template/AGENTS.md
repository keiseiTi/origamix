# Template harness

Applies to `packages/template/` in this workspace. Read the [root guide](../../AGENTS.md) first. This guide is for scaffold maintenance, not automatically for generated user projects.

## Ownership and entry points

- `src/main.tsx` mounts React. `src/app/` owns the application shell and routing. `src/project/` reads the project manifest. The configured page directory (default `src/pages/`) holds managed pages.
- `package.json`, `vite.config.ts`, `tsconfig*.json`, `eslint.config.mjs`: standalone tools and build configuration.
- The template README is also the generated-project usage documentation; ProjectSource only customizes its heading and project code.
- Copying is owned by `../server/src/templates/copy-template.ts`; coverage starts in `../server/test/templates/copy-template.test.ts` and `../server/test/integration/template.ts`.
- Shared/Runtime/Materials package preparation and dependency rewriting use Server template-artifact tooling from template smoke and Desktop resource assembly; do not reintroduce separate packing recipes.

## Portability contract

- Generated projects must install, typecheck and build outside the monorepo. Declare runtime/dev dependencies locally; no `workspace:*`, cross-package source imports, root-only tsconfig inheritance or absolute developer paths.
- Do not import Electron, the desktop bridge, Origamix's local backend or privileged credentials. Generated runtime is independent of the editor.
- Generated page code is a stable shell: it loads the page's managed `schema.json`, registers the declared `@origamix/materials/*` package and renders through `@origamix/runtime`. Origamix applies Schema only; it must not regenerate or overwrite the shell during ordinary editing.
- Import project configuration helpers directly from `@origamix/shared`. Keep Origamix page data compatible with Shared Schema. Coordinate format changes with Server project/page generation and the Apply-to-Project pipeline.
- Use strict TypeScript and Tailwind. Use the existing Ant Design shell controls and declare imported packages directly. Do not add packages for unused future plans.
- `src/index.css` includes the installed Materials `dist` in Tailwind scanning so generated projects compile material-owned canvas classes independently of the monorepo.
- Changed pages support light/dark themes and accessible states. Do not copy workbench navigation, editor chrome or mock persistence into generated applications.
- Keep source-only content: no installed dependencies, private files, caches, app databases, compiled output or user projects.
- Generated `.origamix/` content is local editing state, not runtime input; keep it ignored by default and document that deployed pages read `src/<pageDirectory>/*/schema.json`, with `pageDirectory` declared by the project manifest.
- The Server copier excludes this `AGENTS.md` via its root allowlist. Shipping guidance into generated projects is a separate product change requiring standalone instructions without monorepo-only paths/commands.
- New runtime/build assets require reviewing the copy allowlist and packaged resources, then testing a project created by ProjectService after a real Schema apply. Copying and building the untouched template is not portability evidence.

## Verification

The base scaffold reserves the `project_template` ID. Project instantiation assigns an ID and emits the same source manifest for Desktop and Web.

Generated page shells consume `@origamix/materials/antd`. Template smoke verifies that standalone installation does not pull editor engines. Ant Design provides the scaffold UI controls.

The scaffold manifest records framework and materialSet { id, version }; no project version or uiLibrary. Artifact preparation checks Shared/Runtime/Materials/template package release alignment separately from the material contract. Opening/checking a project never changes dependencies. Existing page shells are never rewritten to implement stack selection.

From the repository root:

```sh
pnpm --filter @origamix/template lint
pnpm --filter @origamix/template typecheck
pnpm --filter @origamix/template build
pnpm test:integration template
```

- This package has no `test` script; root `pnpm test` does not establish template behavior coverage. Do not invent a test command. Prefer the existing Server copy flow and standalone smoke checks; add a scenario only for a distinct portability or packaging risk those checks cannot express.
- `pnpm test:integration template` prepares build artifacts and invokes the Server template smoke check, which installs dependencies into an isolated generated project and needs registry access or populated cache. Report missing prerequisites; never substitute a real user project.
- For UI changes run the template dev server and verify both themes. Run root gates for source changes; coordinate Desktop resource checks when scaffold packaging changes.

- Keep eslint.config.mjs in the scaffold copy allowlist and standalone installation checks.

- routing-config.ts is a pure local reader shared by Vite and runtime configuration. project-config.ts parses the browser application settings once for the router and application shell. project-pages.ts maps the single manifest page directory for router/navigation. Browser uses basename; Hash keeps the prefix outside the hash. Both use the same Vite asset base. No automatic source upgrade of existing projects.

- `application.tsx` consumes the required manifest shell through the shared Ant Design shell from `@origamix/materials/antd/layout`. Router owns home/404 and standalonePageIds policy, including unknown-route 404 page identity without redirect. No layout Schema projection, compatibility branch or project-preview transport.

- The router loads managed page modules on demand. The configured 404 page uses the same lazy route contract.

- When layout is disabled, generated projects use the first page as home, the default 404, and Browser routing at the root. Retain the saved settings in the manifest for re-enabling layout.
