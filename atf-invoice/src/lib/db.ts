import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { __atfPrisma?: PrismaClient };

export const prisma: PrismaClient = g.__atfPrisma ?? new PrismaClient();
if (!g.__atfPrisma) g.__atfPrisma = prisma;

export type Tx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
