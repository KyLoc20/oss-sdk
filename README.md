# @kyloc20/oss-sdk

Multi-provider object storage SDK (`localFs`, `r2`) with a shared API:

`checkExist` · `get` · `create` · `delete` · `getStorageProviderId` · `verifyStorageProvider`

**Protocol details: [docs/protocol.md](./docs/protocol.md). Operation telemetry: [docs/telemetry.md](./docs/telemetry.md).**

Provider ids from discovery:

- **r2:** `getStorageProviderId({ protocol: "r2", accountId, bucket })` → `r2:{accountId}:{bucket}`
- **localFs:** `getStorageProviderId({ protocol: "localFs", deviceId, bucket })` → `localFs:{deviceId}:{encodeURIComponent(canonicalBucket)}`

## Providers

| Kind | Factory | Notes |
|------|---------|--------|
| `localFs` | `createLocalFsStorageProvider` | Node filesystem — `@kyloc20/oss-sdk/node` |
| `r2` | `createR2StorageProvider` | Cloudflare R2; locator `r2:{bucket}/{key}` |

## Install

```bash
pnpm add @kyloc20/oss-sdk
# optional peer for HTTP proxy on Node:
pnpm add undici
```

```bash
pnpm install
pnpm typecheck
pnpm build
pnpm verify
```

## Quick start

```ts
import { hostname } from "node:os";
import {
  createStorageClient,
  createR2StorageProvider,
  getStorageProviderId,
} from "@kyloc20/oss-sdk";
import { createLocalFsStorageProvider } from "@kyloc20/oss-sdk/node";

const localBucket = "D:/data/cache";
const deviceId = hostname();

const localFs = await createLocalFsStorageProvider({
  deviceId,
  bucket: localBucket,
});

const client = createStorageClient({
  providers: [
    localFs,
    createR2StorageProvider({
      id: getStorageProviderId({
        protocol: "r2",
        accountId: process.env.R2_ACCOUNT_ID!,
        bucket: process.env.R2_BUCKET!,
      }),
      accountId: process.env.R2_ACCOUNT_ID!,
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
      bucket: process.env.R2_BUCKET!,
    }),
  ],
});

const { locator } = await client.create({
  provider: localFs.id,
  uniqueName: "demo.bin",
  sourceLocator: "D:/tmp/demo.bin",
});

await client.get({
  provider: localFs.id,
  uniqueName: locator,
  destLocator: "D:/tmp/out.bin",
});
```

## Layout

```text
src/
  core/          # client, registry, normalize-bucket, errors
  types/         # StorageProvider + locators
  discovery/     # getStorageProviderId + verifyStorageProvider
  providers/     # local-fs | r2
  index.ts       # r2 + discovery
  node.ts        # + localFs
docs/protocol.md
example/         # dev-only Express demos
```

## Dev demo

```bash
pnpm build
pnpm example
# http://127.0.0.1:3789/example/local-fs
```