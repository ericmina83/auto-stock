-- CreateTable
CREATE TABLE "StockDailyBar" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "market" "Market" NOT NULL,
    "code" TEXT NOT NULL,
    "open" DECIMAL(12,4) NOT NULL,
    "high" DECIMAL(12,4) NOT NULL,
    "low" DECIMAL(12,4) NOT NULL,
    "close" DECIMAL(12,4) NOT NULL,
    "volume" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockDailyBar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportHit" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "market" "Market" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "currentPrice" DECIMAL(12,4) NOT NULL,
    "supportPrice" DECIMAL(12,4) NOT NULL,
    "strength" INTEGER NOT NULL,
    "distancePct" DECIMAL(8,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportHit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockDailyBar_market_code_date_idx" ON "StockDailyBar"("market", "code", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StockDailyBar_date_market_code_key" ON "StockDailyBar"("date", "market", "code");

-- CreateIndex
CREATE INDEX "SupportHit_date_idx" ON "SupportHit"("date");

-- CreateIndex
CREATE UNIQUE INDEX "SupportHit_date_market_code_key" ON "SupportHit"("date", "market", "code");
