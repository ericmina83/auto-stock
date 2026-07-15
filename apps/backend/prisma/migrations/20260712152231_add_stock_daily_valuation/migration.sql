-- CreateTable
CREATE TABLE "StockDailyValuation" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "market" "Market" NOT NULL,
    "code" TEXT NOT NULL,
    "peRatio" DECIMAL(12,4),
    "pbRatio" DECIMAL(12,4),
    "dividendYield" DECIMAL(12,4),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockDailyValuation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockDailyValuation_market_code_date_idx" ON "StockDailyValuation"("market", "code", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StockDailyValuation_date_market_code_key" ON "StockDailyValuation"("date", "market", "code");
