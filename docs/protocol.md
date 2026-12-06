# oss-sdk protocol

> **Maintenance rule:** If you change the `StorageProvider` contract, provider kind / id, uniqueName / locator format, or error codes, **update this document**. The source of truth is `src/types/` and each provider.

---

## 1. Goals and scope

This SDK gives one API for object storage backends. The public API is `checkExist` / `get` / `create` / `delete`, plus discovery helpers `getStorageProviderId` / `verifyStorageProvider`.

| Kind | Meaning | Runtime |
|------|---------|---------|
| `localFs` | Local bucket directory (Node `fs`, 落盘) | `@kyloc20/oss-sdk/node` |
| `r2` | Cloudflare R2 (S3-compatible) | `@kyloc20/oss-sdk` |

**Not supported yet:** `telegram`, `remoteFs` (removed from public exports).

---

## 2. Terms

| Term | Meaning |
|------|---------|
| **provider** | Registered storage instance id (`kind` + derived id) |
| **bucket** | Namespace root for all kinds: localFs absolute directory path; r2 S3 bucket name. Normalized at provider init and in `getStorageProviderId`. |
| **uniqueName** | Object key within the bucket (caller-supplied; normalized) |
| **locator** | Opaque SDK string for persistence: `localFs:…` or `r2:…` |
| **deviceId** | localFs only: caller-supplied id segment (usually hostname), part of provider id |

For `get`, **destLocator (v1) must be an absolute file path** (not a directory).

### 2.1 localFs access model

- **No authentication.** A `localFs:` locator is not a capability token.
- Holding a locator does **not** guarantee the current runtime can read bytes (wrong machine, missing path, permissions). Fail with normal storage errors (`NOT_FOUND`, `GET_FAILED`, etc.).
- Before I/O, the SDK checks **provider id `deviceId` matches this machine’s hostname** (Windows: case-insensitive) unless `strictRuntimeDevice: false` (used by `verifyStorageProvider`).

### 2.2 Trust boundary (security)

| Input | Rule |
|-------|------|
| `uniqueName` | No `..` or empty segments. localFs checks bucket root and rejects symlink escape by default. |
| `sourceLocator` (local path) | **Do not** pass untrusted user input (arbitrary file read). |
| `sourceLocator` (http/s) | Default **SSRF protection**. Set `allowPrivateNetwork: true` to disable. |
| `destLocator` | **Do not** pass untrusted user input (arbitrary file write). |
| `proxyUrl` | Allow only `http:` / `https:`. |

The `example/` demo server binds to `127.0.0.1` by default. To use R2 keys from `.env`, set `EXAMPLE_ALLOW_R2=1`.

---

## 3. Provider ID

| Kind | Id form | Example |
|------|---------|---------|
| `localFs` | `localFs:{deviceId}:{bucketToken}` | `localFs:DESKTOP-K32MS2Q:D%3A/upload-service/data/cache` |
| `r2` | `r2:{accountId}:{bucket}` | `r2:acct123:video` |

- `deviceId` and r2 `accountId` / `bucket` segments must not contain raw `:` or `/`.
- `bucketToken` for localFs = `encodeURIComponent(canonicalBucket)` — **same encoding** as the bucket segment in object locators.
- Object locators (`localFs:…/key`, `r2:bucket/key`) are **not** provider ids.

Helpers: `getStorageProviderId`, `verifyStorageProvider`, `encodeLocalFsLocator` / `parseLocalFsLocator`, `encodeR2Locator` / `parseR2Locator`, `normalizeBucket`.

### 3.1 `getStorageProviderId`

| protocol | Fields | Result |
|----------|--------|--------|
| `r2` | `accountId`, `bucket` | `r2:{accountId}:{bucket}` after `normalizeBucket("r2", …)` |
| `localFs` | `deviceId`, `bucket` | `localFs:{deviceId}:{encodeURIComponent(canonicalBucket)}` after `normalizeBucket("localFs", …)` |

```ts
import { getStorageProviderId, verifyStorageProvider } from "@kyloc20/oss-sdk";

const r2Id = getStorageProviderId({
  protocol: "r2",
  accountId: "…",
  bucket: "video",
});

const localId = getStorageProviderId({
  protocol: "localFs",
  deviceId: "DESKTOP-K32MS2Q",
  bucket: "D:/upload-service/data/cache",
});
```

