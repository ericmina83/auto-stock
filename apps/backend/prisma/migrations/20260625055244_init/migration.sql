-- CreateEnum
CREATE TYPE "Market" AS ENUM ('TWSE', 'TPEX');

-- CreateTable
CREATE TABLE "StockDailyMetric" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "market" "Market" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "closePrice" DECIMAL(12,4),
    "dividendYield" DECIMAL(8,4),
    "peRatio" DECIMAL(8,4),
    "pbRatio" DECIMAL(8,4),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockDailyMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScreenHit" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "screenKey" TEXT NOT NULL,
    "market" "Market" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "metricValue" DECIMAL(8,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScreenHit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockDailyMetric_date_idx" ON "StockDailyMetric"("date");

-- CreateIndex
CREATE UNIQUE INDEX "StockDailyMetric_date_market_code_key" ON "StockDailyMetric"("date", "market", "code");

-- CreateIndex
CREATE INDEX "ScreenHit_date_screenKey_idx" ON "ScreenHit"("date", "screenKey");

-- CreateIndex
CREATE UNIQUE INDEX "ScreenHit_date_screenKey_market_code_key" ON "ScreenHit"("date", "screenKey", "market", "code");
