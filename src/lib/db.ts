import { getDb } from "coze-coding-dev-sdk";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schemaDef from "../storage/database/shared/schema";

export type DBSchema = typeof schemaDef;

type Db = NodePgDatabase<DBSchema>;

let dbInstance: Db | null = null;

export async function db(): Promise<Db> {
  if (!dbInstance) {
    dbInstance = await getDb<DBSchema>(schemaDef);
  }
  return dbInstance;
}