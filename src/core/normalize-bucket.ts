import { access, stat } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { resolve } from "node:path";
import { StorageConfigError } from "./errors.js";
import type { StorageProviderKind } from "../types/storage.types.js";

/**
 * Normalize an R2 bucket name (sync). Throws {@link StorageConfigError} on invalid input.
 */
export function normalizeR2BucketName(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed === "") {
        throw new StorageConfigError("normalizeBucket(r2): bucket is required");
    }
    if (trimmed.includes(":") || trimmed.includes("/")) {
        throw new StorageConfigError(
            `normalizeBucket(r2): bucket must not contain ":" or "/" (got "${raw}")`,
        );
    }
    return trimmed;
}

/**
 * Canonical absolute path for a localFs bucket root (sync). Throws on empty input.
 */
export function normalizeLocalFsBucketSync(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed === "") {
        throw new StorageConfigError("normalizeBucket(localFs): bucket is required");
    }
    let absolute = resolve(trimmed);
    absolute = absolute.replace(/\\/g, "/");
    if (/^[a-z]:/i.test(absolute)) {
        absolute = absolute[0].toUpperCase() + absolute.slice(1);
    }
    if (absolute.length > 3 && absolute.endsWith("/")) {
        absolute = absolute.replace(/\/+$/, "");
    }
    return absolute;
}

/**
 * Ensure localFs bucket root exists, is a directory, and is writable.
 */
export async function assertLocalFsBucketReady(canonicalBucket: string): Promise<void> {
    let info;
    try {
        info = await stat(canonicalBucket);
    } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        throw new StorageConfigError(
            code === "ENOENT"
                ? `normalizeBucket(localFs): bucket path does not exist: ${canonicalBucket}`
                : `normalizeBucket(localFs): cannot stat bucket path: ${canonicalBucket}`,
            "localFs",
        );
    }
    if (!info.isDirectory()) {
        throw new StorageConfigError(
            `normalizeBucket(localFs): bucket path is not a directory: ${canonicalBucket}`,
            "localFs",
        );
    }
    try {
        await access(canonicalBucket, fsConstants.W_OK);
    } catch {
        throw new StorageConfigError(
            `normalizeBucket(localFs): bucket path is not writable: ${canonicalBucket}`,
            "localFs",
        );
    }
}

/**
 * Normalize bucket input for discovery and provider init.
 * localFs: sync path canonicalization only — call {@link assertLocalFsBucketReady} before use.
 */
export function normalizeBucket(kind: "r2", raw: string): string;
export function normalizeBucket(kind: "localFs", raw: string): string;
export function normalizeBucket(kind: Extract<StorageProviderKind, "r2" | "localFs">, raw: string): string {
    if (kind === "r2") {
        return normalizeR2BucketName(raw);
    }
    if (kind === "localFs") {
        return normalizeLocalFsBucketSync(raw);
    }
    throw new StorageConfigError(`normalizeBucket: unsupported kind "${String(kind)}"`);
}