/**
 * As much of Cloudflare's own types as the camp's classes name, for what runs those classes in
 * Node over SQLite (core-refuses.test.ts, bench/object-memory.ts). The Worker itself is checked against the whole of them.
 */
type SqlStorageValue = ArrayBuffer | string | number | null;

interface SqlStorage {
  exec<T extends Record<string, SqlStorageValue>>(
    query: string,
    ...values: SqlStorageValue[]
  ): Iterable<T> & { toArray(): T[]; one(): T };
}

interface DurableObjectStorage {
  readonly sql: SqlStorage;
  readonly kv: {
    get(key: string): unknown;
    put(key: string, value: unknown): void;
    delete(key: string): boolean;
  };
  transactionSync<T>(work: () => T): T;
}
