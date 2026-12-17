# Runtime maintenance

Read the [root guide](../../AGENTS.md) first. See [README](README.md) for usage and commands.

## Rendering

- Use a single compiled root entry, `src/index.ts`. Inline Shared as a declared build dependency. Keep registries caller-supplied. No App, Editor, Materials, Server, Desktop, host routing, storage or credentials.
- Keep `src/core/` independent of React, including types. Assemble page engines in `core/page.ts`. Only `src/react/` binds the engine to React.
- `react/page.tsx` owns runtime sessions keyed by the caller. `react/design.tsx` never creates an engine, evaluates code, binds business events or initializes state. Both require current Schema, share `react/renderer.tsx` layout traversal and support isolated errors. Keep preview transport and recovery UI in App.
- MaterialView consumes validated occupancy, flex and position props from the shared frame. Preserve selection attributes, refs and overlay frame placement. Never patch ancestors or force a full rerender on input.
- `core/material-state.ts` scopes values, actions and field revisions per engine. Use role and valueProp capabilities, publish initial state before init and keep bound forms synchronized. Never mutate Working or source Schema.
- Derive node handlers from Shared and validate before dispatch. Capture the first event argument as serializable event.payload per invocation. Isolate asynchronous results, abort requests and ignore late writes on disposal. `core/execute.ts` evaluates HyperValue and custom JS only in the page environment. Parse JSON defaults as data. Never forward host credentials. The evaluator is not a sandbox.
- Report flow errors to the caller. Keep diagnostic transport sanitized and separate from raw local exceptions. Page navigation accepts only allowlisted project page IDs and a host callback.

## Verification

Build Shared first. Run `pnpm check` and use `pnpm test:integration template` for generated-project changes. Exercise both design and runtime rendering when affected.
