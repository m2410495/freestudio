// Shared semantic repository. Shape IDs remain local; object IDs are independent.
export const catalogTypes = Object.freeze({
  organization:'Организация',department:'Подразделение',position:'Должность',role:'Роль',person:'Сотрудник',
  group:'Группа',term:'Термин',externalActor:'Внешний субъект',process:'Процесс',document:'Документ',information:'Информация',
  database:'База данных',system:'ИТ-система',software:'Программный продукт',material:'Материальный объект',
  resource:'Ресурс',product:'Продукт',risk:'Риск',other:'Прочий объект'
});
const ID=/^[A-Za-z0-9_-]{1,80}$/;
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const own=(o,k)=>Object.hasOwn(o,k);
const fail=(message,path,status=400)=>{throw Object.assign(new Error(message),{path,status});};
export function catalogObjectId(value,path='objectId'){
  if(value===undefined||value===null||value==='')return undefined;
  if(typeof value!=='string'||!ID.test(value))fail('Некорректный ID объекта справочника.',path);
  return value;
}
const scalar=(value,path,max,required=false)=>{
  if(value===undefined&&!required)return '';
  if(typeof value!=='string'||value.trim().length>max||(required&&!value.trim()))fail('Некорректное текстовое поле.',path);
  return value.trim();
};
export function normalizeCatalogObject(raw){
  if(!plain(raw))fail('Некорректный объект справочника.','object');
  const id=catalogObjectId(raw.id,'object.id');
  if(!id)fail('Укажите ID объекта справочника.','object.id');
  if(typeof raw.type!=='string'||!own(catalogTypes,raw.type))fail('Выберите тип объекта.','object.type');
  const name=scalar(raw.name,'object.name',160,true),code=scalar(raw.code,'object.code',36);
  const props=raw.properties??{};
  if(!plain(props)||Object.keys(props).length>50)fail('Некорректные свойства объекта (до 50 полей).','object.properties');
  const properties=Object.create(null);
  for(const [key,value] of Object.entries(props)){
    if(!/^[A-Za-zА-Яа-яЁё0-9_-]{1,60}$/.test(key)||['__proto__','prototype','constructor'].includes(key))fail('Некорректное имя свойства.','object.properties');
    if(typeof value==='string'){if(value.length>4000)fail('Свойство слишком длинное.','object.properties.'+key);properties[key]=value;}
    else if(typeof value==='boolean'||value===null||(typeof value==='number'&&Number.isFinite(value)))properties[key]=value;
    else fail('Значение свойства должно быть строкой, числом, логическим значением или null.','object.properties.'+key);
  }
  if(raw.archived!==undefined&&typeof raw.archived!=='boolean')fail('Некорректный признак архивного объекта.','object.archived');
  return {id,type:raw.type,name,code,properties:{...properties},archived:raw.archived??false};
}
const subjects=['organization','department','position','role','person','group','externalActor','system','software'];
const data=['document','information','database','material','product','other'];
const processes=['process'];
const kinds=Object.freeze({
  department:['department','organization'],position:['position'],role:subjects,person:['person'],
  organization:['organization'],group:subjects,externalActor:['externalActor'],employee:['person','position'],orgRole:['role','position'],externalUnit:['externalActor','organization','department'],orgGroup:['group'],
  lane:subjects,pool:['organization','department','position','role','person','group','externalActor','process','system'],
  externalPool:['organization','department','externalActor','process','system'],collapsedPool:['organization','department','externalActor','process','system'],
  task:processes,subprocess:processes,function:processes,process:processes,activity:processes,vadFunction:processes,
  vadGroup:['process','group'],interface:processes,externalReference:['process','document','information','system','other'],
  data,document:['document'],paperDocument:['document'],electronicDocument:['document'],information:['information','document'],
  database:['database'],datastore:['database','system'],dataStore:['database','system'],system:['system','software'],systemModule:['system','software'],systemFunction:['system','software'],term:['term','information'],software:['software','system'],softwareProduct:['software','system'],
  material:['material','product'],product:['product','material'],materialObject:['material','product'],resource:['resource','material','system'],
  objectGroup:['group'],functionalObject:data,other:['other'],risk:['risk'],
  boundary:data
});
export function compatibleObjectTypes(notation,node){
  if(!node)return notation==='org'?['organization','department','group']:['process'];
  const list=kinds[node.type]??[];
  // BPMN's attached boundary events are not IDEF0 boundary objects.
  return notation!=='idef0'&&node.type==='boundary'?[]:list;
}
export function resourceObjectTypes(resource){
  return ({work:[...subjects,'resource'],material:['material','document','product','resource'],fixed:['resource','other'],product:['product','material','document','resource']})[resource?.type]??[];
}
const records=objects=>objects instanceof Map?objects:new Map((objects??[]).map(o=>[o.id,o]));
export function validateCatalogLinks(diagram,objects,{allowMissing=true}={}){
  const map=records(objects);
  const verify=(value,allowed,path)=>{
    const id=catalogObjectId(value,path);
    if(!id)return;
    const o=map.get(id);
    if(!o){if(!allowMissing)fail('Объект справочника не найден.',path);return;}
    if(!allowed.includes(o.type))fail('Тип объекта не подходит для выбранного элемента.',path);
  };
  verify(diagram.objectId,compatibleObjectTypes(diagram.notation,null),'objectId');
  for(const [i,n] of (diagram.nodes??[]).entries())verify(n.objectId,compatibleObjectTypes(diagram.notation,n),'nodes.'+i+'.objectId');
  for(const [i,r] of (diagram.simulation?.resources??[]).entries())verify(r.objectId,resourceObjectTypes(r),'simulation.resources.'+i+'.objectId');
  return diagram;
}
export function hydrateDiagram(diagram,objects){
  const map=records(objects);
  const compatible=(item,types)=>{const o=map.get(item.objectId);return o&&types.includes(o.type)?o:undefined;};
  let result=diagram;
  const root=compatible(diagram,compatibleObjectTypes(diagram.notation,null));
  if(root){
    result={...result,title:root.name};
    if(diagram.notation!=='idef0'&&root.type==='process')result.code=root.code;
  }
  if(diagram.nodes?.some(n=>n.objectId)){
    result={...result,nodes:diagram.nodes.map(n=>{
      const o=compatible(n,compatibleObjectTypes(diagram.notation,n));
      if(!o)return n;
      return {...n,label:o.name,...(o.type==='process'&&diagram.notation!=='idef0'?{code:o.code}:{})};
    })};
  }
  if(diagram.simulation?.resources?.some(r=>r.objectId)){
    const resources=diagram.simulation.resources.map(r=>{
      const o=compatible(r,resourceObjectTypes(r));if(!o)return r;
      // Scenario capacity/rates/inventory remain explicit and history is immutable.
      const unit=typeof o.properties?.unit==='string'?o.properties.unit.slice(0,40):undefined;
      return {...r,name:o.name,...(unit!==undefined&&['material','product'].includes(r.type)?{unit}:{})};
    });
    result={...result,simulation:{...diagram.simulation,resources}};
  }
  return result;
}
// Identity of catalog-linked subjects/documents, not local activity occurrences.
export const catalogIdentity=(diagram,node)=>node?.objectId?'catalog:'+node.objectId:diagram.id+'/'+(node?.id??'');
export function usesOfObject(id,diagrams){
  const result=[];
  for(const raw of diagrams??[]){
    const d=raw.diagram??raw;
    if(d.objectId===id)result.push({diagramId:d.id,diagramTitle:d.title,kind:'diagram',label:d.title});
    for(const n of d.nodes??[])if(n.objectId===id)result.push({diagramId:d.id,diagramTitle:d.title,kind:'node',nodeId:n.id,label:n.label});
    for(const r of d.simulation?.resources??[])if(r.objectId===id)result.push({diagramId:d.id,diagramTitle:d.title,kind:'resource',resourceId:r.id,label:r.name});
  }
  return result;
}
export function catalogUsages(objects,diagrams){
  return Object.fromEntries([...records(objects).keys()].map(id=>[id,usesOfObject(id,diagrams)]));
}
export function catalogSearch(objects,query='',{type='',archived=false,compatible}={}){
  const q=query.trim().toLocaleLowerCase('ru');
  return [...records(objects).values()].filter(o=>(archived||!o.archived)&&(!type||o.type===type)&&(!compatible||compatible.includes(o.type))&&(!q||[o.name,o.code,o.id,catalogTypes[o.type]].some(s=>s.toLocaleLowerCase('ru').includes(q))))
    .sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true})||a.id.localeCompare(b.id));
}
