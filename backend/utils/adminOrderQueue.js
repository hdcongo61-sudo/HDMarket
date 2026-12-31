// Administrative queues, not new lifecycle statuses. Incidents take precedence.
const RAW_INCIDENTS = ['overdue_installment', 'dispute_opened'];
const TERMINAL = ['delivered', 'confirmed_by_client', 'picked_up_confirmed', 'completed', 'cancelled'];
const NEW = ['pending_payment', 'pending', 'paid', 'pending_installment'];
const PREPARE = ['confirmed', 'ready_for_delivery', 'ready_for_pickup'];
const DELIVERY = ['out_for_delivery', 'delivering'];
const INSTALLMENT_SETTLED = ['installment_paid', 'completed'];
const SALE_PREPARE = ['confirmed', 'ready_for_pickup'];
const SALE_PENDING_PROOF = ['delivery_proof_submitted'];
const SALE_FINAL = ['delivered', 'picked_up_confirmed', 'cancelled'];
const and = (...conditions) => ({ $and: conditions });
const or = (...conditions) => ({ $or: conditions });
const not = (condition) => ({ $nor: [condition] });
const statuses = (values) => ({ status: { $in: values } });
const saleStatus = (values, paymentStatuses = INSTALLMENT_SETTLED) =>
  and({ paymentType: 'installment' }, statuses(paymentStatuses), { installmentSaleStatus: { $in: values } });

export const adminOrderQueueFilters = () => {
  const newOrders = statuses(NEW);
  const prepare = or(statuses(PREPARE), saleStatus(SALE_PREPARE));
  const delivery = or(statuses(DELIVERY), saleStatus(['delivering'], [...INSTALLMENT_SETTLED, 'installment_active']));
  const settledInProgress = saleStatus(SALE_PENDING_PROOF);
  const finished = or(
    and(statuses(TERMINAL), not(saleStatus([...SALE_PREPARE, 'delivering', ...SALE_PENDING_PROOF]))),
    saleStatus(SALE_FINAL, ['installment_paid'])
  );
  const incidents = or(statuses(RAW_INCIDENTS), and({ delayStatus: 'delayed' }, not(finished)));
  const withoutIncidents = condition => and(condition, not(incidents));
  return {
    new: withoutIncidents(newOrders),
    prepare: withoutIncidents(prepare),
    delivery: withoutIncidents(delivery),
    to_process: withoutIncidents(or(newOrders, prepare)),
    in_progress: withoutIncidents(or(delivery, settledInProgress, and(
      statuses(['installment_active', 'installment_paid', 'delivery_proof_submitted']),
      not(or(prepare, finished))
    ))),
    finished: withoutIncidents(finished),
    incidents
  };
};
export const getAdminOrderQueueFilter = (group) => {
  const filters = adminOrderQueueFilters();
  return Object.hasOwn(filters, group) ? filters[group] : null;
};
export const buildAdminOrderQueueFacets = () => Object.fromEntries(
  Object.entries(adminOrderQueueFilters()).map(([key, filter]) => [key, [{ $match: filter }, { $count: 'count' }]])
);
export const readAdminOrderQueueCounts = (facets = {}) => Object.fromEntries(
  Object.keys(adminOrderQueueFilters()).map(key => [key, Number(facets[key]?.[0]?.count || 0)])
);
