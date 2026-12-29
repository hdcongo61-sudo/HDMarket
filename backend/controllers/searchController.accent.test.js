import { describe, expect, it, vi } from 'vitest';

const fixtures = vi.hoisted(() => ({
  products:[
    {_id:'a',slug:'e-a',title:'Étagère murale',description:'bois',category:'Meubles',brand:'',status:'approved',countryId:'cg'},
    {_id:'b',slug:'e-b',title:'ETAGERE blanche',description:'moderne',category:'Meubles',brand:'',status:'approved',countryId:'cg'},
    {_id:'c',slug:'e-c',title:'Rangement',description:'Avec une étagère',category:'Meubles',brand:'',status:'approved',countryId:'cg'},
    {_id:'d',slug:'e-d',title:'Étagère cachée',description:'bois',category:'Meubles',brand:'',status:'pending',countryId:'cg'},
    {_id:'e',slug:'e-e',title:'Étagère autre pays',description:'bois',category:'Meubles',brand:'',status:'approved',countryId:'other'},
    {_id:'f',slug:'e-f',title:'Canapé',description:'salon',category:'Meubles',brand:'',status:'approved',countryId:'cg'}
  ],
  shops:[{_id:'shop-a',slug:'shop-a',shopName:'Étagère Créative',accountType:'shop',countryId:'cg'}],
  filters: []
}));

function match(doc, filter) {
  return Object.entries(filter).every(([key,value])=>{
    if(key==='$or') return value.some(condition=>match(doc,condition));
    if(key==='$and') return value.every(condition=>match(doc,condition));
    if(value instanceof RegExp) return value.test(String(doc[key]||''));
    if(value && typeof value==='object' && '$in' in value) return value.$in.some(entry => entry instanceof RegExp ? entry.test(String(doc[key] || '')) : entry === doc[key]);
    return doc[key]===value;
  });
}
function chain(rows) {
  let limit=Infinity;
  const query={select:()=>query,populate:()=>query,sort:()=>query,limit:n=>{limit=n;return query;},lean:async()=>rows.slice(0,limit)};
  return query;
}

vi.mock('../models/productModel.js', () => ({default:{
  find:vi.fn(filter=>{fixtures.filters.push(filter); return chain(fixtures.products.filter(doc=>match(doc,filter)));}),
  countDocuments:vi.fn(async filter=>fixtures.products.filter(doc=>match(doc,filter)).length),
  aggregate:vi.fn(async()=>[])
}}));
vi.mock('../models/userModel.js',()=>({default:{find:vi.fn(filter=>chain(fixtures.shops.filter(doc=>match(doc,filter))))}}));
vi.mock('../models/categoryModel.js',()=>({default:{find:vi.fn(()=>chain([{_id:'root',slug:'home',name:'Maison & Jardin',level:0},{_id:'leaf',slug:'meubles',name:'Meubles',level:1,parentId:'root'}]))}}));
vi.mock('../models/ratingModel.js',()=>({default:{aggregate:vi.fn(async()=>[])}}));
vi.mock('../models/searchAnalyticsModel.js',()=>({default:{incrementSearch:vi.fn(async()=>null)}}));
vi.mock('../models/tagModel.js',()=>({default:{find:vi.fn(()=>chain([]))}}));
vi.mock('../models/tagAssignmentModel.js',()=>({default:{}}));
vi.mock('../utils/slugUtils.js',()=>({ensureModelSlugsForItems:vi.fn(async()=>{})}));
vi.mock('../utils/publicProductVisibility.js',()=>({withVerifiedPublicProductFilter:vi.fn(async filter=>filter)}));
vi.mock('../services/countryService.js',()=>({buildCountryDataFilter:()=>({countryId:'cg'})}));

import { globalSearch } from './searchController.js';

describe('global search result equivalence',()=>{
  async function run(q, filters={}) {
    const res={json:vi.fn(),status:vi.fn().mockReturnThis()};
    const next=vi.fn();
    await globalSearch({query:{q,...filters},countryContext:{countryId:'cg'}},res,next);
    expect(next).not.toHaveBeenCalled();
    return res;
  }
  it('returns the same ordered approved products, shops and totals regardless of accents',async()=>{
    const a=(await run('étagère')).json.mock.calls[0][0];
    const b=(await run('ETAGERE')).json.mock.calls[0][0];
    const ids=data=>data.products.map(p=>p._id);
    expect(ids(a)).toEqual(['a','b','c']);
    expect(ids(b)).toEqual(ids(a));
    expect(b.shops.map(s=>s._id)).toEqual(a.shops.map(s=>s._id));
    expect(b.totals).toEqual(a.totals);
    expect(fixtures.filters.at(-1)).toEqual(fixtures.filters.at(-2));
    const filtered=(await run('etagere',{category:'MEUBLES'})).json.mock.calls[0][0];
    expect(ids(filtered)).toEqual(ids(a));
    expect(ids((await run('etagere',{category:'home'})).json.mock.calls[0][0])).toEqual(ids(a));
  });
  it('rejects invalid input without interpreting a regex',async()=>{
    const result=(await run('.*')).json.mock.calls[0][0];
    expect(result.products).toEqual([]);
    const invalid=await run('a'.repeat(201));
    expect(invalid.status).toHaveBeenCalledWith(400);
  });
});
