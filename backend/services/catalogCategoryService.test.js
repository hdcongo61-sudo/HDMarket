import { describe, expect, it } from 'vitest';
import { countAssignedCatalogProducts, matchHomeCollectionTitle, resolveCatalogCategoryFilter } from './catalogCategoryService.js';

const nodes = [
  { _id:'home', slug:'home', name:'Maison & Jardin', level:0 },
  { _id:'furniture', slug:'meubles', name:'Meubles', level:1, parentId:'home' },
  { _id:'decor', slug:'decoration', name:'Décoration', level:1, parentId:'home' },
  { _id:'detail', slug:'maison-meubles-tv', name:'Meubles TV & living', level:1, parentId:'home' },
  { _id:'fashion', slug:'fashion', name:'Mode & Accessoires', level:0 },
  { _id:'clothes', slug:'vetements-femme', name:'Vêtements Femme', level:1, parentId:'fashion' }
];
const products = [
  { id:1, category:'meubles', categoryId:'home', subcategoryId:'furniture', title:'Meuble TV Noir Prestige' },
  { id:2, category:'meubles', categoryId:'home', subcategoryId:'furniture', title:'Étagère de rangement' },
  { id:3, category:'decoration', categoryId:'home', subcategoryId:'decor', title:'Miroir mural LED' },
  { id:4, category:'maison-meubles-tv', categoryId:'home', subcategoryId:'detail', title:'Collection Royal' },
  { id:5, category:'vetements-femme', categoryId:'fashion', subcategoryId:'clothes', title:'Abaya' },
  { id:6, category:'Meubles', title:'Table basse ancienne' }
];
function matches(product, filter) {
  return Object.entries(filter).every(([field, val])=>{
    if (field==='$and') return val.every(clause=>matches(product,clause));
    if (field==='$or') return val.some(clause=>matches(product,clause));
    if (val?.$in) return val.$in.some(test=>test instanceof RegExp ? test.test(String(product[field]||'')) : test===product[field]);
    return val instanceof RegExp ? val.test(String(product[field]||'')) : product[field]===val;
  });
}
const ids = slug=>products.filter(product=>matches(product,resolveCatalogCategoryFilter(nodes,slug))).map(product=>product.id);

describe('catalog category navigation',()=>{
  it('returns an entire family rather than the first subcategory',()=>{
    expect(ids('home')).toEqual([1,2,3,4,6]);
    expect(ids('fashion')).toEqual([5]);
    expect(ids('pret-porter')).toEqual([5]);
  });
  it('retains old umbrella and individual category URLs when a precise leaf is created',()=>{
    expect(ids('meubles')).toEqual([1,2,4,6]);
    expect(ids('décoration')).toEqual([3]);
    expect(ids('maison-meubles-tv')).toEqual([1,4]);
    expect(ids('maison-miroirs')).toEqual([3]);
  });
  it('classifies accents, matches product type words and avoids unrelated titles',()=>{
    expect(matchHomeCollectionTitle('maison-rangements','ETAGERE de rangement')).toBe(true);
    expect(matchHomeCollectionTitle('maison-tables-basses','Tableau mural LED')).toBe(false);
    expect(matchHomeCollectionTitle('maison-tables-basses','Table basse scandinave')).toBe(true);
    expect(matchHomeCollectionTitle('maison-miroirs','Miroir mural LED')).toBe(true);
    expect(matchHomeCollectionTitle('maison-luminaires','Meuble TV avec éclairage LED')).toBe(false);
  });
  it('counts each assigned product once in a root and keeps broad collection totals',()=>{
    const rows=products.map(p=>({_id:{category:p.category,categoryId:p.categoryId,subcategoryId:p.subcategoryId},count:1}));
    expect(countAssignedCatalogProducts(nodes,rows)).toEqual({home:5,furniture:4,decor:1,detail:1,fashion:1,clothes:1});
  });
  it('does not hijack an active category with the same slug in a different family',()=>{
    const custom=[...nodes.filter(n=>n.slug!=='maison-meubles-tv'),{_id:'custom',slug:'maison-meubles-tv',name:'Autre',level:1,parentId:'fashion'}];
    expect(matches(products[0],resolveCatalogCategoryFilter(custom,'maison-meubles-tv'))).toBe(false);
  });
});
