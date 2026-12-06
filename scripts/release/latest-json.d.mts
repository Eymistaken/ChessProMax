export declare const REPO: string;

export interface UpdateManifest {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, { signature: string; url: string }>;
}

export declare function buildManifest(
  files: string[],
  readSig: (name: string) => string,
  opts: { tag: string; date?: Date; repo?: string },
): UpdateManifest;
