import { prisma } from "../db";
import { getSettings } from "./settings";
import { qtyString } from "../money";
import { todayJST } from "../dates";
import type { WLValues } from "@/components/worklog-form";

export function toValues(w: { workDate: string; customerId: number; siteId: number | null; description: string; manDaysX1000: number; unitPrice: number; workMinutes: number | null; taxCategory: string; notes: string; expenses: { kind: string; label: string; amount: number }[] }): WLValues {
  const e = (k: string) => String(w.expenses.filter((x) => x.kind === k).reduce((s, x) => s + x.amount, 0) || "");
  return {
    workDate: w.workDate,
    customerId: w.customerId,
    siteId: w.siteId ?? "",
    description: w.description,
    manDays: qtyString(w.manDaysX1000),
    unitPrice: String(w.unitPrice),
    workHours: w.workMinutes ? String(w.workMinutes / 60) : "",
    transport: e("TRANSPORT"),
    highway: e("HIGHWAY"),
    parking: e("PARKING"),
    material: e("MATERIAL"),
    other: e("OTHER"),
    otherLabel: w.expenses.find((x) => x.kind === "OTHER")?.label ?? "",
    taxCategory: w.taxCategory,
    notes: w.notes,
  };
}

export async function workLogFormData() {
  const s = await getSettings();
  const customers = await prisma.customer.findMany({ where: { deletedAt: null, status: "ACTIVE" }, orderBy: { code: "asc" }, select: { id: true, name: true, defaultUnitPrice: true, defaultTaxRate: true } });
  const sites = await prisma.site.findMany({ where: { deletedAt: null, status: { in: ["PLANNED", "ACTIVE", "PAUSED"] } }, select: { id: true, name: true, customerId: true, unitPrice: true } });
  const recent = await prisma.workLog.findMany({ where: { deletedAt: null }, orderBy: [{ createdAt: "desc" }], take: 60, include: { expenses: true } });
  const recentCustomerIds = [...new Set(recent.map((r) => r.customerId))].slice(0, 5);
  const recentSiteIds = [...new Set(recent.filter((r) => r.siteId).map((r) => r.siteId!))].slice(0, 8);
  const descCount = new Map<string, number>();
  for (const r of recent) if (r.description) descCount.set(r.description, (descCount.get(r.description) ?? 0) + 1);
  const descriptions = [...descCount.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d).slice(0, 20);
  return {
    customers,
    sites,
    defaultUnitPrice: s.defaultUnitPrice,
    lastLog: recent[0] ? toValues(recent[0]) : null,
    recentCustomerIds,
    recentSiteIds,
    descriptions,
    today: todayJST(),
  };
}
