import { normalizeUniqueName } from "../core/body.js";
import { StorageConfigError } from "../core/errors.js";
import { normalizeLocalFsBucketSync } from "../core/normalize-bucket.js";

export const LOCAL_FS_PROVIDER_PREFIX = "localFs:";
export const LOCAL_FS_LOCATOR_PREFIX = "localFs:";

/** Same encoding for provider id bucket token and locator bucket segment. */
export function encodeLocalFsBucketToken(canonicalBucket: string): string {
    const canonical = normalizeLocalFsBucketSync(canonicalBucket);
    return encodeURIComponent(canonical);
}

export function decodeLocalFsBucketToken(bucketToken: string): string {
    const trimmed = bucketToken.trim();
    if (trimmed === "") {
        throw new StorageConfigError("decodeLocalFsBucketToken: empty bucket token");
    }
    try {
        return decodeURIComponent(trimmed);
    } catch {
        throw new StorageConfigError(`decodeLocalFsBucketToken: invalid token "${bucketToken}"`);
    }
}

export function buildLocalFsProviderId(deviceId: string, canonicalBucket: string): string {
    const device = deviceId.trim();
    if (device === "" || device.includes(":") || device.includes("/")) {
        throw new StorageConfigError(
            `buildLocalFsProviderId: deviceId must not be empty or contain ":" or "/" (got "${deviceId}")`,
        );
    }
    const bucketToken = encodeLocalFsBucketToken(canonicalBucket);
    return `${LOCAL_FS_PROVIDER_PREFIX}${device}:${bucketToken}`;
}

export function parseLocalFsProviderId(raw: string): { deviceId: string; bucketToken: string; bucket: string } | null {
    const value = raw.trim();
    if (!value.startsWith(LOCAL_FS_PROVIDER_PREFIX)) {
        return null;
    }
    const rest = value.slice(LOCAL_FS_PROVIDER_PREFIX.length);
    const colon = rest.indexOf(":");
    if (colon <= 0 || colon === rest.length - 1) {
        return null;
    }
    const deviceId = rest.slice(0, colon);
    const bucketToken = rest.slice(colon + 1);
    if (deviceId.includes("/") || bucketToken === "") {
        return null;
    }
    try {
        const bucket = decodeLocalFsBucketToken(bucketToken);
        return { deviceId, bucketToken, bucket };
    } catch {
        return null;
    }
}

export function isLocalFsStorageProviderId(stored: string | null | undefined): boolean {
    return parseLocalFsProviderId(stored ?? "") != null;
}

export function encodeLocalFsLocator(canonicalBucket: string, key: string): string {
    const normalizedKey = normalizeUniqueName(key);
    const bucketToken = encodeLocalFsBucketToken(canonicalBucket);
    return `${LOCAL_FS_LOCATOR_PREFIX}${bucketToken}/${normalizedKey}`;
}

export function parseLocalFsLocator(raw: string): { bucket: string; key: string; bucketToken: string } | null {
    const value = raw.trim();
    if (!value.startsWith(LOCAL_FS_LOCATOR_PREFIX)) {
        return null;
    }
    const body = value.slice(LOCAL_FS_LOCATOR_PREFIX.length);
    const slash = body.indexOf("/");
    if (slash <= 0 || slash === body.length - 1) {
        return null;
    }
    const bucketToken = body.slice(0, slash);
    const key = body.slice(slash + 1).replace(/^\/+/, "");
    if (key === "") {
        return null;
    }
    try {
        const bucket = decodeLocalFsBucketToken(bucketToken);
        return { bucket, key, bucketToken };
    } catch {
        return null;
    }
}

export function isLocalFsObjectLocator(stored: string | null | undefined): boolean {
    return parseLocalFsLocator(stored ?? "") != null;
}

export function resolveLocalFsObjectRef(
    uniqueNameOrLocator: string,
    defaultBucket: string,
    optionsBucket?: string,
): { bucket: string; key: string; locator: string } {
    const parsed = parseLocalFsLocator(uniqueNameOrLocator);
    if (parsed != null) {
        const bucket = normalizeLocalFsBucketSync(optionsBucket ?? parsed.bucket);
        return {
            bucket,
            key: parsed.key,
            locator: encodeLocalFsLocator(bucket, parsed.key),
        };
    }
    const key = normalizeUniqueName(uniqueNameOrLocator);
    const bucket = normalizeLocalFsBucketSync(optionsBucket ?? defaultBucket);
    return { bucket, key, locator: encodeLocalFsLocator(bucket, key) };
}