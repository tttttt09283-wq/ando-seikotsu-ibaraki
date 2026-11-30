-- CreateTable
CREATE TABLE "CompanySettings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "companyName" TEXT NOT NULL DEFAULT '',
    "tradeName" TEXT NOT NULL DEFAULT '',
    "representative" TEXT NOT NULL DEFAULT '',
    "issuerName" TEXT NOT NULL DEFAULT '',
    "postalCode" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "fax" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "invoiceRegNo" TEXT NOT NULL DEFAULT '',
    "logoFileId" INTEGER,
    "sealFileId" INTEGER,
    "defaultTaxRate" INTEGER NOT NULL DEFAULT 10,
    "taxRounding" TEXT NOT NULL DEFAULT 'ROUND',
    "defaultUnitPrice" INTEGER NOT NULL DEFAULT 18000,
    "defaultClosingDay" INTEGER NOT NULL DEFAULT 31,
    "defaultPayMonths" INTEGER NOT NULL DEFAULT 1,
    "defaultPayDay" INTEGER NOT NULL DEFAULT 31,
    "defaultHolidayAdjust" TEXT NOT NULL DEFAULT 'NONE',
    "numberFormat" TEXT NOT NULL DEFAULT 'YM',
    "numberPrefix" TEXT NOT NULL DEFAULT 'INV',
    "numberDigits" INTEGER NOT NULL DEFAULT 4,
    "pdfTemplate" TEXT NOT NULL DEFAULT 'standard',
    "defaultNotes" TEXT NOT NULL DEFAULT '',
    "defaultSendMessage" TEXT NOT NULL DEFAULT '',
    "defaultPaymentText" TEXT NOT NULL DEFAULT '銀行振込',
    "pdfRootDir" TEXT NOT NULL DEFAULT '',
    "backupDir" TEXT NOT NULL DEFAULT '',
    "fiscalStartMonth" INTEGER NOT NULL DEFAULT 1,
    "aggregationMode" TEXT NOT NULL DEFAULT 'SITE_PRICE',
    "notifyDaysBefore" TEXT NOT NULL DEFAULT '7,3,0',
    "backupKeepDaily" INTEGER NOT NULL DEFAULT 7,
    "backupKeepWeekly" INTEGER NOT NULL DEFAULT 4,
    "backupKeepMonthly" INTEGER NOT NULL DEFAULT 12,
    "setupCompleted" BOOLEAN NOT NULL DEFAULT false,
    "setupStep" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "BankAccount" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "bankName" TEXT NOT NULL,
    "branchName" TEXT NOT NULL DEFAULT '',
    "branchCode" TEXT NOT NULL DEFAULT '',
    "accountType" TEXT NOT NULL DEFAULT '普通',
    "accountNumber" TEXT NOT NULL,
    "accountHolder" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKana" TEXT NOT NULL DEFAULT '',
    "contactName" TEXT NOT NULL DEFAULT '',
    "honorific" TEXT NOT NULL DEFAULT '御中',
    "postalCode" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "lineTarget" TEXT NOT NULL DEFAULT '',
    "payerName" TEXT NOT NULL DEFAULT '',
    "closingDay" INTEGER NOT NULL DEFAULT 31,
    "payMonths" INTEGER NOT NULL DEFAULT 1,
    "payDay" INTEGER NOT NULL DEFAULT 31,
    "holidayAdjust" TEXT NOT NULL DEFAULT 'NONE',
    "defaultUnitPrice" INTEGER,
    "defaultTaxRate" INTEGER NOT NULL DEFAULT 10,
    "transferFeeBearer" TEXT NOT NULL DEFAULT 'CUSTOMER',
    "sendMethod" TEXT NOT NULL DEFAULT 'LINE',
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "CustomerPayerAlias" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "customerId" INTEGER NOT NULL,
    "alias" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerPayerAlias_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Site" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "customerId" INTEGER NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "startDate" TEXT,
    "endPlannedDate" TEXT,
    "completedDate" TEXT,
    "manager" TEXT NOT NULL DEFAULT '',
    "unitPrice" INTEGER,
    "contractAmount" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT NOT NULL DEFAULT '',
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Site_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WorkLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "workDate" TEXT NOT NULL,
    "customerId" INTEGER NOT NULL,
    "siteId" INTEGER,
    "description" TEXT NOT NULL DEFAULT '',
    "manDaysX1000" INTEGER NOT NULL DEFAULT 0,
    "unitPrice" INTEGER NOT NULL DEFAULT 0,
    "workMinutes" INTEGER,
    "taxCategory" TEXT NOT NULL DEFAULT 'T10',
    "notes" TEXT NOT NULL DEFAULT '',
    "billingStatus" TEXT NOT NULL DEFAULT 'UNBILLED',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WorkLog_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WorkLog_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WorkLogExpense" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "workLogId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "amount" INTEGER NOT NULL,
    CONSTRAINT "WorkLogExpense_workLogId_fkey" FOREIGN KEY ("workLogId") REFERENCES "WorkLog" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ItemMaster" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '式',
    "unitPrice" INTEGER NOT NULL DEFAULT 0,
    "taxCategory" TEXT NOT NULL DEFAULT 'T10',
    "kind" TEXT NOT NULL DEFAULT 'OTHER',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "sendStatus" TEXT NOT NULL DEFAULT 'UNSENT',
    "invoiceNumber" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "customerId" INTEGER NOT NULL,
    "billToName" TEXT NOT NULL DEFAULT '',
    "honorific" TEXT NOT NULL DEFAULT '御中',
    "contactName" TEXT NOT NULL DEFAULT '',
    "issueDate" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "periodStart" TEXT,
    "periodEnd" TEXT,
    "dueDate" TEXT,
    "paymentMethodText" TEXT NOT NULL DEFAULT '銀行振込',
    "issuerName" TEXT NOT NULL DEFAULT '',
    "bankAccountId" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "priceMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE',
    "taxRounding" TEXT NOT NULL DEFAULT 'ROUND',
    "subtotal" INTEGER NOT NULL DEFAULT 0,
    "discountTotal" INTEGER NOT NULL DEFAULT 0,
    "taxTotal" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "breakdownJson" TEXT NOT NULL DEFAULT '[]',
    "companySnapshot" TEXT,
    "customerSnapshot" TEXT,
    "bankSnapshot" TEXT,
    "sealSnapshotPath" TEXT,
    "sourceType" TEXT NOT NULL DEFAULT 'MANUAL',
    "copiedFromId" INTEGER,
    "issueError" TEXT,
    "issuedAt" DATETIME,
    "cancelledAt" DATETIME,
    "cancelReason" TEXT,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Invoice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Invoice_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InvoiceItem" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "invoiceId" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "siteName" TEXT NOT NULL DEFAULT '',
    "workDateText" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL,
    "quantityX1000" INTEGER NOT NULL DEFAULT 1000,
    "unit" TEXT NOT NULL DEFAULT '式',
    "unitPrice" INTEGER NOT NULL DEFAULT 0,
    "taxCategory" TEXT NOT NULL DEFAULT 'T10',
    "amount" INTEGER NOT NULL DEFAULT 0,
    "isDiscount" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "InvoiceItem_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InvoiceWorkLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "invoiceId" INTEGER NOT NULL,
    "workLogId" INTEGER NOT NULL,
    "billedWorkLogId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvoiceWorkLog_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "InvoiceWorkLog_workLogId_fkey" FOREIGN KEY ("workLogId") REFERENCES "WorkLog" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InvoiceVersion" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "invoiceId" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "pdfFileId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvoiceVersion_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InvoiceNumberSequence" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "scopeKey" TEXT NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "customerId" INTEGER,
    "paymentDate" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'RECEIPT',
    "method" TEXT NOT NULL DEFAULT 'BANK',
    "notes" TEXT NOT NULL DEFAULT '',
    "bankTransactionId" INTEGER,
    "refundOfId" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "cancelledAt" DATETIME,
    "cancelReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Payment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Payment_bankTransactionId_fkey" FOREIGN KEY ("bankTransactionId") REFERENCES "BankTransaction" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "paymentId" INTEGER NOT NULL,
    "invoiceId" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "cancelledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PaymentAllocation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PaymentAdjustment" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "invoiceId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "notes" TEXT NOT NULL DEFAULT '',
    "decidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentAdjustment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BankCsvTemplate" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "mappingJson" TEXT NOT NULL,
    "hasHeader" BOOLEAN NOT NULL DEFAULT true,
    "encoding" TEXT NOT NULL DEFAULT 'AUTO',
    "accountKey" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "BankImportBatch" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "fileName" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "encoding" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL DEFAULT '',
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "importedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "originalFileId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "BankTransaction" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "batchId" INTEGER NOT NULL,
    "accountKey" TEXT NOT NULL DEFAULT '',
    "txDate" TEXT NOT NULL,
    "valueDate" TEXT,
    "payerName" TEXT NOT NULL DEFAULT '',
    "payerNormalized" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "deposit" INTEGER NOT NULL DEFAULT 0,
    "withdrawal" INTEGER NOT NULL DEFAULT 0,
    "balance" INTEGER,
    "bankTxId" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UNMATCHED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BankTransaction_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "BankImportBatch" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BankReconciliation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "bankTransactionId" INTEGER NOT NULL,
    "paymentId" INTEGER,
    "action" TEXT NOT NULL,
    "detailJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BankReconciliation_bankTransactionId_fkey" FOREIGN KEY ("bankTransactionId") REFERENCES "BankTransaction" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DeliveryLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "invoiceId" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "sentDate" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "recipient" TEXT NOT NULL DEFAULT '',
    "sender" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "cancelledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeliveryLog_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "key" TEXT NOT NULL,
    "dismissedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SalesTarget" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL
);

