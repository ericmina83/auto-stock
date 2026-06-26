function MarketBadge({ market }: { market: string }) {
  const className = market === 'TWSE' ? 'badge badge-twse' : 'badge badge-tpex';
  return <span className={className}>{market}</span>;
}

export default MarketBadge;
