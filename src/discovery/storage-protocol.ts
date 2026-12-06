/** Wire protocol ids for discovery. Maps to provider kinds. */
export type StorageProtocol = "r2" | "localFs";

export type GetStorageProviderIdParams =
    | {
          protocol: "r2";
          accountId: string;
          bucket: string;
      }
    | {
          protocol: "localFs";
          deviceId: string;
          bucket: string;
      };

export type VerifyStorageProviderParams =
    | {
          protocol: "r2";
          accountId: string;
          bucket: string;
          accessKeyId: string;
          secretAccessKey: string;
          /** Optional S3 API endpoint override. */
          endpoint?: string;
          region?: string;
      }
    | {
          protocol: "localFs";
          deviceId: string;
          bucket: string;
      };

export interface VerifyStorageProviderResult {
    ok: boolean;
    protocol: StorageProtocol;
    /** Set when id can be derived. */
    providerId?: string;
    /** Canonical bucket (r2 name or localFs absolute path). */
    bucket?: string;
    /** Human-readable failure. */
    error?: string;
    /** Optional probe detail (e.g. endpoint). */
    detail?: Record<string, unknown>;
}