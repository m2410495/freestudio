// Server-only durable store. No filesystem reads/writes before explicit initialization.
import { readFile,mkdir,writeFile,rename,unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { normalizeCatalogObject } from './catalog.mjs';
const fail=(message,status)=>{throw Object.assign(new Error(message),{status});};
export async function createCatalogStore({file=new URL('./data/catalog.json',import.meta.url),clock=()=>new Date().toISOString(),idFactory=()=>randomUUID()}={}){
  const target=file instanceof URL?fileURLToPath(file):file;
  let objects;try{
    const rows=JSON.parse(await readFile(target,'utf8'));
    if(!Array.isArray(rows)||rows.length>10000)fail('Некорректный файл справочника.',500);
    objects=rows.map(raw=>{
      if(!Number.isInteger(raw.revision)||raw.revision<1)fail('Некорректная версия объекта.',500);
      return {...normalizeCatalogObject(raw),revision:raw.revision,createdAt:raw.createdAt,updatedAt:raw.updatedAt};
    });
    if(new Set(objects.map(o=>o.id)).size!==objects.length)fail('Дублирующиеся ID объектов.',500);
  }catch(e){if(e.code!=='ENOENT')throw e;objects=[];}
  let tail=Promise.resolve();
  const serialize=fn=>{const job=tail.then(fn);tail=job.catch(()=>{});return job;};
  const get=id=>objects.find(o=>o.id===id);
  const save=async rows=>{
    const temp=target+'.'+randomUUID()+'.tmp';
    await mkdir(dirname(target),{recursive:true});
    try{
      const data=JSON.stringify(rows,null,2);if(Buffer.byteLength(data)>25_000_000)fail('Справочник слишком большой.',400);
      await writeFile(temp,data,'utf8');await rename(temp,target);
    }catch(e){await unlink(temp).catch(()=>{});throw e;}
    objects=rows;
  };
  const expected=(id,revision)=>{
    const row=get(id);if(!row)fail('Объект справочника не найден.',404);
    if(!Number.isInteger(revision)||revision!==row.revision)fail('Объект изменился. Обновите справочник.',409);
    return row;
  };
  return {
    list:()=>structuredClone(objects),
    get:id=>{const row=get(id);return row?structuredClone(row):null;},
    create:raw=>serialize(async()=>{
      if(objects.length>=10000)fail('Достигнут предел объектов справочника.',400);
      const next=normalizeCatalogObject({...raw,id:idFactory()});
      if(get(next.id))fail('ID объекта уже существует.',409);
      const now=clock(),row={...next,revision:1,createdAt:now,updatedAt:now};
      await save([...objects,row]);return structuredClone(row);
    }),
    update:(id,raw,revision)=>serialize(async()=>{
      const previous=expected(id,revision);
      const next=normalizeCatalogObject({...previous,...raw,id});
      if(next.type!==previous.type)fail('Нельзя изменить тип существующего объекта; создайте новый.',400);
      const row={...next,revision:previous.revision+1,createdAt:previous.createdAt,updatedAt:clock()};
      await save(objects.map(o=>o.id===id?row:o));return structuredClone(row);
    }),
    // Archiving is reversible and preserves linked identities. No hard-delete API.
    archive:(id,archived,revision)=>serialize(async()=>{
      const previous=expected(id,revision);
      if(typeof archived!=='boolean')fail('Некорректный архивный статус.',400);
      const row={...previous,archived,revision:previous.revision+1,updatedAt:clock()};
      await save(objects.map(o=>o.id===id?row:o));return structuredClone(row);
    })
  };
}
