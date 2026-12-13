# npm CLI pin

This directory tracks the npm CLI version associated with the
repository's trusted-publishing release tooling.

## Purpose

The release workflow contains an `Update npm for trusted publishing`
step that installs a pinned npm CLI version before publishing.
The corresponding workflow currently resides in
`.github/workflows/release-binaries.yml`, so that step is
not part of an active GitHub Actions workflow.

The `package.json` and `package-lock.json` in this directory provide
a dependency manifest for tracking the npm CLI and its transitive
dependencies. The release workflow's install command specifies its
npm version separately; keep these version references consistent
when changing the pin.

## Security and maintenance

This is a tooling dependency, not a runtime dependency of the
published `@flisk-sh/flisk` package. Its presence in this manifest
does not mean that npm's bundled dependencies are shipped to CLI users.

The dependency tree must still be monitored and updated. When changing
the npm version:

1. Choose a version that addresses applicable security advisories.
2. Update `package.json` and regenerate `package-lock.json` together.
3. Keep the release workflow's npm version reference consistent.
4. Review the resulting dependency alerts before merging.
