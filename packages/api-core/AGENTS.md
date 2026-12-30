# API Core maintenance

Read the [root rules](../../AGENTS.md) and [usage guide](README.md). Keep the public entry explicit and the computation deterministic in browsers and Node. Only App and Server consume this private package. Shared owns the wire contracts.

Use local references only. Preserve pointers to the input, bound expansion and exclude unsupported operations from execution. The host owns stable identifiers, access, transport, credentials, storage and Mock scenarios. Keep the patient expectations independent of compiler output and run `pnpm check` after contract changes.
