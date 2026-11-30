import { prisma } from "../db";
import { getSettings } from "./settings";
import type { EditorCustomer } from "@/components/invoice-editor";

export async function editorData(includeCustomerId?: number) {
  const s = await getSettings();
  const customers: EditorCustomer[] = await prisma.customer.findMany({
    where: { deletedAt: null, OR: [{ status: "ACTIVE" }, ...(includeCustomerId ? [{ id: includeCustomerId }] : [])] },
    orderBy: { code: "asc" },
    select: { id: true, name: true, honorific: true, contactName: true, closingDay: true, payMonths: true, payDay: true, holidayAdjust: true, defaultUnitPrice: true, defaultTaxRate: true },
  });
  const banks = (await prisma.bankAccount.findMany({ where: { active: true }, orderBy: [{ isDefault: "desc" }, { sortOrder: "asc" }] })).map((b) => ({ id: b.id, label: `${b.bankName} ${b.branchName} ${b.accountType} ${b.accountNumber}`, isDefault: b.isDefault }));
  const itemMasters = await prisma.itemMaster.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } });
  const noteTemplates = await prisma.textTemplate.findMany({ where: { kind: "NOTES" }, orderBy: { id: "asc" } });
  return { s, customers, banks, itemMasters, noteTemplates };
}
