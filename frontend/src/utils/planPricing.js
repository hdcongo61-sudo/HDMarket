const numberOrNull = value => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
};

export const parsePlanPricing = payload => {
  const commissionRate = numberOrNull(payload?.fees?.commissionRate);
  const shopConversionAmount = numberOrNull(payload?.fees?.shopConversionAmount);
  if (commissionRate === null || commissionRate > 100 || shopConversionAmount === null || !payload?.currency?.code) {
    throw new Error('Tarifs non confirmés');
  }
  return { ...payload, fees: { commissionRate, shopConversionAmount } };
};

// Never compare a day, a week and a flat fee as if they were the same unit.
// Input prices are the effective amounts calculated by the backend.
export const getBoostPriceGroups = rows => {
  const periods = ['per_day', 'per_week', 'fixed'];
  const seen = new Set();
  return periods.map(period => {
    const validRows = [];
    for (const row of rows) {
      const amount = numberOrNull(row?.effectiveUnitPrice);
      if (row?.priceType !== period || amount === null) continue;
      const city = row.city || null;
      const key = `${period}:${city || 'general'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      validRows.push({ city, amount, campaign: row.campaign || null });
    }
    return { period, rows: validRows.sort((a, b) => a.amount - b.amount) };
  }).filter(group => group.rows.length);
};
