# Shared maintenance

Read the [root guide](../../AGENTS.md) first. See [README](README.md) for usage and commands.

## Contracts

- `src/index.ts` explicitly exports the sole public ESM surface. Keep internal imports relative with .ts suffixes. Workspace and npm resolve compiled dist. No other workspace dependencies, platform APIs, environment reads, side effects or validator compilation at import time.
- Define strict runtime schemas alongside derived types. Separate shape validation from semantic rules. Reuse the same checks for CSP-safe isPageSchema and detailed Ajv validation. Cache validators lazily. Reject incompatible formats without migration. Keep package, Schema and material versions distinct.
- `src/page/` owns page data, operation discriminators, concurrency and version requests. Use createElementId for new IDs, preserve existing IDs and keep aliases display-only. A root cannot have a parent, other nodes have a unique parent, leaves may omit empty child lists. Block expansion is pure, with caller IDs and structured references. Never evaluate or rewrite scripts.
- `src/flow/` owns graph contracts, node manifests and HyperValue. Material read, write, action and event capabilities are independent. Design props do not authorize runtime access. Layout occupancy is independent of child support. Compute display from static values only.
- `src/project/` owns required shell, layout, routing, installed stack and scoped project Agent history. Check stable references, menu cycles and safe URLs. Navigation accepts pageId only. No implicit manifest defaults, shared application state or access fields.
- Keep transport envelopes consistent with producers and consumers. Error data is null. Preview is read-only and separate from host APIs. Require Working version/hash, preview ID and report sequence. Keep repair evidence bounded, structured and included in retry identity. Preserve retained Run budgets and terminal cancellation responses.

## Verification

Keep protocol scenarios representative. Run `pnpm check` across consumers and review [public API](../../site/docs/extend/api.md) for export changes.
