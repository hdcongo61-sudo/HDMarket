const completed = new Set(['delivered', 'completed', 'confirmed_by_client', 'picked_up_confirmed']);
const shipping = new Set(['delivering', 'out_for_delivery', 'delivery_proof_submitted', 'ready_for_delivery', 'ready_for_pickup']);

export function summarizeCommerce({ rows, generatedAt }, currency, period) {
  const end = Date.parse(generatedAt.slice(0, 10));
  const days = Array.from({ length: period * 2 }, (_, index) => ({
    day: new Date(end - (period * 2 - 1 - index) * 86400000).toISOString().slice(0, 10),
    orders: 0, value: 0, paid: 0
  }));
  const lookup = new Map(days.map(day => [day.day, day]));
  const stages = { open: 0, shipping: 0, completed: 0, issue: 0, cancelled: 0 };
  for (const row of rows) {
    const day = lookup.get(row.day);
    if (!day || row.currency !== currency) continue;
    const status = row.status;
    const stage = status === 'cancelled' ? 'cancelled' : completed.has(status) ? 'completed'
      : shipping.has(status) ? 'shipping' : ['overdue_installment', 'dispute_opened'].includes(status) ? 'issue' : 'open';
    if (row.day >= days[period].day) stages[stage] += row.count;
    if (stage === 'cancelled') continue;
    day.orders += row.count;
    day.value += row.value;
    day.paid += row.paid;
  }
  const totals = series => series.reduce((sum, day) => ({
    orders: sum.orders + day.orders, value: sum.value + day.value, paid: sum.paid + day.paid
  }), { orders: 0, value: 0, paid: 0 });
  const series = days.slice(period);
  return { series, stages, current: totals(series), previous: totals(days.slice(0, period)) };
}
