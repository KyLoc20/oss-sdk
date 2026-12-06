import { access, lstat, mkdir, realpath, rm, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { normalizeUniqueName } from "../../core/body.js";
import { StorageConfigError, StorageError, StorageNotFoundError } from "../../core/errors.js";
import { downloadUrlToFile } from "../../core/http.js";
import {
    assertLocalFsBucketReady,
    normalizeLocalFsBucketSync,
} from "../../core/normalize-bucket.js";
import {
    assertSourceFilePath,
    copyFileStream,
    isHttpUrl,
    prepareDestFile,
} from "../../core/path-io.js";
import { getStorageProviderId } from "../../discovery/get-storage-provider-id.js";
import {
    encodeLocalFsLocator,
    parseLocalFsProviderId,
    resolveLocalFsObjectRef,
} from "../../types/local-fs-locator.js";
import type {
    CheckExistParams,
    CheckExistResult,
    CreateParams,
    CreateResult,
    DeleteParams,
    GetParams,
    GetResult,
    StorageProvider,
} from "../../types/storage.types.js";
import { assertLocalFsRuntimeDevice } from "./local-fs-device.js";

export interface LocalFsStorageProviderOptions {
    /** Device id (e.g. hostname); used with bucket in {@link getStorageProviderId}. */
    deviceId: string;
    /**
     * Absolute bucket root (落盘目录). Normalized and validated at init.
     * @deprecated Use `bucket`. */
    rootDir?: string;
    /** Absolute bucket root (落盘目录). Normalized and validated at init. */
    bucket?: string;
    /**
     * Expected full provider id. When omitted, derived via getStorageProviderId.
     * When set, must match the derived id.
     */
    id?: string;
    /** Optional HTTP base that maps keys to downloadable URLs (not used as CreateResult.locator). */
    publicBaseUrl?: string;
    /**
     * When false (default), reject paths whose symlink chain escapes bucket root.
     */
    allowSymlinksOutsideRoot?: boolean;
    /**
     * When true (default), require os.hostname() to match deviceId before I/O.
     * verifyStorageProvider passes false.
     */
    strictRuntimeDevice?: boolean;
}

export interface LocalFsStorageProvider extends StorageProvider {
    readonly kind: "localFs";
    readonly id: string;
    readonly deviceId: string;
    readonly bucket: string;
    /** @deprecated Use `bucket`. */
    readonly rootDir: string;
    resolvePath(key: string, bucket?: string): string;
    objectLocator(key: string, bucket?: string): string;
    /** @internal verifyStorageProvider sets false to skip hostname check. */
    readonly strictRuntimeDevice?: boolean;
}

function assertInsideRoot(rootDir: string, absolutePath: string, providerId: string): void {
    const root = resolve(rootDir);
    const absolute = resolve(absolutePath);
    const rel = relative(root, absolute);
    if (rel === "" || (!rel.startsWith("..") && !rel.split(sep).includes(".."))) {
        return;
    }
    throw new StorageError(`Path escapes storage bucket: ${absolutePath}`, {
        code: "PATH_ESCAPE",
        provider: providerId,
    });
}

async function assertNoSymlinkEscape(
    rootDir: string,
    absolutePath: string,
    providerId: string,
): Promise<void> {
    const realRoot = await realpath(rootDir);
    assertInsideRoot(realRoot, absolutePath, providerId);

    const rel = relative(rootDir, absolutePath);
    if (rel.startsWith("..")) {
        throw new StorageError(`Path escapes storage bucket: ${absolutePath}`, {
            code: "PATH_ESCAPE",
            provider: providerId,
        });
    }

    let current = rootDir;
    const parts = rel.split(sep).filter((p) => p && p !== ".");
    for (const part of parts) {
        current = join(current, part);
        try {
            const st = await lstat(current);
            if (st.isSymbolicLink()) {
                const real = await realpath(current);
                assertInsideRoot(realRoot, real, providerId);
            }
        } catch (error) {
            const code = (error as NodeJS.ErrnoException)?.code;
            if (code === "ENOENT") {
                break;
            }
            throw error;
        }
    }

    try {
        const realTarget = await realpath(absolutePath);
        assertInsideRoot(realRoot, realTarget, providerId);
    } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        if (code !== "ENOENT") {
            throw error;
        }
    }
}

