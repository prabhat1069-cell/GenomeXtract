export interface CloudFileEntry {
  localPath: string;
  relativeKey: string;
  sizeBytes: number;
  sha256: string;
}

export interface CloudRemoteObject {
  key: string;
  sizeBytes: number;
  sha256?: string;
  lastModified: string;
}

export interface CloudAdapter {
  readonly providerName: string;
  testConnection(): Promise<{ ok: boolean; message: string }>;
  listObjects(prefix: string): Promise<CloudRemoteObject[]>;
  uploadFile(
    entry: CloudFileEntry,
    onProgress?: (uploadedBytes: number, totalBytes: number) => void
  ): Promise<{ remoteLocation: string; sha256: string }>;
  downloadFile(remoteKey: string, destinationPath: string): Promise<void>;
  deletePrefix(prefix: string): Promise<number>;
}

