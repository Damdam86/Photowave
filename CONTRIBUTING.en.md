# Contributing to PhotoWave Nexus

[Français](CONTRIBUTING.md) · **English**

> Just want to **use** PhotoWave? Download the installer: see the [README](README.en.md).

## Getting started

```bash
npm ci
npm run dev            # interface only (browser, port 8080)
npm run electron:dev   # full application
npm test               # tests (Vitest): file utilities, SQLite database, services
npm run build          # build the interface
npm run models:fetch   # face recognition models (optional, see models/README.en.md)
```

Node 22 is recommended. The code and comments are written in French; the interface is in French and English. Any text shown on screen is written as `tr("texte français")` and its translation goes in [`locales/en.json`](locales/en.json): a test fails if one is missing. Issues and pull requests are welcome in either language.

## Building an installer locally

```bash
npm run models:fetch      # recognition models (otherwise: npm run release:check -- --allow-missing-models)
npm run dist:linux        # or dist:win / dist:mac (on the matching system) → release/ folder
# Check the packaged app the way CI does:
PHOTOWAVE_SMOKE_REPORT=/tmp/smoke.json xvfb-run -a release/linux-unpacked/photowave-nexus --no-sandbox --smoke-test --user-data-dir=/tmp/pw
```

Publishing a release: [`docs/en/PUBLISHING_A_RELEASE.md`](docs/en/PUBLISHING_A_RELEASE.md).

## Rules

- Any new main-process file must be added to `electron-builder.config.cjs` (allow list); `npm test` checks this.
- One change = one branch + one short pull request, with a test whenever possible.
- Any new IPC channel must be added **both** to `electron.cjs` (handler) and to the allow list in `preload.cjs`, with inputs validated in the main process.
- Every write to the user's files goes through `fsSafe.cjs` (never overwrites, never leaves the folder).
- No generated files, databases, real photos or chat exports in the repository. **Use only invented people in tests and examples**: never your own family's names or dates.
- `npm run typecheck` and `npm run lint` must pass without errors. The remaining lint warnings are known debt: do not add new ones.

## Roadmap

Ideas and priorities are discussed in the repository's *Issues*. For a significant change, open an issue before you start coding.

## License of contributions

By proposing a change, you agree that it is published under the project's license, [AGPL-3.0](LICENSE), and you confirm that you have the right to share it.
