export {
    assertLocalFsBucketReady,
    normalizeBucket,
    normalizeLocalFsBucketSync,
    normalizeR2BucketName,
} from "../core/normalize-bucket.js";
export { getStorageProviderId } from "./get-storage-provider-id.js";
export type {
    GetStorageProviderIdParams,
    StorageProtocol,
    VerifyStorageProviderParams,
    VerifyStorageProviderResult,
} from "./storage-protocol.js";
export { verifyStorageProvider } from "./verify-storage-provider.js";
