# Template maintenance

Read the [root guide](../../AGENTS.md) first. See [README](README.md) for usage and commands.

## Standalone contract

- The [README](README.md) ships with generated projects. Preserve the customizable heading and project code. Use standalone commands and paths. Keep this guide out of copied projects.
- `src/main.tsx` mounts React. `src/project/` reads the manifest once and resolves the page directory. Share the pure routing configuration with Vite. `src/app/` owns the router, lazy modules, standalone pages, home and 404 policy. Use the Ant Design ApplicationShell from Materials. Preserve unknown URLs on 404, Browser basename, Hash prefix and Vite asset base. Disabled layout retains saved settings but uses the first page and root Browser defaults.
- Load managed Schema through the stable page entry and explicit Runtime/Materials registration. Only Apply changes an existing target Schema. Keep .origamix out of deployment. Use Shared for project configuration. Do not depend on host credentials, editing state, Desktop or Server.
- Declare all dependencies and tools locally. Generated projects must install without workspace links, root configs or absolute paths. Preserve Tailwind scanning of installed Materials and accessible controls in both themes.
- Server owns the template copy allowlist, clean resources and dependency pinning for Desktop and smoke tests. Review new assets and eslint.config.mjs against that allowlist. Exclude dependencies, private data and build output. No automatic source upgrades.

## Verification

Run package lint, typecheck and build for implementation changes. Use `pnpm test:integration template` for a generated, applied project installed outside the workspace. It requires registry access or cache. There is no package test script. Verify real rendering and both themes for UI changes.
