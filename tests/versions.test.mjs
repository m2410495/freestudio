import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createVersionStore, diffDiagrams } from '../versions.mjs';

const diagram=(label='Before',id='d-1')=>({id,title:'Process',notation:'bpmn',nodes:[{id:'a',label,type:'task',x:10,y:15,report:{notes:'a'}},{id:'b',type:'end',label:'End'}],edges:[{id:'e',from:'a',to:'b'}],simulation:{enabled:false}});
const doc=(revision,d=diagram())=>({revision,diagram:d});
async function store(t){
  const root=await mkdtemp(join(tmpdir(),'freestudio-versions-'));
  t.after(async()=>{assert.ok(resolve(root).startsWith(resolve(tmpdir())+sep+'freestudio-versions-'));await rm(root,{recursive:true,force:true});});
  return createVersionStore(root);
}
test('diff IDs, changes, deletion, addition and nested metadata',()=>{
  const before=diagram(),after=structuredClone(before);
  after.nodes[0].label='After';after.nodes[0].report.notes='b';
  after.nodes.pop();after.nodes.push({id:'c',type:'task',label:'New'});
  after.edges[0].to='c';after.simulation.enabled=true;
  const diff=diffDiagrams(before,after);
  assert.deepEqual(diff.nodes.added.map(n=>n.id),['c']);
  assert.deepEqual(diff.nodes.removed.map(n=>n.id),['b']);
  assert.deepEqual(diff.nodes.changed[0].fields.map(f=>f.path),[['label'],['report','notes']]);
  assert.deepEqual(diff.edges.changed[0].fields[0].path,['to']);
  assert.deepEqual(diff.metadata[0].path,['simulation','enabled']);
  assert.equal(diff.metadata[0].after,true);
});
test('order changes recorded but object property order ignored',()=>{
  const before=diagram(),after=structuredClone(before);
  after.nodes[0]={type:'task',...after.nodes[0]};
  assert.deepEqual(diffDiagrams(before,after),{nodes:{added:[],removed:[],changed:[]},edges:{added:[],removed:[],changed:[]},metadata:[]});
  after.nodes.reverse();
  assert.deepEqual(diffDiagrams(before,after).metadata[0].path,['nodeOrder']);
  delete after.simulation;
  assert.equal(diffDiagrams(before,after).metadata.find(f=>f.path[0]==='simulation').afterExists,false);
});
test('archives revisions, paginates, compares and restores as new revision',async t=>{
  const v=await store(t),one=doc(1),two=doc(2,diagram('Edit')),three=doc(3,diagram('Edit again'));
  await v.archiveChanged([], [one]);
  assert.equal((await v.list('d-1',one)).total,1);
  await v.archiveChanged([one],[two]);await v.archiveChanged([two],[three]);
  assert.deepEqual((await v.list('d-1',three,{limit:2})).rows.map(x=>x.revision),[3,2]);
  assert.equal((await v.list('d-1',three,{limit:2})).nextOffset,2);
  assert.equal((await v.list('d-1',three,{offset:2})).rows[0].revision,1);
  const c=await v.compare('d-1',1,3,three);
  assert.equal(c.before.diagram.nodes[0].label,'Before');assert.equal(c.before.current,false);
  assert.equal(c.after.current,true);assert.equal(c.diff.nodes.changed.length,1);
  c.before.diagram.nodes[0].label='Mutated';assert.equal((await v.get('d-1',1)).diagram.nodes[0].label,'Before');
  const four=doc(4,(await v.get('d-1',1)).diagram);
  await v.archiveChanged([three],[four]);assert.equal((await v.get('d-1',3)).diagram.nodes[0].label,'Edit again');
  assert.equal((await v.get('d-1',4,four)).diagram.nodes[0].label,'Before');
  await v.archiveChanged([four],[]);assert.equal((await v.list('d-1')).total,4);
});
test('reject invalid ids, indexes, changed diagram without new revision',async t=>{
  const v=await store(t),one=doc(1);
  await assert.rejects(v.get('../other',1));await assert.rejects(v.get('d-1',-1));
  await assert.rejects(v.list('d-1',one,{limit:101}));
  await assert.rejects(v.archiveChanged([one],[doc(1,diagram('Conflict'))]));
  assert.equal(await v.get('d-1',7,one),null);
  const two=doc(2,diagram('new'));
  await v.archiveChanged([one],[two]);
  await v.archiveChanged([one],[two]);
  assert.equal((await v.list('d-1',one)).total,1);
  assert.equal((await v.get('d-1',1,one)).current,true);
});
test('GET routes use live/archived records and return errors',async t=>{
  const v=await store(t),one=doc(1),two=doc(2,diagram('new'));
  await v.archiveChanged([one],[two]);
  const send=async(url,method='GET')=>{
    let response;
    const matched=await v.handleGET({url,method},{},new URL(url,'http://localhost').pathname,[two],(_,status,payload)=>{response={status,payload};});
    return {matched,...response};
  };
  const path='/api/diagrams/d-1/versions';
  assert.equal((await send(path)).payload.total,2);
  assert.equal((await send(path+'/1')).payload.current,false);
  assert.equal((await send(path+'/compare?from=1&to=2')).payload.diff.nodes.changed.length,1);
  assert.equal((await send(path+'/compare?from=1')).status,400);
  assert.equal((await send(path+'/3')).status,404);
  assert.equal((await send(path+'?limit=999')).status,400);
  assert.equal((await send(path,'DELETE')).matched,false);
});
