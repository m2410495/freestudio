import { createInterface } from 'node:readline';
import { diagramDocument, types, uid, validateDocument } from './model.mjs';
import { address } from './network.mjs';

const base = address + '/api/diagrams';
const tools = [
  {name:'list_diagrams', description:'List local diagrams and their revisions.', inputSchema:{type:'object',properties:{},additionalProperties:false}},
  {name:'get_diagram', description:'Read a diagram. Its ID and revision are returned beside the editable JSON document.', inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false}},
  {name:'put_diagram', description:'Create with revision 0 and no ID. Update with the top-level ID and revision returned by get_diagram. The diagram document has no ID or custom colors.', inputSchema:{
    type:'object', properties:{
      id:{type:'string',pattern:'^[a-zA-Z0-9_-]{1,80}$'},
      revision:{type:'integer',minimum:0},
      diagram:{type:'object',properties:{
        notation:{enum:Object.keys(types)},
        report:{type:'object',description:'Optional report metadata. See docs/json.md for supported fields and reference format.'},title:{type:'string'},nodes:{type:'array',items:{type:'object'}},edges:{type:'array',items:{type:'object'}},
      },required:['notation','title','nodes','edges']},
    },required:['diagram','revision'],additionalProperties:false,
  }},
];
async function api(suffix = '', options) {
  const response = await fetch(base + suffix,{...options,signal:AbortSignal.timeout(8000)})
    .catch(() => { throw new Error('FreeStudio is unavailable. Start node server.mjs first.'); });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
const publicEntry = ({diagram,revision}) => ({id:diagram.id,diagram:diagramDocument(diagram),revision});
async function call(name,args = {}) {
  switch (name) {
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
