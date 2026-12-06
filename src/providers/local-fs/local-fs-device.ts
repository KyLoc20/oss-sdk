import { hostname } from "node:os";
import { StorageError } from "../../core/errors.js";
import { parseLocalFsProviderId } from "../../types/local-fs-locator.js";

export function runtimeDeviceName(): string {
    return hostname();
}

export function deviceNamesMatch(expected: string, actual: string): boolean {
    if (process.platform === "win32") {
        return expected.toLowerCase() === actual.toLowerCase();
    }
    return expected === actual;
}

export function parseDeviceIdFromProviderId(providerId: string): string {
    const parsed = parseLocalFsProviderId(providerId);
    if (parsed == null) {
        throw new StorageError(`Invalid localFs provider id: ${providerId}`, {
            code: "CONFIG",
            provider: providerId,
        });
    }
    return parsed.deviceId;
}

/** Require provider id deviceId to match this machine's hostname (Windows: case-insensitive). */
export function assertLocalFsRuntimeDevice(providerId: string): void {
    const deviceId = parseDeviceIdFromProviderId(providerId);
    const runtime = runtimeDeviceName();
    if (!deviceNamesMatch(deviceId, runtime)) {
        throw new StorageError(
            `localFs device mismatch: provider deviceId "${deviceId}" does not match runtime "${runtime}"`,
            { code: "DEVICE_MISMATCH", provider: providerId },
        );
    }
}