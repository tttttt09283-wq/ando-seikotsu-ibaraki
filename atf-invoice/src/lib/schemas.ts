// 入力値の検証（画面とサーバーで共通に使う）
import { z } from "zod";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日付を選んでください");
const optDate = z.union([dateStr, z.literal(""), z.null()]).optional().transform((v) => (v ? v : null));
const yenInt = z.coerce.number({ invalid_type_error: "数字で入力してください" }).int("円単位の整数で入力してください").min(-999_999_999).max(999_999_999);
const posYen = z.coerce.number({ invalid_type_error: "数字で入力してください" }).int("円単位の整数で入力してください").min(0, "0以上で入力してください").max(999_999_999);
const qty = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).normalize("NFKC").trim())
  .refine((v) => /^\d{1,6}(\.\d{1,3})?$/.test(v), "数量は小数第3位までの数字で入力してください");
const taxCat = z.enum(["T10", "T8", "EXEMPT", "NONTAX"]);
const text = (max: number) => z.string().max(max, `${max}文字以内で入力してください`).default("");

export const invoiceItemSchema = z.object({
  siteName: text(100),
  workDateText: text(100),
  description: z.string().min(1, "品目・作業内容を入力してください").max(200),
  quantity: qty,
  unit: text(10),
  unitPrice: posYen,
  taxCategory: taxCat,
  isDiscount: z.boolean().default(false),
});

export const invoiceSchema = z.object({
  customerId: z.coerce.number().int().positive("取引先を選んでください"),
  billToName: z.string().min(1, "請求先名を入力してください").max(100),
  honorific: z.enum(["御中", "様", ""]).default("御中"),
  contactName: text(50),
  issueDate: dateStr,
  subject: text(100),
  periodStart: optDate,
  periodEnd: optDate,
  dueDate: optDate,
  paymentMethodText: text(50),
  issuerName: text(50),
  bankAccountId: z.coerce.number().int().positive().nullable().optional(),
  notes: text(1000),
  priceMode: z.enum(["EXCLUSIVE", "INCLUSIVE"]).default("EXCLUSIVE"),
  items: z.array(invoiceItemSchema).max(500, "明細は500行までです"),
  workLogIds: z.array(z.number().int().positive()).default([]),
});
export type InvoiceInput = z.input<typeof invoiceSchema>;
export type InvoiceParsed = z.output<typeof invoiceSchema>;

export const customerSchema = z.object({
  code: z.string().max(20).optional().default(""),
  name: z.string().min(1, "会社名を入力してください").max(100),
  nameKana: text(100),
  contactName: text(50),
  honorific: z.enum(["御中", "様"]).default("御中"),
  postalCode: z.string().max(10).regex(/^(\d{3}-?\d{4})?$/, "郵便番号は 123-4567 の形で入力してください").default(""),
  address: text(200),
  phone: z.string().max(20).regex(/^[\d\-+() ]*$/, "電話番号は数字とハイフンで入力してください").default(""),
  email: z.union([z.literal(""), z.string().email("メールアドレスの形式が正しくありません").max(100)]).default(""),
  lineTarget: text(100),
  payerName: text(100),
  aliases: text(500),
  closingDay: z.coerce.number().int().min(1).max(31),
  payMonths: z.coerce.number().int().min(0).max(6),
  payDay: z.coerce.number().int().min(1).max(31),
  holidayAdjust: z.enum(["NONE", "BEFORE", "AFTER"]),
  defaultUnitPrice: z.union([z.literal(""), posYen]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  defaultTaxRate: z.coerce.number().int().refine((v) => [10, 8, 0].includes(v), "税率は10・8・0のいずれかです"),
  transferFeeBearer: z.enum(["CUSTOMER", "US"]),
  sendMethod: z.enum(["LINE", "EMAIL", "POST", "HAND", "OTHER"]),
  notes: text(1000),
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
});

export const siteSchema = z.object({
  name: z.string().min(1, "現場名を入力してください").max(100),
  customerId: z.coerce.number().int().positive("取引先を選んでください"),
  address: text(200),
  description: text(200),
  startDate: optDate,
  endPlannedDate: optDate,
  completedDate: optDate,
  manager: text(50),
  unitPrice: z.union([z.literal(""), posYen]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  contractAmount: z.union([z.literal(""), posYen]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  status: z.enum(["PLANNED", "ACTIVE", "PAUSED", "DONE", "BILLED"]),
  notes: text(1000),
});

export const workLogSchema = z.object({
  workDates: z.array(dateStr).min(1, "作業日を選んでください").max(31, "一度に登録できるのは31日分までです"),
  customerId: z.coerce.number().int().positive("取引先を選んでください"),
  siteId: z.union([z.coerce.number().int().positive(), z.literal(""), z.null()]).optional().transform((v) => (v ? Number(v) : null)),
  newSiteName: text(100),
  description: text(200),
  manDays: qty,
  unitPrice: posYen,
  workHours: z.union([z.literal(""), z.coerce.number().min(0).max(24)]).optional(),
  transport: posYen.default(0),
  highway: posYen.default(0),
  parking: posYen.default(0),
  material: posYen.default(0),
  other: posYen.default(0),
  otherLabel: text(50),
  taxCategory: taxCat,
  notes: text(500),
});
export type WorkLogInput = z.input<typeof workLogSchema>;

export const paymentSchema = z.object({
  paymentDate: dateStr,
  amount: z.coerce.number().int("円単位の整数で入力してください").positive("入金額は1円以上で入力してください").max(999_999_999),
  method: z.enum(["BANK", "CASH", "OTHER"]),
  notes: text(500),
  customerId: z.coerce.number().int().positive().nullable().optional(),
  allocations: z
    .array(z.object({ invoiceId: z.number().int().positive(), amount: z.coerce.number().int().min(0) }))
    .default([]),
  feeAmount: z.coerce.number().int().min(0).max(100000).default(0),
  feeInvoiceId: z.number().int().positive().nullable().optional(),
  feeDecision: z.enum(["NONE", "PENDING", "APPROVED"]).default("NONE"),
  bankTransactionId: z.number().int().positive().nullable().optional(),
});
export type PaymentInput = z.input<typeof paymentSchema>;

export function firstError(e: z.ZodError): string {
  const i = e.issues[0];
  return i ? `${i.path.length ? i.path.join(".") + "：" : ""}${i.message}` : "入力内容を確認してください";
}
