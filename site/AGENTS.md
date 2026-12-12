# Site maintenance

Read the [root guide](../AGENTS.md) and [site README](README.md). Keep Chinese content under `docs/`, navigation in `_nav.json` and each `_meta.json`, and theme code under `theme/`.

- Verify instructions against implementation and package READMEs. Distinguish Working, explicit saves, Desktop Apply and Web ZIP. Offer source startup without installer downloads, screenshots or videos.
- Keep public imports in `docs/extend/api.md` aligned with published exports. Use workspace-only entries only in clearly scoped internal examples.
- From the root run `pnpm docs:check` after building libraries, `pnpm --filter @origamix/site lint`, `pnpm --filter @origamix/site exec tsc --noEmit` and `pnpm site:build`. Use Rspress controls and public tokens. Verify navigation, search and representative pages at narrow and wide widths in light and html.rp-dark modes. No automated presentation tests.
