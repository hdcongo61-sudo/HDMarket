import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  root: {_id:'root',slug:'home',path:'home',level:0,country:'',isActive:true,isDeleted:false},
  rows: [],
  create: vi.fn(),
  audit: vi.fn(),
  invalidCategories: vi.fn(), invalidProducts: vi.fn()
}));
const chain = data => { const q={select:()=>q,lean:async()=>data};return q; };
vi.mock('../models/categoryModel.js',()=>({default:{
  findOne:vi.fn(()=>chain(fixture.root)),
  find:vi.fn(()=>chain(fixture.rows)),
  create:fixture.create
}}));
vi.mock('../models/categoryAuditLogModel.js',()=>({default:{create:fixture.audit}}));
vi.mock('../utils/cache.js',()=>({invalidateCategoryCache:fixture.invalidCategories,invalidateProductCache:fixture.invalidProducts}));

import { applyHomeCategoryPresetAdmin } from './categoryController.js';
import { HOME_BROWSE_COLLECTIONS } from '../data/homeBrowseCollections.js';

async function run(apply) {
  const req={body:{apply},user:{id:'admin'},get:()=>'',ip:'127.0.0.1'};
  const res={json:vi.fn(),status:vi.fn().mockReturnThis()},next=vi.fn();
  await applyHomeCategoryPresetAdmin(req,res,next);
  expect(next).not.toHaveBeenCalled();
  return res.json.mock.calls[0]?.[0];
}

describe('Maison category preset',()=>{
  beforeEach(()=>{
    fixture.rows=[
      {_id:'old',name:'Meubles',slug:'meubles',parentId:'root',order:4,isActive:true,isDeleted:false},
      {_id:'conflict',name:'Ancienne collection',slug:'maison-meubles-tv',parentId:'other',isActive:false,isDeleted:true}
    ];
    fixture.create.mockReset().mockImplementation(async data=>{
      fixture.rows.push({...data,_id:'new-'+data.slug}); return data;
    });
    fixture.audit.mockReset();
    fixture.invalidCategories.mockReset();
    fixture.invalidProducts.mockReset();
  });
  it('previews additions without editing, creating or reactivating categories',async()=>{
    const preview=await run(false);
    expect(preview.additions).toHaveLength(HOME_BROWSE_COLLECTIONS.length-1);
    expect(preview.conflicts).toEqual(['Meubles TV & living']);
    expect(preview.reassignments).toBe(0);
    expect(fixture.create).not.toHaveBeenCalled();
    expect(fixture.audit).not.toHaveBeenCalled();
  });
  it('applies only additions, skips a conflict, audits once, and is idempotent',async()=>{
    const old=structuredClone(fixture.rows[0]);
    const applied=await run(true);
    expect(applied.additions).toHaveLength(HOME_BROWSE_COLLECTIONS.length-1);
    expect(fixture.rows[0]).toEqual(old);
    expect(fixture.rows[1].isDeleted).toBe(true);
    expect(fixture.create.mock.calls.every(([data])=>data.level===1&&data.parentId==='root'&&data.order>4)).toBe(true);
    expect(fixture.audit).toHaveBeenCalledTimes(1);
    expect(fixture.invalidCategories).toHaveBeenCalledTimes(1);
    const again=await run(true);
    expect(again.additions).toEqual([]);
    expect(fixture.create).toHaveBeenCalledTimes(HOME_BROWSE_COLLECTIONS.length-1);
    expect(fixture.audit).toHaveBeenCalledTimes(1);
  });
});
