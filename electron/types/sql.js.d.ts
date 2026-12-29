declare module 'sql.js' {
  export type SqlValue = number | string | Uint8Array | null;

  export interface Statement {
    bind(params?: SqlValue[] | Record<string, SqlValue>): boolean;
    step(): boolean;
    getAsObject(params?: SqlValue[] | Record<string, SqlValue>): Record<string, SqlValue>;
    run(params?: SqlValue[] | Record<string, SqlValue>): void;
    free(): boolean;
  }

  export interface Database {
    run(sql: string, params?: SqlValue[] | Record<string, SqlValue>): Database;
    prepare(sql: string, params?: SqlValue[] | Record<string, SqlValue>): Statement;
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | Buffer | null) => Database;
  }

  export default function initSqlJs(config?: {
    locateFile?: (file: string, prefix?: string) => string;
  }): Promise<SqlJsStatic>;
}

