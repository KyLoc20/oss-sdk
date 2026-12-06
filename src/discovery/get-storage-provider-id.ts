import { normalizeBucket } from "../core/normalize-bucket.js";
import { StorageConfigError } from "../core/errors.js";
import { buildLocalFsProviderId } from "../types/local-fs-locator.js";
import { R2_STORAGE_PREFIX } from "../types/provider-id.js";
import type { GetStorageProviderIdParams } from "./storage-protocol.js";

function requireIdSegment(label: string, value: unknown): string {
    if (typeof value !== "string" || value.trim() === "") {
        throw new StorageConfigError(`getStorageProviderId: ${label} is required`);
    }
    const trimmed = value.trim();
    if (trimmed.includes("/") || trimmed.includes(":")) {
        throw new StorageConfigError(
            `getStorageProviderId: ${label} must not contain ":" or "/" (got "${value}")`,
        );
    }
    return trimmed;
}

/**
 * Build the service-wide StorageProvider id from protocol + protocol-specific fields.
 *
 * - `r2` → `r2:{accountId}:{bucket}` (bucket normalized)
 * - `localFs` → `localFs:{deviceId}:{encodeURIComponent(canonicalBucket)}`
 */
export function getStorageProviderId(params: GetStorageProviderIdParams): string {
    const protocol = params.protocol;
    if (protocol === "r2") {
        const accountId = requireIdSegment("accountId", params.accountId);
        const bucket = normalizeBucket("r2", params.bucket);
        return `${R2_STORAGE_PREFIX}${accountId}:${bucket}`;
    }
    if (protocol === "localFs") {
        const deviceId = requireIdSegment("deviceId", params.deviceId);
        const bucket = normalizeBucket("localFs", params.bucket);
        return buildLocalFsProviderId(deviceId, bucket);
    }
    throw new StorageConfigError(`getStorageProviderId: unknown protocol "${String(protocol)}"`);
}