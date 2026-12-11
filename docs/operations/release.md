# Releases and deploys

## Release

1. Open a `chore: release X.Y.Z` pull request that sets the version in the root `package.json`.
2. After it merges, run `node scripts/release-notes.mjs vPREV vX.Y.Z`. It prints the merged pull requests grouped by
   type.
3. Put a few sentences for users above that list, and publish with
   `gh release create vX.Y.Z --notes-file <file>`.

Publishing the release runs `.github/workflows/deploy.yml`, which builds the site with `pnpm build:all`, runs
`scripts/check-dist.sh`, and publishes `apps/ide/dist` to GitHub Pages. It can also be run by hand from the Actions
tab.

## Nightly

Every push to `master` builds the site in CI and publishes it as the nightly, which shows `X.Y.Z-nightly` in
Help: About (`FRC_DEV_CHANNEL`). The nightly asks search engines not to index it.

## Proxy

`.github/workflows/deploy-proxy.yml` deploys the proxy Worker when its code changes on `master`. Self-hosting steps
are in [proxy.md](../user/proxy.md).

A new repository in the vendor marketplace must be added to `MAVEN_REPOSITORIES` in `packages/proxy/src/index.js`,
and the proxy redeployed. After `pnpm fetch-deps`, `pnpm --filter @frc-dev-wasm/proxy test` checks that every
marketplace repository is listed.

## CI build cache

The suites need the built runtime, which takes a long time to build from nothing. CI caches `.cache` and
`apps/ide/public/runtime`. Only `master` and the weekly scheduled run save the cache, and restoring it each week
keeps GitHub from evicting it.
