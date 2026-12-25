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

`.github/workflows/proxy-allowlist.yml` runs `packages/proxy/update-allowlist.mjs` each day. When the vendor
marketplace lists a repository or vendordep update URL the proxy does not allow, it opens a pull request with
auto-merge enabled so the change lands and deploys once CI passes. Shallow prefixes on shared hosts (such as
`github.com/` or `github.com/<org>/`) are skipped. The pull request needs the `SYNC_TOKEN` secret, a token that can
push branches, open pull requests, and enable auto-merge, because a pull request opened with the workflow's own token
runs no CI.

## About site

`.github/workflows/deploy-about.yml` deploys `apps/about` to about.frcdev.project516.dev when it changes on `master`.
It does not wait for a release, so describe only what the released IDE does.

## CI build cache

The suites need the built runtime, which takes a long time to build from nothing. CI caches `.cache` and
`apps/ide/public/runtime`. Only `master` and the weekly scheduled run save the cache, and restoring it each week
keeps GitHub from evicting it.
