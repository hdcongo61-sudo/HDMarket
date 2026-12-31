import {describe,expect,it} from 'vitest';
import {normalizeAdminWorkQueue,normalizeAdminQueueItems,queueBadge,safeAdminQueueLink} from './adminWorkQueue';
describe('admin business queue',()=>{
  it('retains the server total, does not add overlapping queue counts or notification unread totals',()=>{
    const data=normalizeAdminWorkQueue({counts:{products:2,payments:4,orders:null,invalidQueue:10},pendingTotal:5,urgentCount:1,overdueCount:0});
    expect(data.pendingTasks).toBe(5);
    expect(data.queueCounts).toEqual({products:2,payments:4,orders:null});
    expect(queueBadge(data.queueCounts,'orders','refunds')).toBeNull();
    expect(queueBadge(data.queueCounts,'refunds')).toBeUndefined();
  });
  it('allows only exact internal admin routes, dropping malformed links and unknown queues',()=>{
    const route='/admin/products?productId=abc';
    expect(safeAdminQueueLink(route)).toBe(route);
    for(const bad of ['//evil.test/admin','https://evil.test/admin','/admin/../profile','/admin/%2e%2e/profile','/admin\\evil','/administrator'])expect(safeAdminQueueLink(bad)).toBeNull();
    const result=normalizeAdminQueueItems({items:[{id:'product:1',queue:'products',deepLink:route},{id:'order:2',queue:'orders',deepLink:'https://evil.test'},{id:'x',queue:'invalid'}],pagination:{page:1,limit:20,total:2,pages:1}});
    expect(result.items.map(item=>item.deepLink)).toEqual([route,null]);
  });
});
