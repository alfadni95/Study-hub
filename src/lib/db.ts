import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";
import { paths } from "./env";

const globalForDb = globalThis as unknown as { __db?: PrismaClient };

function create() {
  return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: `file:${paths.db}` }) });
}

export const db: PrismaClient = globalForDb.__db ?? (globalForDb.__db = create());