-- CreateTable
CREATE TABLE "FileRecord" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kind" TEXT NOT NULL,
    "absPath" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "mime" TEXT NOT NULL,
    "invoiceId" INTEGER,
    "version" INTEGER,
    "customerId" INTEGER,
    "docDate" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FileRecord_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL DEFAULT '',
    "before" TEXT,
    "after" TEXT,
    "reason" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL DEFAULT 'local',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "BackupLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kind" TEXT NOT NULL,
    "path" TEXT NOT NULL DEFAULT '',
    "size" INTEGER NOT NULL DEFAULT 0,
    "sha256" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'OK',
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "TextTemplate" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "PlannedWorkDay" (
    "date" TEXT NOT NULL PRIMARY KEY,
    "note" TEXT NOT NULL DEFAULT ''
);

-- CreateIndex
CREATE UNIQUE INDEX "Customer_code_key" ON "Customer"("code");

-- CreateIndex
CREATE INDEX "Customer_status_idx" ON "Customer"("status");

-- CreateIndex
CREATE INDEX "CustomerPayerAlias_normalized_idx" ON "CustomerPayerAlias"("normalized");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerPayerAlias_customerId_normalized_key" ON "CustomerPayerAlias"("customerId", "normalized");

-- CreateIndex
CREATE UNIQUE INDEX "Site_code_key" ON "Site"("code");

