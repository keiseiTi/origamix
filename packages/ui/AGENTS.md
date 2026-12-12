# Ui maintenance

Read the [root guide](../../AGENTS.md) first. See [README](README.md) for usage and commands.

## Shared controls

- Keep one copy of primitives under `src/components/`. Export components and cn through the root barrel, styles through `styles.css`. Keep imports relative internally. No workspace dependencies, consumer aliases, host capabilities, business state or initialization side effects.
- Preserve private source exports for HMR, verification builds and CSS side effects. Use the package shadcn configuration and CLI for additions. Do not recreate controls in App.
- Preserve Base UI contracts, Tailwind scanning, Lucide and accessible focus behavior. Scope foundations to html.origamix-ui with dark on the same element. App owns status colors, layout and theme preference. Portals must inherit tokens. Preview has a separate document.

## Verification

Run package lint, typecheck, build and root checks for source changes. Verify keyboard focus and portals in both themes in the consumer.
