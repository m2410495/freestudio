import { createInterface } from 'node:readline';
import { diagramDocument, types, uid, validateDocument } from './model.mjs';
import { address } from './network.mjs';
import {catalogTypes} from './catalog.mjs';
const catalogBase=address+'/api/catalog';

const base = address + '/api/diagrams';
const tools = [
  {name:'list_catalog',description:'List shared semantic objects with stable IDs, types, names, properties and revisions. Use these IDs as objectId in diagrams and simulation resources.',inputSchema:{type:'object',properties:{type:{enum:Object.keys(catalogTypes)},query:{type:'string'},includeArchived:{type:'boolean'}},additionalProperties:false}},
  {name:'get_catalog_object',description:'Read the shared object by ID before linking or editing.',inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false}},
  {name:'create_catalog_object',description:'Create a shared object explicitly. Equal names do not merge objects.',inputSchema:{type:'object',properties:{type:{enum:Object.keys(catalogTypes)},name:{type:'string'},code:{type:'string'},properties:{type:'object'}},required:['type','name'],additionalProperties:false}},
  {name:'update_catalog_object',description:'Update or archive a shared object using its current revision. Renaming is reflected in linked diagrams.',inputSchema:{type:'object',properties:{id:{type:'string'},revision:{type:'integer',minimum:1},name:{type:'string'},code:{type:'string'},properties:{type:'object'},archived:{type:'boolean'}},required:['id','revision'],additionalProperties:false}},
  {name:'run_simulation',description:'Run and save a simulation for an existing diagram; optional simulation overrides the current scenario only for this run. Returns a compact summary.',inputSchema:{type:'object',properties:{id:{type:'string'},simulation:{type:'object'}},required:['id'],additionalProperties:false}},
  {name:'list_simulations',description:'List conducted simulations, optionally by diagram ID.',inputSchema:{type:'object',properties:{diagramId:{type:'string'}},additionalProperties:false}},
  {name:'list_diagrams', description:'List local diagrams and their revisions.', inputSchema:{type:'object',properties:{},additionalProperties:false}},
  {name:'get_diagram', description:'Read a diagram. Its ID and revision are returned beside the editable JSON document.', inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false}},
  {name:'put_diagram', description:'Create with revision 0 and no ID. Update with the top-level ID and revision returned by get_diagram. The diagram document has no ID or custom colors.', inputSchema:{
    type:'object', properties:{
      id:{type:'string',pattern:'^[a-zA-Z0-9_-]{1,80}$'},
      revision:{type:'integer',minimum:0},
      diagram:{type:'object',properties:{
        notation:{enum:Object.keys(types)},
        report:{type:'object',description:'Optional report metadata. See docs/json.md for supported fields and reference format.'},objectId:{type:'string',description:'Explicit ID from list_catalog'},simulation:{type:'object',description:'Optional simulation configuration for BPMN, EPC or IDEF0. See docs/simulation.md.'},title:{type:'string'},nodes:{type:'array',items:{type:'object'}},edges:{type:'array',items:{type:'object'}},
      },required:['notation','title','nodes','edges']},
    },required:['diagram','revision'],additionalProperties:false,
  }},
];
async function api(suffix = '', options,root=base,timeout=8000) {
  const response = await fetch(root + suffix,{...options,signal:AbortSignal.timeout(timeout)})
    .catch(() => { throw new Error('FreeStudio is unavailable. Start node server.mjs first.'); });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
const publicEntry = ({diagram,revision}) => ({id:diagram.id,diagram:diagramDocument(diagram),revision});
async function call(name,args = {}) {
  const validId=id=>{if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id))throw Error('Provide a valid ID.');return id;};
  const jsonOptions=(method,data)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  switch (name) {
    case 'list_catalog': {
      const q=String(args.query??'').toLocaleLowerCase('ru');
      return (await api('',undefined,catalogBase)).filter(o=>(args.includeArchived||!o.archived)&&(!args.type||o.type===args.type)&&(!q||[o.name,o.code,o.id].some(x=>String(x).toLocaleLowerCase('ru').includes(q))));
    }
    case 'get_catalog_object':return api('/'+validId(args.id),undefined,catalogBase);
    case 'create_catalog_object':return api('',jsonOptions('POST',args),catalogBase);
    case 'update_catalog_object':{const {id,...body}=args;return api('/'+validId(id),jsonOptions('PUT',body),catalogBase);}
    case 'run_simulation':{
      const item=await api('/'+validId(args.id)),diagram={...item.diagram,...(args.simulation?{simulation:args.simulation}:{})};
      const {result,...meta}=await api('',jsonOptions('POST',{diagram}),address+'/api/simulations',35000);
      return {...meta,started:result.started,completed:result.completed,unfinished:result.unfinished,cycle:result.cycle,totalCost:result.totalCost,warnings:result.warnings};
    }
    case 'list_simulations':return api(args.diagramId?'?diagramId='+encodeURIComponent(validId(args.diagramId)):'',undefined,address+'/api/simulations');
    case 'list_diagrams':
      return (await api()).map(({diagram:{id,title,notation},revision}) => ({id,title,notation,revision}));
    case 'get_diagram':
      if (typeof args.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(args.id)) throw new Error('Provide a valid diagram id.');
      return publicEntry(await api('/'+args.id));
    case 'put_diagram': {
      const {revision,id,diagram:document} = args;
      if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('Provide a non-negative integer revision.');
      const diagramId = revision === 0 ? uid() : id ?? document?.id;
      if (!diagramId) throw new Error('Provide the top-level id to update an existing diagram.');
      const diagram = validateDocument(document,diagramId,Boolean(document?.id));
      return publicEntry(await api('/'+diagram.id,{
        method:'PUT',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({diagram,revision}),
      }));
    }
    default: throw new Error('Unknown tool: '+name);
  }
}
function send(id, payload) {
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...payload})+'\n');
}
async function handle(raw) {
  let msg;
  try { msg = JSON.parse(raw); }
  catch { return send(null,{error:{code:-32700,message:'Parse error'}}); }
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return send(msg?.id ?? null,{error:{code:-32600,message:'Invalid request'}});
  }
  if (!Object.hasOwn(msg,'id')) return;
  const { id, method, params } = msg;
  switch (method) {
    case 'initialize': {
      const supported = ['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
      const version = supported.includes(params?.protocolVersion) ? params.protocolVersion : supported[0];
      return send(id,{result:{protocolVersion:version,capabilities:{tools:{}},serverInfo:{name:'freestudio',version:'1.0.0'}}});
    }
    case 'ping': return send(id,{result:{}});
    case 'tools/list': return send(id,{result:{tools}});
    case 'tools/call':
      try {
        const value = await call(params?.name,params?.arguments);
        return send(id,{result:{content:[{type:'text',text:JSON.stringify(value,null,2)}]}});
      } catch (error) {
        return send(id,{result:{isError:true,content:[{type:'text',text:error.path ? error.path+' — '+error.message : error.message}]}});
      }
    default: return send(id,{error:{code:-32601,message:'Method not found'}});
  }
}
for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
  if (line.trim()) await handle(line);
}
