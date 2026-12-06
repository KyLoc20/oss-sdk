# Changelog

## Unreleased

### Added

- `localFs`: `getStorageProviderId({ protocol: "localFs", deviceId, bucket })`, bucket normalization, opaque locators `localFs:{bucketToken}/{key}` (`bucketToken` = `encodeURIComponent(canonicalBucket)`).
- `verifyStorageProvider` for `protocol: "localFs"`.
- Discovery exports: `normalizeBucket`, `encodeLocalFsLocator`, `parseLocalFsLocator`, etc.
- `pnpm generate:version` writes `src/sdk-version.generated.ts` from `package.json` (single source for `OSS_SDK_VERSION`).

### Changed

- `createLocalFsStorageProvider` is **async**; requires `deviceId` + `bucket`; provider id `localFs:{deviceId}:{bucketToken}`.
- `bucket?` on all storage params applies to every kind (not r2-only).
- Public package entry no longer exports `remoteFs` (implementation retained privately).
- Remove hardcoded `OSS_SDK_VERSION` in `flush.ts`; build/typecheck/verify regenerate and check the generated file.
- `package.json` `version` script regenerates `sdk-version.generated.ts` on `pnpm version patch|minor|major`.

## 0.1.2 — 2026-11-15

### Fixed

- Sync `OSS_SDK_VERSION` with `package.json` (was still `0.1.0` after `0.1.1`).

### CI / release

- Add `scripts/check-sdk-version.mjs` and run it in `pnpm verify`.
- Release workflow runs full `pnpm verify` before OIDC publish.
- CI uses `pnpm verify` (typecheck + build + version check).

## 0.1.1 — 2026-11-15

- npm Trusted Publishing (OIDC) from GitHub Actions.
- Upgrade npm CLI to 11.5.1+ in the release job.

## 0.1.0 — 2026-11-15

- Initial public release.