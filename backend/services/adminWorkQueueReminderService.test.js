import { describe,it,expect,vi,beforeEach } from 'vitest';
const { find, notify, getContext, summary }=vi.hoisted(()=>({find:vi.fn(),notify:vi.fn(),getContext:vi.fn(),summary:vi.fn()}));
vi.mock('../models/userModel.js',()=>({default:{find}}));
vi.mock('../utils/notificationService.js',()=>({createNotification:notify}));
vi.mock('./adminWorkQueueService.js',()=>({getWorkQueueContext:getContext,summarizeWorkQueues:summary}));
import {workQueueReminderDay,staffReminderCountry,runAdminWorkQueueReminderSweep} from './adminWorkQueueReminderService.js';
const now=new Date('2027-01-01T08:15:00Z');
const user={_id:'123456789123456789123456',role:'admin',adminCountryIds:['CG'],selectedCountryId:'bad'};
function candidates(rows){find.mockReturnValue({select:()=>({lean:()=>({cursor:async function*(){yield* rows;}})})});}
beforeEach(()=>{vi.clearAllMocks();getContext.mockResolvedValue({sources:[],scope:{}});notify.mockResolvedValue({_id:'n'});});
describe('one daily overdue admin digest',()=>{
  it('does not run outside morning slot, respects assigned market',async()=>{
    expect(workQueueReminderDay(now)).toBe('2027-01-01');
    expect(staffReminderCountry(user)).toBe('CG');
    expect(await runAdminWorkQueueReminderSweep({now:new Date('2027-01-01T12:00:00Z')})).toEqual({skipped:true,sent:0,failed:0});
    expect(find).not.toHaveBeenCalled();
  });
  it('does not create a task when count is zero or only new activity',async()=>{
    candidates([user]);summary.mockResolvedValue({pendingTotal:5,overdueCount:0});
    expect(await runAdminWorkQueueReminderSweep({now})).toMatchObject({sent:0});
    expect(notify).not.toHaveBeenCalled();
  });
  it('sends a generic reminder with a durable daily dedupe key, not a validation',async()=>{
    candidates([user]);summary.mockResolvedValue({pendingTotal:3,overdueCount:2});
    await runAdminWorkQueueReminderSweep({now});
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({userId:user._id,countryId:'CG',actionRequired:false,dedupeOnce:true,dedupeKey:'admin-work-queue-reminder-'+user._id+'-2027-01-01',deepLink:'/admin/task-center'}));
    expect(notify.mock.calls[0][0].message).toContain('2 dossiers');
  });
});