function guardRuntime(provider: LocalFsStorageProvider): void {
    if (provider.strictRuntimeDevice !== false) {
        assertLocalFsRuntimeDevice(provider.id);
    }
}

type LocalFsProviderInternal = LocalFsStorageProvider & { strictRuntimeDevice: boolean };

/** Local filesystem provider (Node only). Ids: `localFs:{deviceId}:{bucketToken}`. */
export async function createLocalFsStorageProvider(
    input: LocalFsStorageProviderOptions,
): Promise<LocalFsStorageProvider> {
    const rawBucket = input.bucket ?? input.rootDir;
    if (rawBucket == null || rawBucket.trim() === "") {
        throw new StorageConfigError("LocalFsStorageProviderOptions.bucket is required", "localFs");
    }
    const deviceId = input.deviceId?.trim();
    if (deviceId == null || deviceId === "") {
        throw new StorageConfigError("LocalFsStorageProviderOptions.deviceId is required", "localFs");
    }

    const bucket = normalizeLocalFsBucketSync(rawBucket);
    await assertLocalFsBucketReady(bucket);

    const derivedId = getStorageProviderId({ protocol: "localFs", deviceId, bucket });
    const id = input.id?.trim() ? input.id.trim() : derivedId;
    if (id !== derivedId) {
        throw new StorageConfigError(
            `LocalFs provider id does not match getStorageProviderId(localFs): got "${id}", expected "${derivedId}"`,
            "localFs",
        );
    }
    if (parseLocalFsProviderId(id)?.bucket !== bucket) {
        throw new StorageConfigError("LocalFs provider id bucket token does not match bucket path", "localFs");
    }

    const allowSymlinksOutsideRoot = input.allowSymlinksOutsideRoot === true;
    const strictRuntimeDevice = input.strictRuntimeDevice !== false;

    function bucketForOp(override?: string): string {
        return override != null && override.trim() !== ""
            ? normalizeLocalFsBucketSync(override)
            : bucket;
    }

    function resolvePath(key: string, bucketOverride?: string): string {
        const objectKey = normalizeUniqueName(key);
        const root = bucketForOp(bucketOverride);
        const absolute = resolve(root, objectKey.split("/").join(sep));
        assertInsideRoot(root, absolute, id);
        return absolute;
    }

    async function resolvePathSafe(key: string, bucketOverride?: string): Promise<string> {
        const absolute = resolvePath(key, bucketOverride);
        const root = bucketForOp(bucketOverride);
        if (!allowSymlinksOutsideRoot) {
            await assertNoSymlinkEscape(root, absolute, id);
        }
        return absolute;
    }

    function objectLocator(key: string, bucketOverride?: string): string {
        const objectKey = normalizeUniqueName(key);
        return encodeLocalFsLocator(bucketForOp(bucketOverride), objectKey);
    }

    const provider: LocalFsProviderInternal = {
        kind: "localFs",
        id,
        deviceId,
        bucket,
        rootDir: bucket,
        strictRuntimeDevice,
        resolvePath,
        objectLocator,

        async checkExist(params: CheckExistParams): Promise<CheckExistResult> {
            guardRuntime(provider);
            const ref = resolveLocalFsObjectRef(params.uniqueName, bucket, params.bucket);
            const absolute = await resolvePathSafe(ref.key, ref.bucket);
            try {
                const info = await stat(absolute);
                if (!info.isFile()) {
                    return { exists: false };
                }
                return {
                    exists: true,
                    size: info.size,
                    lastModified: info.mtime,
                    locator: ref.locator,
                };
            } catch (error) {
                const code = (error as NodeJS.ErrnoException)?.code;
                if (code === "ENOENT") {
                    return { exists: false };
                }
                throw new StorageError(`LocalFs checkExist failed for ${ref.key}`, {
                    code: "CHECK_FAILED",
                    provider: id,
                    cause: error,
                });
            }
        },

        async get(params: GetParams): Promise<GetResult> {
            guardRuntime(provider);
            const ref = resolveLocalFsObjectRef(params.uniqueName, bucket, params.bucket);
            const absolute = await resolvePathSafe(ref.key, ref.bucket);
            try {
                const info = await stat(absolute);
                if (!info.isFile()) {
                    throw new StorageNotFoundError(ref.key, id);
                }
                const { dest, existingSize } = await prepareDestFile(params.destLocator, {
                    overwrite: params.overwrite,
                    resume: params.resume,
                });
                if (
                    existingSize > 0 &&
                    params.resume !== false &&
                    existingSize === info.size &&
                    params.overwrite !== true
                ) {
                    params.onProgress?.({ phase: "download", transferred: info.size, total: info.size });
                    return {
                        uniqueName: ref.key,
                        destLocator: dest,
                        size: info.size,
                    };
                }
                await copyFileStream(absolute, dest);
                params.onProgress?.({ phase: "download", transferred: info.size, total: info.size });
                return {
                    uniqueName: ref.key,
                    destLocator: dest,
                    size: info.size,
                };
            } catch (error) {
                if (error instanceof StorageError) {
                    throw error;
                }
                const code = (error as NodeJS.ErrnoException)?.code;
                if (code === "ENOENT") {
                    throw new StorageNotFoundError(ref.key, id);
                }
                throw new StorageError(`LocalFs get failed for ${ref.key}`, {
                    code: "GET_FAILED",
                    provider: id,
                    cause: error,
                });
            }
        },

        async create(params: CreateParams): Promise<CreateResult> {
            guardRuntime(provider);
            const ref = resolveLocalFsObjectRef(params.uniqueName, bucket, params.bucket);
            const absolute = await resolvePathSafe(ref.key, ref.bucket);
            try {
                if (params.upsert === false) {
                    try {
                        await access(absolute);
                        throw new StorageError(`Object already exists: ${ref.key}`, {
                            code: "ALREADY_EXISTS",
                            provider: id,
                        });
                    } catch (error) {
                        if (error instanceof StorageError) {
                            throw error;
                        }
                    }
                }

                await mkdir(dirname(absolute), { recursive: true });

                let size: number;
                if (isHttpUrl(params.sourceLocator)) {
                    const downloaded = await downloadUrlToFile({
                        url: params.sourceLocator.trim(),
                        destLocator: absolute,
                        overwrite: true,
                        resume: false,
                        proxyUrl: params.proxyUrl,
                        signal: params.signal,
                        onProgress: params.onProgress
                            ? (p) => params.onProgress?.({ ...p, phase: "upload" })
                            : undefined,
                        provider: id,
                        uniqueName: ref.key,
                        allowPrivateNetwork: params.allowPrivateNetwork === true,
                    });
                    size = downloaded.size;
                } else {
                    const source = await assertSourceFilePath(params.sourceLocator);
                    await copyFileStream(source.path, absolute);
                    size = source.size;
                    params.onProgress?.({ phase: "upload", transferred: size, total: size });
                }

                return {
                    uniqueName: ref.key,
                    locator: ref.locator,
                    size,
                    contentType: params.contentType,
                };
            } catch (error) {
                if (error instanceof StorageError) {
                    throw error;
                }
                throw new StorageError(`LocalFs create failed for ${ref.key}`, {
                    code: "CREATE_FAILED",
                    provider: id,
                    cause: error,
                });
            }
        },

        async delete(params: DeleteParams): Promise<void> {
            guardRuntime(provider);
            const ref = resolveLocalFsObjectRef(params.uniqueName, bucket, params.bucket);
            const absolute = await resolvePathSafe(ref.key, ref.bucket);
            try {
                await rm(absolute, { force: true });
            } catch (error) {
                throw new StorageError(`LocalFs delete failed for ${ref.key}`, {
                    code: "DELETE_FAILED",
                    provider: id,
                    cause: error,
                });
            }
        },

        async probe() {
            try {
                await access(bucket);
                return { ok: true as const, detail: { bucket, deviceId, id } };
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return { ok: false as const, error: message };
            }
        },
    };

    return provider;
}

/** @deprecated Prefer provider.create({ uniqueName, sourceLocator }). */
export async function putLocalFileFromPath(
    provider: LocalFsStorageProvider,
    uniqueName: string,
    sourcePath: string,
    options?: Omit<CreateParams, "uniqueName" | "sourceLocator">,
): Promise<CreateResult> {
    return provider.create({ uniqueName, sourceLocator: sourcePath, ...options });
}