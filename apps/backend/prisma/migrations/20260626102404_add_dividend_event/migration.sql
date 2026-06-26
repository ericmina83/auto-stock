-- CreateTable
CREATE TABLE "DividendEvent" (
    "id" SERIAL NOT NULL,
    "market" "Market" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "periodLabel" TEXT NOT NULL,
    "cashDividend" DECIMAL(12,4),
    "eventDate" DATE,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DividendEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DividendEvent_market_code_fiscalYear_idx" ON "DividendEvent"("market", "code", "fiscalYear");

-- CreateIndex
CREATE UNIQUE INDEX "DividendEvent_market_code_fiscalYear_periodLabel_key" ON "DividendEvent"("market", "code", "fiscalYear", "periodLabel");
