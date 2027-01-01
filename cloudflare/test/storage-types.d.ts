/**
 * As much of Cloudflare's own types as the camp's classes name, for a test that runs those classes in
 * Node over SQLite (core-refuses.test.ts). The Worker itself is checked against the whole of them.
 */
type SqlStorageValue = ArrayBuffer | string | number | null;

interface SqlStorage {
  exec<T extends Record<string, SqlStorageValue>>(
    query: string,
    ...values: SqlStorageValue[]
  ): { toArray(): T[]; one(): T };
}

interface DurableObjectStorage {
  readonly sql: SqlStorage;
  readonly kv: {
    get<T>(key: string): T | undefined;
    put(key: string, value: unknown): void;
  };
  transactionSync<T>(work: () => T): T;
}