-- CreateIndex
CREATE INDEX "Site_customerId_idx" ON "Site"("customerId");

-- CreateIndex
CREATE INDEX "WorkLog_workDate_idx" ON "WorkLog"("workDate");

-- CreateIndex
CREATE INDEX "WorkLog_customerId_billingStatus_idx" ON "WorkLog"("customerId", "billingStatus");

-- CreateIndex
CREATE INDEX "WorkLog_siteId_idx" ON "WorkLog"("siteId");

-- CreateIndex
CREATE INDEX "WorkLogExpense_workLogId_idx" ON "WorkLogExpense"("workLogId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_invoiceNumber_key" ON "Invoice"("invoiceNumber");

-- CreateIndex
CREATE INDEX "Invoice_status_issueDate_idx" ON "Invoice"("status", "issueDate");

-- CreateIndex
CREATE INDEX "Invoice_customerId_idx" ON "Invoice"("customerId");

-- CreateIndex
CREATE INDEX "Invoice_dueDate_idx" ON "Invoice"("dueDate");

-- CreateIndex
CREATE INDEX "InvoiceItem_invoiceId_idx" ON "InvoiceItem"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceWorkLog_billedWorkLogId_key" ON "InvoiceWorkLog"("billedWorkLogId");

-- CreateIndex
CREATE INDEX "InvoiceWorkLog_workLogId_idx" ON "InvoiceWorkLog"("workLogId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceWorkLog_invoiceId_workLogId_key" ON "InvoiceWorkLog"("invoiceId", "workLogId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceVersion_invoiceId_version_key" ON "InvoiceVersion"("invoiceId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceNumberSequence_scopeKey_key" ON "InvoiceNumberSequence"("scopeKey");

-- CreateIndex
CREATE INDEX "Payment_paymentDate_idx" ON "Payment"("paymentDate");

-- CreateIndex
CREATE INDEX "Payment_customerId_idx" ON "Payment"("customerId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_invoiceId_status_idx" ON "PaymentAllocation"("invoiceId", "status");

-- CreateIndex
CREATE INDEX "PaymentAllocation_paymentId_idx" ON "PaymentAllocation"("paymentId");

-- CreateIndex
CREATE INDEX "PaymentAdjustment_invoiceId_status_idx" ON "PaymentAdjustment"("invoiceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BankCsvTemplate_name_key" ON "BankCsvTemplate"("name");

-- CreateIndex
CREATE INDEX "BankImportBatch_fileHash_idx" ON "BankImportBatch"("fileHash");

-- CreateIndex
CREATE INDEX "BankTransaction_dedupeKey_idx" ON "BankTransaction"("dedupeKey");

-- CreateIndex
CREATE INDEX "BankTransaction_txDate_idx" ON "BankTransaction"("txDate");

-- CreateIndex
CREATE INDEX "BankTransaction_status_idx" ON "BankTransaction"("status");

-- CreateIndex
CREATE INDEX "DeliveryLog_invoiceId_idx" ON "DeliveryLog"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_key_key" ON "Notification"("key");

-- CreateIndex
CREATE UNIQUE INDEX "SalesTarget_year_month_key" ON "SalesTarget"("year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "FileRecord_absPath_key" ON "FileRecord"("absPath");

-- CreateIndex
CREATE INDEX "FileRecord_kind_docDate_idx" ON "FileRecord"("kind", "docDate");

-- CreateIndex
CREATE INDEX "FileRecord_invoiceId_idx" ON "FileRecord"("invoiceId");

-- CreateIndex
CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
