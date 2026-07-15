-- CreateTable
CREATE TABLE "RevenueHistory" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "market" "Market" NOT NULL,
    "code" TEXT NOT NULL,
    "monthlyRevenue" DECIMAL(18,0) NOT NULL,
    "yoyGrowthPct" DECIMAL(10,2),
    "cumulativeYoyGrowthPct" DECIMAL(10,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevenueHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfitabilityHistory" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "market" "Market" NOT NULL,
    "code" TEXT NOT NULL,
    "operatingMarginPct" DECIMAL(10,2),
    "netMarginPct" DECIMAL(10,2),
    "nonOperatingSharePct" DECIMAL(10,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfitabilityHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RevenueHistory_market_code_date_idx" ON "RevenueHistory"("market", "code", "date");

-- CreateIndex
CREATE UNIQUE INDEX "RevenueHistory_date_market_code_key" ON "RevenueHistory"("date", "market", "code");

-- CreateIndex
CREATE INDEX "ProfitabilityHistory_market_code_date_idx" ON "ProfitabilityHistory"("market", "code", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ProfitabilityHistory_date_market_code_key" ON "ProfitabilityHistory"("date", "market", "code");