### 3.2 `verifyStorageProvider`

| protocol | Required | Behavior |
|----------|----------|----------|
| `r2` | `accountId`, `bucket`, keys | Normalize bucket → id → HeadBucket / probe |
| `localFs` | `deviceId`, `bucket` | Normalize bucket → assert directory writable → create provider (`strictRuntimeDevice: false`) → probe |

---

## 4. Bucket normalization

All providers require a valid **canonical bucket** at initialization.

| Kind | Function | Rules |
|------|----------|-------|
| `r2` | `normalizeBucket("r2", raw)` | trim; no `:` or `/` |
| `localFs` | `normalizeBucket("localFs", raw)` | `resolve` absolute path; `\` → `/`; Windows drive upper-case; trim trailing `/` (except root) |
| `localFs` init | `assertLocalFsBucketReady(canonical)` | path exists, is directory, writable |

Per-call `bucket?` overrides use the same normalizers.

---

## 5. Shared contract `StorageProvider`

| Method | Required fields |
|--------|-----------------|
| checkExist | `uniqueName` (key or locator) |
| get | `uniqueName`, `destLocator` |
| create | `uniqueName`, `sourceLocator` |
| delete | `uniqueName` |

Optional **`bucket?`** on all methods: override the provider default bucket.

`StorageClient` calls also require **`provider`** (full id or unique kind when a single instance is registered).

### 5.1 uniqueName normalization

1. Trim, `\` → `/`, strip leading `/`
2. Reject empty segments and `..`

Params may pass an opaque **locator** instead of a bare key; providers parse locator and honor optional `bucket?` override.

### 5.2 CreateResult.locator

| Provider | locator |
|----------|---------|
| localFs | `localFs:{bucketToken}/{key}` |
| r2 | `r2:{bucket}/{key}` |

---

## 6. localFs

### 6.1 Init

```ts
import { hostname } from "node:os";
import { createLocalFsStorageProvider } from "@kyloc20/oss-sdk/node";
import { getStorageProviderId } from "@kyloc20/oss-sdk";

const bucket = "D:/data/cache";
const deviceId = hostname();
const id = getStorageProviderId({ protocol: "localFs", deviceId, bucket });

const provider = await createLocalFsStorageProvider({ deviceId, bucket, id });
```

`createLocalFsStorageProvider` is **async**: it normalizes bucket, checks the directory, derives/validates `id`, then returns the provider.

### 6.2 Operations

| Operation | Behavior |
|-----------|----------|
| checkExist | `stat` under `bucket/key` |
| get | Copy file to `destLocator` |
| create | Write from local path or URL; returns `localFs:` locator |
| delete | `rm` force |
| probe | bucket reachable |

Paths must stay under the resolved bucket root → `PATH_ESCAPE`.

---

## 7. r2

### 7.1 Config

`id`, `bucket` (normalized), credentials, optional `endpoint` / `region`.

### 7.2 Locator

```
r2:{bucket}/{key}
```

### 7.3 Bucket helpers (r2 only)

`createBucket` / `deleteBucket` / `headBucket` / `listBuckets` on the r2 provider instance.

---

## 8. Parcel adapter

`createParcelUploadAdapter(provider)`: temp file + `create`; `url` = `CreateResult.locator`.

---

## 9. Error codes

| code | When |
|------|------|
| `UNKNOWN_PROVIDER` | Cannot resolve |
| `NOT_FOUND` | get source missing |
| `CONFIG` | Invalid config / params |
| `DEVICE_MISMATCH` | localFs provider deviceId ≠ runtime hostname |
| `CHECK_FAILED` / `GET_FAILED` / `CREATE_FAILED` / `DELETE_FAILED` | Operation failed |
| `PATH_ESCAPE` | localFs path escape |
| `ALREADY_EXISTS` | upsert conflict |
| `STORAGE_ERROR` | Generic |

---

## 10. Operation telemetry

See **[telemetry.md](./telemetry.md)** (`OSS_SDK_TELEMETRY_ON` / `OSS_SDK_TELEMETRY_DIR`).

---

## 11. Change checklist

- [ ] Update this document
- [ ] Update `src/types/`
- [ ] Update each provider and run `pnpm verify`
- [ ] Keep README / example in sync