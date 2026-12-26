import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

// Revision keys are never filenames supplied by a user.
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id);
const validRevision = value => Number.isSafeInteger(value) && value >= 1;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value,key) => Object.prototype.hasOwnProperty.call(value,key);
function equal(a,b) {
  if (Object.is(a,b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) &&
    a.length === b.length && a.every((value,index) => equal(value,b[index]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => own(b,key) && equal(a[key],b[key]));
}
function fields(before,after,base = []) {
  if (equal(before,after)) return [];
  if (isRecord(before) && isRecord(after)) {
    return [...new Set([...Object.keys(before),...Object.keys(after)])].sort()
      .flatMap(key => fields(own(before,key)?before[key]:undefined,own(after,key)?after[key]:undefined,[...base,key]));
  }
  return [{path:base,before,beforeExists:before!==undefined,after,afterExists:after!==undefined}];
}
function entityDiff(before,after) {
  const b = new Map((before??[]).map(item=>[item.id,item])), a = new Map((after??[]).map(item=>[item.id,item]));
  return {
    added:[...a].filter(([id])=>!b.has(id)).map(([,item])=>item),
    removed:[...b].filter(([id])=>!a.has(id)).map(([,item])=>item),
    changed:[...a].filter(([id,item])=>b.has(id)&&!equal(b.get(id),item))
      .map(([id,item])=>({id,before:b.get(id),after:item,fields:fields(b.get(id),item)}))
  };
}
// Stable ids, rather than labels/order, identify entities; every field is compared.
export function diffDiagrams(before,after) {
  const meta = d => Object.fromEntries(Object.entries(d??{}).filter(([key])=>!['nodes','edges','id'].includes(key)));
  const nodes=entityDiff(before?.nodes,after?.nodes),edges=entityDiff(before?.edges,after?.edges);
  const metadata=fields(meta(before),meta(after));
  for (const [key,label,diff] of [['nodes','nodeOrder',nodes],['edges','edgeOrder',edges]]) {
    if(diff.added.length||diff.removed.length)continue;
    const b=(before?.[key]??[]).map(item=>item.id),a=(after?.[key]??[]).map(item=>item.id);
    if(!equal(b,a))metadata.push({path:[label],before:b,after:a,beforeExists:true,afterExists:true});
  }
  return {nodes,edges,metadata};
}
function assertId(id) { if(!validId(id))throw new Error('Некорректный ID диаграммы.'); }
function assertRevision(revision) { if(!validRevision(revision))throw new Error('Некорректная версия диаграммы.'); }

// Existing history is immutable. A revision is archived BEFORE replacing/deleting
// the live record, so even an interrupted save cannot destroy the previous version.
// A failed save may leave an archive of the still-current version; the live
// document takes precedence and such duplicates are hidden in the list.
export function createVersionStore(root = new URL('./data/versions/',import.meta.url)) {
  const base=resolve(root instanceof URL?fileURLToPath(root):root);
  const dir=id=>{assertId(id);return join(base,id);};
  const file=(id,revision)=>{assertRevision(revision);return join(dir(id),revision+'.json');};
  async function archived(id,revision) {
    try {
      const row=JSON.parse(await readFile(file(id,revision),'utf8'));
      if(row?.revision!==revision||row?.diagram?.id!==id||typeof row.archivedAt!=='string')throw new Error('Повреждён архив версии.');
      return {...row,current:false};
    } catch (error) {
      if(error.code==='ENOENT') return null;
      throw error;
    }
  }
  async function archiveChanged(previous,next) {
    const nextById=new Map(next.map(row=>[row.diagram.id,row]));
    for(const row of previous) {
      const id=row.diagram.id,revision=row.revision,changed=nextById.get(id);
      if(changed?.revision===revision) {
        if(!equal(changed.diagram,row.diagram))throw new Error('Содержимое диаграммы изменено без увеличения версии.');
        continue;
      }
      assertId(id);assertRevision(revision);
      // Do not overwrite an already archived snapshot.
      if(await archived(id,revision))continue;
      await mkdir(dir(id),{recursive:true});
      const target=file(id,revision),temp=join(dir(id),'.snapshot-'+randomUUID()+'.tmp');
      try {
        await writeFile(temp,JSON.stringify({revision,diagram:row.diagram,archivedAt:new Date().toISOString()}),'utf8');
        await rename(temp,target);
      } finally {
        await unlink(temp).catch(error=>{if(error.code!=='ENOENT')throw error;});
      }
    }
  }
  async function get(id,revision,current=null) {
    assertId(id);assertRevision(revision);
    if(current?.diagram?.id===id&&current.revision===revision)
      return {revision,diagram:structuredClone(current.diagram),archivedAt:null,current:true};
    return archived(id,revision);
  }
  async function list(id,current=null,{offset=0,limit=100}={}) {
    assertId(id);
    if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw new Error('Некорректный диапазон версий.');
    let entries;
    try{entries=await readdir(dir(id));}catch(error){if(error.code!=='ENOENT')throw error;entries=[];}
    const revisions=new Set(entries.filter(name=>/^\d+\.json$/.test(name)).map(name=>Number(name.slice(0,-5))).filter(validRevision));
    if(current?.diagram?.id===id&&validRevision(current.revision))revisions.add(current.revision);
    const sorted=[...revisions].sort((a,b)=>b-a), slice=sorted.slice(offset,offset+limit);
    const rows=await Promise.all(slice.map(async revision=>{
      if(current?.diagram?.id===id&&current.revision===revision)return {revision,archivedAt:null,current:true};
      const metadata=await stat(file(id,revision));
      return {revision,archivedAt:metadata.mtime.toISOString(),current:false};
    }));
    return {rows,total:sorted.length,nextOffset:offset+rows.length<sorted.length?offset+rows.length:null};
  }
  async function compare(id,from,to,current=null) {
    const [before,after]=await Promise.all([get(id,from,current),get(id,to,current)]);
    if(!before||!after)return null;
    return {before,after,diff:diffDiagrams(before.diagram,after.diagram)};
  }
  // Returns false if the request belongs to another route.
  async function handleGET(request,response,path,documents,json) {
    if(request.method!=='GET')return false;
    const match=path.match(/^\/api\/diagrams\/([A-Za-z0-9_-]{1,80})\/versions(?:\/(compare|\d+))?$/);
    if(!match)return false;
    const [,id,action]=match,current=documents.find(row=>row.diagram.id===id)??null;
    const params=new URL(request.url,'http://localhost').searchParams;
    if(action==='compare') {
      const from=Number(params.get('from')),to=Number(params.get('to'));
      if(!validRevision(from)||!validRevision(to)){json(response,400,{error:'Укажите две версии для сравнения.'});return true;}
      const result=await compare(id,from,to,current);
      json(response,result?200:404,result??{error:'Одна из версий не найдена.'});
      return true;
    }
    if(action!==undefined) {
      const revision=Number(action);
      if(!validRevision(revision)){json(response,400,{error:'Некорректная версия.'});return true;}
      const result=await get(id,revision,current);
      json(response,result?200:404,result??{error:'Версия диаграммы не найдена.'});
      return true;
    }
    const offset=Number(params.get('offset')??0),limit=Number(params.get('limit')??100);
    if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100){
      json(response,400,{error:'Некорректный диапазон версий.'});return true;
    }
    const result=await list(id,current,{offset,limit});
    if(!result.total)json(response,404,{error:'Диаграмма или её история не найдена.'});
    else json(response,200,result);
    return true;
  }
  return {archiveChanged,get,list,compare,handleGET};
}
