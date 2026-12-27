import { createServer } from 'node:http';
import { readFile, mkdir, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { collectBranches, detachDiagram, example, isProcessNode, types, uid, validateDiagram } from './model.mjs';
import { address, host, port, permitsRequest } from './network.mjs';
import {listSimulations,getSimulation,performSimulation} from './simulation-store.mjs';
import {createVersionStore} from './versions.mjs';
import {createCatalogStore} from './catalog-store.mjs';
import {hydrateDiagram,validateCatalogLinks} from './catalog.mjs';
import {readBS6Markers,isLocalMarkerRequest} from './bs6-markers.mjs';
const dataDir = new URL('./data/', import.meta.url);
const dataFile = new URL('diagrams.json', dataDir);
const tempFile = new URL('diagrams.tmp', dataDir);
const folderFile = new URL('folders.json', dataDir);
const folderTemp = new URL('folders.tmp', dataDir);
const versionStore=createVersionStore();
const catalogStore=await createCatalogStore();
const hydrate=d=>hydrateDiagram(d,catalogStore.list());
const visibleEntry=item=>({...item,diagram:hydrate(item.diagram)});
let documents;
let folders = [];

async function save(next) {
  const objects=catalogStore.list();for(const {diagram} of next)validateCatalogLinks(diagram,objects);
  await versionStore.archiveChanged(documents??[],next);
  await mkdir(dataDir, { recursive: true });
  await writeFile(tempFile, JSON.stringify(next, null, 2), 'utf8');
  await rename(tempFile, dataFile);
  documents = next;
}
try {
  const saved = JSON.parse(await readFile(dataFile, 'utf8'));
  documents = saved.map(({ diagram, revision }) => ({ diagram: validateDiagram(diagram,true), revision }));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  await save(Object.keys(types).map(type => ({ diagram: example(type), revision: 1 })));
}
try {
  folders = JSON.parse(await readFile(folderFile,'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const files = {
  '/': ['index.html','text/html'],
  '/style.css': ['style.css','text/css'],
  '/mark.svg': ['mark.svg','image/svg+xml'],
  '/app.mjs': ['app.mjs','text/javascript'],
  '/report-fields.mjs': ['report-fields.mjs','text/javascript'],
  '/reports.mjs': ['reports.mjs','text/javascript'],
  '/simulation.mjs': ['simulation.mjs','text/javascript'],
  '/simulation-ui.mjs': ['simulation-ui.mjs','text/javascript'],
  '/simulation-reports.mjs': ['simulation-reports.mjs','text/javascript'],
  '/office-reports.mjs': ['office-reports.mjs','text/javascript'],
  '/model.mjs': ['model.mjs','text/javascript'],
  '/notation-options.mjs': ['notation-options.mjs','text/javascript'],
  '/catalog.mjs': ['catalog.mjs','text/javascript'],
  '/catalog-ui.mjs': ['catalog-ui.mjs','text/javascript'],
  '/validation.mjs': ['validation.mjs','text/javascript'],
  '/validation-ui.mjs': ['validation-ui.mjs','text/javascript'],
  '/versions-ui.mjs': ['versions-ui.mjs','text/javascript'],
  '/graphics.mjs': ['graphics.mjs','text/javascript'],
  '/json-editor.mjs': ['json-editor.mjs','text/javascript'],
  '/downloads/freestudio-diagram-json.zip': ['downloads/freestudio-diagram-json.zip','application/zip'],
};
let writeQueue = Promise.resolve();
const serialize = (operation) => {
  const running = writeQueue.then(operation);
  writeQueue = running.catch(() => {});
  return running;
};
function containingFolder(diagram, byId) {
  const visited = new Set();
  while (diagram?.parent && !visited.has(diagram.id)) {
    visited.add(diagram.id);
    diagram = byId.get(diagram.parent.diagramId);
  }
  return diagram?.folderId ?? null;
}
function setFolder(diagram,id) {
  if (id) diagram.folderId = id;
  else delete diagram.folderId;
}
function copyBranches(diagrams, folderId, preserveFolder) {
  const ids = new Map(diagrams.map(d => [d.id,uid()]));
  const existing = new Map(documents.map(({diagram:d}) => [d.id,d]));
  const originals = new Map(diagrams.map(d => [d.id,d]));
  return diagrams.map(original => {
    const diagram = structuredClone(original);
    diagram.id = ids.get(original.id);
    for (const node of diagram.nodes) {
      if (ids.has(node.processId)) node.processId = ids.get(node.processId);
    }
    for (const item of [diagram,...diagram.nodes,...diagram.edges]) {
      const report = item.report;
      if (!report) continue;
      for (const ref of [report.subject,report.document,report.manager,...(report.assignments ?? []).flatMap(a => [a.subject,a.object])]) {
        if (ids.has(ref?.diagramId)) ref.diagramId = ids.get(ref.diagramId);
      }
    }
    if (diagram.parent && ids.has(diagram.parent.diagramId)) {
      const {diagramId,nodeId,code} = diagram.parent;
      const parent = originals.get(diagramId);
      if (!parent?.nodes.some(n => n.id === nodeId && n.type === 'activity' && n.code === code)) {
        throw new Error('В копируемой ветке отсутствует родительский блок.');
      }
      diagram.parent.diagramId = ids.get(diagramId);
    } else {
      detachDiagram(diagram);
      diagram.title = original.title.slice(0,152) + ' (копия)';
      setFolder(diagram,preserveFolder ? containingFolder(original,existing) : folderId);
    }
    return {diagram:validateDiagram(diagram),revision:1};
  });
}
async function batchDiagrams(body,response) {
  const {action,ids,revisions,folderId = null,diagrams} = body;
  if (folderId !== null && !folders.some(f => f.id === folderId)) return json(response,409,{error:'Папка не найдена.'});
  if (action === 'import') {
    // All files in the import are validated before the single atomic save.
    let rows;
    try {
      if (!Array.isArray(diagrams) || !diagrams.length || diagrams.length > 1000) throw Error('Выберите файлы JSON.');
      const used = new Set(documents.map(row=>row.diagram.id));
      rows = diagrams.map(source=>{
        const diagram = validateDiagram(source);
        if (used.has(diagram.id)) throw Error('ID импортируемой диаграммы уже существует.');
        used.add(diagram.id);
        detachDiagram(diagram);
        setFolder(diagram,folderId);
        return {diagram:validateDiagram(diagram),revision:1};
      });
    } catch (error) { return json(response,400,{error:error.message}); }
    await save([...documents,...rows]);
    return json(response,201,{rows});
  }
  if (action === 'paste-copy') {
    let rows;
    try {
      if (!Array.isArray(diagrams) || !diagrams.length || diagrams.length > 1000) throw new Error('В буфере нет диаграмм.');
      const originals = diagrams.map(d => validateDiagram(d));
      const all = new Set(originals.map(d => d.id));
      const roots = originals.filter(d => !all.has(d.parent?.diagramId));
      if (all.size !== originals.length || collectBranches(originals,roots.map(d => d.id)).length !== originals.length) {
        throw new Error('Некорректная иерархия диаграмм.');
      }
      rows = copyBranches(originals,folderId,false);
    } catch (error) { return json(response,400,{error:error.message}); }
    await save([...documents,...rows]);
    return json(response,201,{rows});
  }
  if (!['duplicate','paste-cut','delete'].includes(action) || !Array.isArray(ids) || !ids.length ||
      ids.length > 1000 || !ids.every(id => typeof id === 'string')) {
    return json(response,400,{error:'Выберите диаграммы и действие.'});
  }
  const current = new Map(documents.map(item => [item.diagram.id,item]));
  if (ids.some(id => !current.has(id))) return json(response,404,{error:'Выбранная диаграмма больше недоступна.'});
  const selected = collectBranches(documents.map(item => item.diagram),ids);
  const include = new Set(selected.map(d => d.id));
  if (action === 'duplicate') {
    const rows = copyBranches(selected,null,true);
    await save([...documents,...rows]);
    return json(response,201,{rows});
  }
  if (!revisions || typeof revisions !== 'object' || Object.keys(revisions).length !== include.size ||
      selected.some(d => revisions[d.id] !== current.get(d.id).revision)) {
    return json(response,409,{error:'Диаграммы изменились. Проверьте выбор и повторите действие.'});
  }
  if (action === 'delete') {
    await save(documents.filter(({diagram}) => !include.has(diagram.id)));
    return json(response,200,{ids:[...include]});
  }
  const rows = selected.filter(d => !include.has(d.parent?.diagramId)).map(original => {
    const diagram = structuredClone(original);
    detachDiagram(diagram);
    setFolder(diagram,folderId);
    return {diagram:validateDiagram(diagram),revision:current.get(diagram.id).revision+1};
  });
  const updates = new Map(rows.map(row => [row.diagram.id,row]));
  await save(documents.map(row => updates.get(row.diagram.id) ?? row));
  return json(response,200,{rows});
}
function json(response, code, body) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}
async function readJson(request) {
  let size = 0;
  const parts = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 2_000_000) throw new Error('Слишком большой запрос.');
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  if (!permitsRequest(request)) {
    return json(response,403,{error:'Используйте адрес FreeStudio, на котором запущен сервер.'});
  }
  try {
    const path = new URL(request.url,address).pathname;
    if(path==='/api/local-bpmn-markers'&&request.method==='GET'){
      if(!isLocalMarkerRequest(request))return json(response,200,{available:false,markers:{}});
      const markers=await readBS6Markers();
      return json(response,200,{available:Object.keys(markers).length>0,markers});
    }
    if(await versionStore.handleGET(request,response,path,documents,json))return;
    if(path==='/api/catalog'&&request.method==='GET')return json(response,200,catalogStore.list());
    const catalogMatch=path.match(/^\/api\/catalog\/([a-zA-Z0-9_-]+)$/);
    if(catalogMatch&&request.method==='GET'){
      const object=catalogStore.get(catalogMatch[1]);return object?json(response,200,object):json(response,404,{error:'Объект не найден.'});
    }
    if(path==='/api/catalog'&&request.method==='POST'||catalogMatch&&request.method==='PUT'){
      if(request.headers['content-type']?.split(';')[0]!=='application/json')return json(response,415,{error:'Ожидается application/json.'});
      try{
        const body=await readJson(request);
        const object=path==='/api/catalog'?await catalogStore.create(body):await catalogStore.update(catalogMatch[1],body,body.revision);
        return json(response,path==='/api/catalog'?201:200,object);
      }catch(e){return json(response,e.status??400,{error:e.message,path:e.path});}
    }
    if (path === '/api/simulations' && request.method === 'GET') {
      return json(response,200,listSimulations(new URL(request.url,address).searchParams.get('diagramId')));
    }
    const simulationMatch=path.match(/^\/api\/simulations\/([a-zA-Z0-9_-]+)$/);
    if(simulationMatch && request.method==='GET'){
      const record=await getSimulation(simulationMatch[1]);
      return record?json(response,200,record):json(response,404,{error:'Имитация не найдена.'});
    }
    if(path==='/api/simulations' && request.method==='POST'){
      if(request.headers['content-type']?.split(';')[0]!=='application/json')return json(response,415,{error:'Ожидается application/json.'});
      try{
        const body=await readJson(request);
        const snapshot=validateDiagram(body.diagram);
        if(!documents.some(x=>x.diagram.id===snapshot.id))return json(response,404,{error:'Диаграмма не найдена. Сначала сохраните её.'});
        validateCatalogLinks(snapshot,catalogStore.list());
        const model=hydrate(snapshot);
        const record=await performSimulation(model,model.simulation,uid(),documents.map(x=>hydrate(x.diagram)));
        return json(response,201,record);
      }catch(e){return json(response,400,{error:e.message,path:e.path});}
    }
    if (request.method === 'GET') {
      if (path === '/api/diagrams') return json(response,200,documents.map(visibleEntry));
      if (path === '/api/folders') return json(response,200,folders);
      if (path === '/api/mcp') {
        return json(response,200,{mcpServers:{freestudio:{command:process.execPath,args:[fileURLToPath(new URL('./mcp.mjs',import.meta.url))],env:{FREESTUDIO_HOST:host,FREESTUDIO_PORT:String(port)}}}});
      }
      const record = path.match(/^\/api\/diagrams\/([a-zA-Z0-9_-]+)$/);
      if (record) {
        const item = documents.find(({diagram}) => diagram.id === record[1]);
        return item ? json(response,200,visibleEntry(item)) : json(response,404,{error:'Диаграмма не найдена.'});
      }
      if (Object.hasOwn(files,path)) {
        const [file,mime] = files[path];
        const body = await readFile(new URL(file,import.meta.url));
        const headers = {'Content-Type':mime,'Cache-Control':'no-cache'};
        if (mime === 'application/zip') headers['Content-Disposition'] = 'attachment; filename="freestudio-diagram-json.zip"';
        else headers['Content-Type'] += '; charset=utf-8';
        response.writeHead(200,headers);
        return response.end(body);
      }
    }
    if (path === '/api/folders' && request.method === 'POST') {
      let title;
      try {
        const body = await readJson(request);
        title = typeof body.title === 'string' ? body.title.trim() : '';
        if (!title || title.length > 100) throw new Error('Название папки должно содержать от 1 до 100 символов.');
      } catch (error) { return json(response,400,{error:error.message}); }
      return await serialize(async () => {
        const folder = {id:uid(),title};
        const next = [...folders,folder];
        await writeFile(folderTemp,JSON.stringify(next,null,2),'utf8');
        await rename(folderTemp,folderFile);
        folders = next;
        return json(response,201,folder);
      });
    }
    if (path === '/api/diagrams/batch' && request.method === 'POST') {
      if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
        return json(response,415,{error:'Ожидается application/json.'});
      }
      let body;
      try {
        body = await readJson(request);
        if (!body || typeof body !== 'object') throw new Error('Проверьте параметры операции.');
      } catch (error) { return json(response,400,{error:error.message}); }
      return await serialize(() => batchDiagrams(body,response));
    }
    const match = path.match(/^\/api\/diagrams\/([a-zA-Z0-9_-]+)$/);
    if (match && request.method === 'DELETE') {
      let expected;
      try {
        expected = (await readJson(request)).revisions;
        if (!expected || typeof expected !== 'object' || Array.isArray(expected)) throw new Error('Укажите версии удаляемых диаграмм.');
      } catch (error) { return json(response,400,{error:error.message}); }
      return await serialize(async () => {
        const root = documents.find(({diagram}) => diagram.id === match[1]);
        if (!root) return json(response,404,{error:'Диаграмма не найдена.'});
        const ids = new Set([root.diagram.id]);
        for (const id of ids) {
          for (const {diagram} of documents) if (diagram.parent?.diagramId === id) ids.add(diagram.id);
        }
        if (ids.size !== Object.keys(expected).length ||
            documents.some(({diagram,revision}) => ids.has(diagram.id) && expected[diagram.id] !== revision)) {
          return json(response,409,{error:'Диаграммы изменились. Проверьте состав и повторите удаление.'});
        }
        await save(documents.filter(({diagram}) => !ids.has(diagram.id)));
        return json(response,200,{ids:[...ids]});
      });
    }
    if (match && request.method === 'PUT') {
      if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
        return json(response,415,{error:'Ожидается application/json.'});
      }
      let diagram, revision, newProcess;
      try {
        const body = await readJson(request);
        diagram = validateDiagram(body.diagram);
        validateCatalogLinks(diagram,catalogStore.list());
        revision = body.revision;
        if (diagram.id !== match[1] || !Number.isSafeInteger(revision) || revision < 0) throw new Error('Проверьте ID и версию диаграммы.');
        if (body.newProcess !== undefined) {
          newProcess = validateDiagram(body.newProcess);
          if (newProcess.parent ||
              !diagram.nodes.some(node => isProcessNode(node.type) && node.processId === newProcess.id)) {
            throw new Error('Свяжите новый процесс с деятельностью EPC, подпроцессом BPMN или функцией VAD.');
          }
        }
      } catch (error) { return json(response,400,{error:error.message}); }
      return await serialize(async () => {
        if ([diagram.folderId,newProcess?.folderId].some(id => id && !folders.some(folder => folder.id === id))) {
          return json(response,409,{error:'Папка не найдена.'});
        }
        if (newProcess && documents.some(item => item.diagram.id === newProcess.id)) {
          return json(response,409,{error:'Диаграмма процесса с этим ID уже существует.'});
        }
        const index = documents.findIndex(item => item.diagram.id === diagram.id);
        const previous = documents[index]?.revision ?? 0;
        if (previous !== revision) return json(response,409,{error:'Появилась другая версия схемы. Скачайте текущие правки в JSON перед обновлением страницы.'});
        if (diagram.parent) {
          const { diagramId, nodeId, code } = diagram.parent;
          const parent = documents.find(item => item.diagram.id === diagramId)?.diagram;
          if (parent?.notation !== 'idef0' || !parent.nodes.some(n => n.id === nodeId && n.type === 'activity' && n.code === code)) {
            return json(response,409,{error:'Родительский блок декомпозиции не найден.'});
          }
          if (documents.some(({diagram:d}) => d.id !== diagram.id && d.parent?.diagramId === diagramId && d.parent.nodeId === nodeId)) {
            return json(response,409,{error:'У блока уже есть диаграмма декомпозиции.'});
          }
        }
        if (index >= 0 && JSON.stringify(documents[index].diagram.parent) !== JSON.stringify(diagram.parent)) {
          return json(response,409,{error:'Родительский блок существующей диаграммы изменить нельзя.'});
        }
        const children = documents.filter(({diagram:d}) => d.parent?.diagramId === diagram.id);
        if (children.some(({diagram:d}) => !diagram.nodes.some(n => n.id === d.parent.nodeId && n.type === 'activity' && n.code === d.parent.code))) {
          return json(response,409,{error:'Сохраните блок и код, на которые ссылается диаграмма декомпозиции.'});
        }
        const item = {diagram,revision:previous+1};
        const next = documents.slice();
        if (index < 0) next.push(item);
        else next[index] = item;
        const createdProcess = newProcess ? {diagram:newProcess,revision:1} : null;
        if (createdProcess) next.push(createdProcess);
        await save(next);
        return json(response,200,createdProcess ? {...item,createdProcess} : item);
      });
    }
    return json(response,404,{error:'Ресурс не найден.'});
  } catch (error) {
    console.error(error);
    if (!response.headersSent) json(response,500,{error:'Не удалось обработать запрос. Проверьте доступ к хранилищу FreeStudio.'});
    else response.end();
  }
}).listen(port,host,() => console.log(`FreeStudio: ${address} (host: ${host})`));
