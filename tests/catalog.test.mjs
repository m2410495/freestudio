import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {normalizeCatalogObject,catalogObjectId,compatibleObjectTypes,resourceObjectTypes,validateCatalogLinks,hydrateDiagram,catalogIdentity,usesOfObject,catalogUsages,catalogSearch} from '../catalog.mjs';
import {createCatalogStore} from '../catalog-store.mjs';

const obj=(id,type,name,extra={})=>normalizeCatalogObject({id,type,name,...extra});
const role=obj('r1','position','Менеджер',{code:'R-1'});
const material=obj('m1','material','Бумага',{properties:{unit:'кг'}});
const process=obj('p1','process','Закупка',{code:'A1'});
const nodes=[{id:'a',type:'task',label:'Локальный процесс',objectId:'p1'},{id:'r',type:'lane',label:'Локальная роль',objectId:'r1'},{id:'r2',type:'lane',label:'Локальная роль'}];
const example={id:'d1',notation:'bpmn',title:'Закупка локально',objectId:'p1',nodes,simulation:{resources:[{id:'mat',type:'material',objectId:'m1',name:'Бумага локально',unit:'шт',capacity:8,rate:12}]}};
const objects=[role,material,process];

test('catalog accepts stable IDs and safe bounded scalar properties',()=>{
 assert.equal(catalogObjectId(undefined),undefined);
 assert.throws(()=>catalogObjectId('../bad'),{status:400});
 assert.deepEqual(obj('x','other','  Объект  ',{properties:{foo:3,bar:false,baz:null}}),{id:'x',type:'other',name:'Объект',code:'',properties:{foo:3,bar:false,baz:null},archived:false});
 assert.throws(()=>obj('x','unknown','Obj'),{status:400});
 assert.throws(()=>obj('x','other',''),{status:400});
 assert.throws(()=>obj('x','other','Obj',{properties:{nested:{}}}),{status:400});
 assert.throws(()=>obj('x','other','Obj',{properties:JSON.parse('{"__proto__":1}')}),{status:400});
});
test('explicit linking, no name-based merging, compatible roots and shapes',()=>{
 assert.equal(validateCatalogLinks(example,objects),example);
 assert.ok(compatibleObjectTypes('bpmn',{type:'lane'}).includes('position'));
 assert.ok(!compatibleObjectTypes('bpmn',{type:'task'}).includes('position'));
 assert.ok(resourceObjectTypes({type:'material'}).includes('material'));
 assert.throws(()=>validateCatalogLinks({...example,nodes:[{type:'task',objectId:'r1'}]},objects),{status:400});
 assert.equal(validateCatalogLinks(example,[]),example);
 assert.throws(()=>validateCatalogLinks(example,[],{allowMissing:false}),{status:400});
 assert.notEqual(catalogIdentity(example,nodes[1]),catalogIdentity(example,nodes[2]));
 assert.equal(catalogIdentity(example,nodes[1]),catalogIdentity({...example,id:'otherDiagram'},{id:'anotherLane',objectId:'r1'}));
});
test('hydration uses current names without changing stored occurrences and simulation assumptions',()=>{
 const original=structuredClone(example);
 const hydrated=hydrateDiagram(example,objects);
 assert.equal(hydrated.title,'Закупка');
 assert.equal(hydrated.nodes[0].label,'Закупка');
 assert.equal(hydrated.nodes[1].label,'Менеджер');
 assert.equal(hydrated.nodes[2].label,nodes[2].label);
 assert.equal(hydrated.nodes[0].id,'a');
 assert.deepEqual(hydrated.simulation.resources[0],{...example.simulation.resources[0],name:'Бумага',unit:'кг'});
 assert.deepEqual(example,original);
 assert.equal(hydrateDiagram(example,[{...role,archived:true}]).nodes[1].label,'Менеджер');
 assert.equal(hydrateDiagram(example,[]).nodes[1].label,nodes[1].label);
 const idef={...example,notation:'idef0',code:'A-0',nodes:[{...nodes[0],type:'function',code:'A12'}]};
 const ih=hydrateDiagram(idef,objects);
 assert.equal(ih.code,'A-0');assert.equal(ih.nodes[0].code,'A12');
});
test('usage and search use IDs, preserve independent same-name objects',()=>{
 const role2=obj('r2','position','Менеджер',{archived:true});
 assert.equal(usesOfObject('p1',[example]).length,2);
 assert.equal(usesOfObject('m1',[example])[0].kind,'resource');
 assert.equal(catalogUsages(objects,[example]).r1[0].nodeId,'r');
 assert.deepEqual(catalogSearch([...objects,role2],'менеджер').map(o=>o.id),['r1']);
 assert.deepEqual(catalogSearch([...objects,role2],'менеджер',{archived:true}).map(o=>o.id),['r1','r2']);
 assert.deepEqual(catalogSearch(objects,'',{compatible:['material']}).map(o=>o.id),['m1']);
});
test('durable store creates independent IDs, revisions, checked concurrent writes and archival',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'freestudio-catalog-'));
 try{
   const file=join(folder,'catalog.json');
   let next=1;
   let store=await createCatalogStore({file,idFactory:()=>String(next++),clock:()=>new Date(0).toISOString()});
   assert.deepEqual(store.list(),[]);
   const [a,b]=await Promise.all([store.create({name:'Договор',type:'document'}),store.create({name:'Договор',type:'document'})]);
   assert.notEqual(a.id,b.id);assert.equal(a.revision,1);
   const attempts=await Promise.allSettled([store.update(a.id,{name:'Договор 1'},1),store.update(a.id,{name:'Договор 2'},1)]);
   assert.equal(attempts[0].status,'fulfilled');assert.equal(attempts[1].reason.status,409);
   await assert.rejects(store.update(a.id,{type:'role'},2),{status:400});
   assert.equal(store.get(a.id).revision,2);
   const archived=await store.archive(a.id,true,2);assert.equal(archived.archived,true);
   const snapshot=store.list();snapshot[0].name='Mutated';assert.notEqual(store.get(a.id).name,'Mutated');
   store=await createCatalogStore({file});
   assert.equal(store.get(a.id).name,'Договор 1');
   assert.equal(store.get(a.id).archived,true);
   assert.equal(store.get(b.id).archived,false);
   assert.equal((await store.archive(a.id,false,3)).archived,false);
 }finally{await rm(folder,{recursive:true,force:true});}
});