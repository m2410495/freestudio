// Independent discrete-event process simulator. Times are minutes; costs in scenario currency.
export const supportedSimulation = d => ['bpmn','epc','idef0'].includes(d?.notation);
export const operationTypes = new Set(['task','subprocess','function','process','activity']);
export const gatewayTypes = new Set(['exclusive','parallel','xor','and','or','inclusive']);
const EPS=1e-8, maxEvents=300000;
const own=(o,k)=>Object.hasOwn(o,k);
const plain=v=>v && typeof v==='object' && !Array.isArray(v);
const fail=(msg,path)=>{throw Object.assign(new Error(msg),{path});};
const number=(v,min,max,path,integer=false)=>{
  if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v))) fail('Недопустимое числовое значение: '+path,path);
  return v;
};
const string=(v,path,max=160)=>{
  if(typeof v!=='string'||!v.trim()||v.length>max) fail('Укажите название: '+path,path);
  return v.trim();
};
export const defaultSimulation=()=>({name:'Имитация процесса',startDate:'2026-01-05T00:00',horizon:480,step:10,timeBin:10,costBin:10,seed:1,instances:10,arrival:{type:'constant',value:15},currency:'руб.',calendar:{start:0,end:1440,days:[0,1,2,3,4,5,6]},resources:[],operations:{},events:{},probabilities:{},variables:{},conditions:{}});
const distTypes=['constant','uniform','triangular','normal','exponential','lognormal','erlang','gamma','discrete'];
export function normalizeDistribution(v,path='distribution'){
  if(!plain(v)||!distTypes.includes(v.type)) fail('Выберите распределение: '+path,path);
  const n=(x,key)=>number(x,0,1e7,path+'.'+key);
  if(v.type==='constant') return {type:v.type,value:n(v.value,'value')};
  if(v.type==='exponential') return {type:v.type,mean:number(v.mean,EPS,1e7,path+'.mean')};
  if(['normal','lognormal'].includes(v.type)) return {type:v.type,mean:v.type==='lognormal'?number(v.mean,EPS,1e7,path+'.mean'):n(v.mean,'mean'),sd:n(v.sd,'sd')};
  if(['gamma','erlang'].includes(v.type)) return {type:v.type,mean:number(v.mean,EPS,1e7,path+'.mean'),shape:number(v.shape,0.01,10000,path+'.shape',v.type==='erlang')};
  if(v.type==='discrete'){
    if(!Array.isArray(v.values)||!v.values.length||v.values.length>100)fail('Укажите дискретные значения и вероятности.',path);
    const values=v.values.map((row,i)=>({value:n(row.value,'values.'+i+'.value'),probability:number(row.probability,0,100,path+'.values.'+i+'.probability')}));
    if(Math.abs(values.reduce((sum,row)=>sum+row.probability,0)-100)>0.001)fail('Сумма вероятностей должна быть равна 100%.',path);
    return {type:v.type,values};
  }
  const min=n(v.min,'min'),max=n(v.max,'max');
  if(max<min) fail('Максимум должен быть не меньше минимума: '+path,path);
  return v.type==='uniform'?{type:v.type,min,max}:{type:v.type,min,max,mode:number(v.mode,min,max,path+'.mode')};
}
// Typed scalar values only; no expression parser, eval, coercion or scripts.
const variableName=/^[\p{L}_][\p{L}\p{N}_]{0,63}$/u;
function scalar(v,path){
  if(typeof v==='number')return number(v,-1e12,1e12,path);
  if(typeof v==='boolean'||typeof v==='string'&&v.length<=256)return v;
  fail('Переменная должна быть числом, строкой до 256 символов или логическим значением.',path);
}
function typedValue(row,variables,path){
  if(!plain(row)||typeof row.variable!=='string'||!own(variables,row.variable))fail('Неизвестная переменная.',path);
  const value=scalar(row.value,path+'.value');
  if(typeof value!==typeof variables[row.variable])fail('Тип значения не совпадает с типом переменной.',path+'.value');
  return {variable:row.variable,value};
}
function matches(a,op,b){
  switch(op){case 'eq':return a===b;case 'ne':return a!==b;case 'gt':return a>b;case 'gte':return a>=b;case 'lt':return a<b;case 'lte':return a<=b;}
}
export function normalizeSimulation(value,d){
  if(value===undefined) return {};
  if(!supportedSimulation(d)||!plain(value)) fail('Имитация доступна для BPMN, EPC и IDEF0.','simulation');
  const p='simulation', defaults=defaultSimulation(), n=(v,min,max,k,int=false)=>number(v,min,max,p+'.'+k,int);
  const v={...defaults,...value};
  const c=v.calendar;
  const startDate=v.startDate;
  if(typeof startDate!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(startDate)||!Number.isFinite(Date.parse(startDate+'Z'))||new Date(startDate+'Z').toISOString().slice(0,16)!==startDate) fail('Некорректная дата начала.','simulation.startDate');
  if(!plain(c)||!Array.isArray(c.days)||!c.days.length||c.days.some(day=>!Number.isInteger(day)||day<0||day>6)) fail('Выберите рабочие дни.','simulation.calendar');
  const start=n(c.start,0,1439,'calendar.start'),end=n(c.end,start+1,1440,'calendar.end');
  const baseCalendar={start,end,days:[...new Set(c.days)].sort()};
  const shift=(c,path)=>{if(!plain(c)||!Array.isArray(c.days)||!c.days.length||c.days.some(d=>!Number.isInteger(d)||d<0||d>6))fail('Выберите рабочие дни.',path);
    const start=number(c.start,0,1439,path+'.start'),end=number(c.end,start+1,1440,path+'.end');return {start,end,days:[...new Set(c.days)].sort()};};
  if(!Array.isArray(v.resources)||v.resources.length>150) fail('Допускается до 150 ресурсов.','simulation.resources');
  const ids=new Set();
  const resources=v.resources.map((r,i)=>{
    const at=p+'.resources.'+i;
    if(!plain(r)||!['work','material','fixed','product'].includes(r.type)||typeof r.id!=='string'||!/^[-\w]{1,80}$/.test(r.id)||ids.has(r.id)) fail('Некорректный ресурс.',at);
    ids.add(r.id);
    return {id:r.id,type:r.type,...(r.objectId!==undefined?{objectId:string(r.objectId,at+'.objectId',160)}:{}),name:string(r.name,at+'.name'),cost:number(r.cost??0,0,1e12,at+'.cost'),...(r.type==='work'?{capacity:number(r.capacity,1,10000,at+'.capacity',true),...(r.calendar?{calendar:shift(r.calendar,at+'.calendar')}:{})}:r.type==='material'?{stock:number(r.stock,0,1e12,at+'.stock'),unit:typeof r.unit==='string'?r.unit.slice(0,40):''}:r.type==='product'?{unit:typeof r.unit==='string'?r.unit.slice(0,40):''}:{})};
  });
  const resourceById=new Map(resources.map(r=>[r.id,r]));
  if(!plain(v.variables)||Object.keys(v.variables).length>40)fail('Допускается до 40 переменных.','simulation.variables');
  const variables=Object.fromEntries(Object.entries(v.variables).map(([key,val])=>{
    if(!variableName.test(key))fail('Недопустимое имя переменной: '+key,'simulation.variables');
    return [key,scalar(val,'simulation.variables.'+key)];
  }));
  function assignments(rows,path){
    if(rows===undefined)return [];
    if(!Array.isArray(rows)||rows.length>40)fail('Допускается до 40 присваиваний операции.',path);
    return rows.map((row,i)=>{
      const at=path+'.'+i,a=typedValue(row,variables,at);
      if(!['set','add'].includes(row.op)||row.op==='add'&&typeof a.value!=='number')fail('Используйте set (присвоить) или числовое add (прибавить).',at);
      return {...a,op:row.op};
    });
  }

  if(!plain(v.operations)||!plain(v.events)||!plain(v.probabilities)) fail('Некорректные параметры элементов.','simulation');
  const operations={};
  for(const [id,op] of Object.entries(v.operations))if(op?.assignments!==undefined&&!d.nodes.some(n=>n.id===id&&operationTypes.has(n.type)))fail('Неизвестная операция для присваивания.','simulation.operations.'+id+'.assignments');
  for(const node of d.nodes.filter(a=>operationTypes.has(a.type))){
    if(!own(v.operations,node.id)) continue;
    const o=v.operations[node.id], at=p+'.operations.'+node.id;
    if(!plain(o)||!plain(o.resources??{})) fail('Некорректные параметры операции.',at);
    const requirements=Object.create(null);
    for(const [id,q] of Object.entries(o.resources??{})){
      const r=resourceById.get(id);
      if(!r||r.type==='product') fail('Ресурс операции не найден или является продуктом.',at+'.resources');
      const amount=number(q,0,r.type==='work'?r.capacity:1e12,at+'.resources.'+id,r.type==='work');
      if(amount>0) requirements[id]=amount;
    }
    const outputs=Object.create(null),shares=Object.create(null);
    if(!plain(o.outputs??{})||!plain(o.costShares??{}))fail('Некорректный выпуск.',at+'.outputs');
    for(const [id,q] of Object.entries(o.outputs??{})){
      const r=resourceById.get(id);if(!r||!['material','product'].includes(r.type))fail('Недопустимый выпуск.',at+'.outputs');
      const amount=number(q,0,1e12,at+'.outputs.'+id);
      if(amount>0)outputs[id]=amount;
      if(r.type==='product'&&amount>0)shares[id]=number(o.costShares?.[id]??0,0,100,at+'.costShares.'+id);
    }
    if(Object.values(shares).reduce((a,b)=>a+b,0)>100+EPS)fail('Суммарная доля затрат продуктов не может превышать 100%.',at+'.costShares');
    Object.defineProperty(operations,node.id,{enumerable:true,value:{duration:normalizeDistribution(o.duration??{type:'constant',value:0},at+'.duration'),delay:normalizeDistribution(o.delay??{type:'constant',value:0},at+'.delay'),cost:number(o.cost??0,0,1e12,at+'.cost'),priority:number(o.priority??0,0,100,at+'.priority',true),resources:requirements,outputs,costShares:shares,...(o.assignments!==undefined?{assignments:assignments(o.assignments,at+'.assignments')}:{})}});
  }
  const events={},probabilities={};
  if(!plain(v.conditions))fail('Некорректные условия переходов.','simulation.conditions');
  const graph=simulationGraph(d),knownEdges=new Map(graph.edges.map(e=>[e.id,e]));
  const conditions=Object.fromEntries(Object.entries(v.conditions).map(([id,row])=>{
    const at=p+'.conditions.'+id,e=knownEdges.get(id);
    if(!e||e.kind==='default'||!['xor','exclusive','or','inclusive'].includes(graph.map.get(e.from)?.type)||graph.out.get(e.from).length<2)fail('Условие допустимо только для исходящего перехода ветвящегося XOR/OR, кроме пути по умолчанию.',at);
    const a=typedValue(row,variables,at);
    if(!['eq','ne','gt','gte','lt','lte'].includes(row.op)||!['eq','ne'].includes(row.op)&&typeof a.value!=='number')fail('Используйте eq/ne для всех типов, gt/gte/lt/lte только для чисел.',at);
    return [id,{...a,op:row.op}];
  }));
  for(const node of graph.nodes){
    const branch=graph.out.get(node.id);
    if(branch.some(e=>own(conditions,e.id))){
      if(branch.some(e=>e.kind!=='default'&&!own(conditions,e.id)))fail('Укажите условие для каждой ветви, кроме пути по умолчанию.','simulation.conditions');
      if(branch.some(e=>own(v.probabilities,e.id)))fail('Условия и вероятности одного шлюза нельзя смешивать.','simulation.conditions');
    }
  }

  for(const node of d.nodes){
    if(own(v.events,node.id)){
      const e=v.events[node.id],at=p+'.events.'+node.id;
      if(!plain(e)) fail('Некорректное событие.',at);
      Object.defineProperty(events,node.id,{enumerable:true,value:{arrival:normalizeDistribution(e.arrival??v.arrival,at+'.arrival'),instances:number(e.instances??v.instances,1,10000,at+'.instances',true)}});
    }
  }
  for(const e of d.edges) if(own(v.probabilities,e.id)) Object.defineProperty(probabilities,e.id,{enumerable:true,value:number(v.probabilities[e.id],0,100,p+'.probabilities.'+e.id)});
  return {simulation:{name:string(v.name,p+'.name'),startDate,timeBin:n(v.timeBin,0.001,1e7,'timeBin'),costBin:n(v.costBin,0.001,1e12,'costBin'),horizon:n(v.horizon,1,5256000,'horizon'),step:n(v.step,0.001,1440,'step'),seed:n(v.seed,0,4294967295,'seed',true),instances:n(v.instances,1,10000,'instances',true),arrival:normalizeDistribution(v.arrival,p+'.arrival'),currency:string(v.currency,p+'.currency',20),calendar:baseCalendar,resources,operations,events,probabilities,variables,conditions}};
}
export function simulationGraph(d){
  if(!supportedSimulation(d)) fail('Нотация не предназначена для имитации.');
  const nodes=d.nodes.filter(n=>d.notation==='idef0'?n.type==='activity':d.notation==='epc'?['event','function','process','xor','and','or'].includes(n.type):['start','intermediate','end','task','subprocess','exclusive','parallel','inclusive'].includes(n.type));
  const map=new Map(nodes.map(n=>[n.id,n]));
  const seenConnections=new Set();
  const edges=d.edges.filter(e=>{
    if(!map.has(e.from)||!map.has(e.to))return false;
    if(d.notation!=='idef0')return ['sequence','conditional','default'].includes(e.kind);
    const key=e.from+'\u0000'+e.to;
    if(!['input','output'].includes(e.kind)||seenConnections.has(key))return false;
    seenConnections.add(key);return true;
  });
  const out=new Map(nodes.map(n=>[n.id,[]])), incoming=new Map(nodes.map(n=>[n.id,[]]));
  for(const e of edges){out.get(e.from).push(e);incoming.get(e.to).push(e);}
  const starts=nodes.filter(n=>d.notation==='bpmn'?n.type==='start':!incoming.get(n.id).length);
  return {nodes,edges,map,out,incoming,starts};
}
function random(seed){let s=seed>>>0;return ()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
function normalRandom(rng){return Math.sqrt(-2*Math.log(Math.max(EPS,rng())))*Math.cos(2*Math.PI*rng());}
function gammaRandom(shape,rng){
  if(shape<1)return gammaRandom(shape+1,rng)*Math.pow(Math.max(EPS,rng()),1/shape);
  const a=shape-1/3,b=1/Math.sqrt(9*a);
  for(let i=0;i<1000;i++){const x=normalRandom(rng),v=Math.pow(1+b*x,3);if(v<=0)continue;const u=rng();if(u<1-0.0331*x**4||Math.log(Math.max(EPS,u))<0.5*x*x+a*(1-v+Math.log(v)))return a*v;}
  return shape;
}
function sample(d,rng){
  let x=rng();
  if(d.type==='constant')return d.value;
  if(d.type==='exponential')return -Math.log(Math.max(EPS,1-x))*d.mean;
  if(d.type==='uniform')return d.min+x*(d.max-d.min);
  if(d.type==='normal')return Math.max(0,d.mean+d.sd*normalRandom(rng));
  if(d.type==='lognormal'){const s2=Math.log(1+(d.sd/d.mean)**2);return Math.exp(Math.log(d.mean)-s2/2+Math.sqrt(s2)*normalRandom(rng));}
  if(['gamma','erlang'].includes(d.type))return gammaRandom(d.shape,rng)*d.mean/d.shape;
  if(d.type==='discrete'){let a=x*100;return (d.values.find(v=>(a-=v.probability)<0)??d.values.at(-1)).value;}
  if(d.min===d.max)return d.min;
  return x<(d.mode-d.min)/(d.max-d.min)?d.min+Math.sqrt(x*(d.max-d.min)*(d.mode-d.min)):d.max-Math.sqrt((1-x)*(d.max-d.min)*(d.max-d.mode));
}
class Queue{
  a=[];seq=0;
  push(t,fn,phase=0){const x={t,fn,phase,i:this.seq++};let i=this.a.length;this.a.push(x);while(i){const p=(i-1)>>1;if(!this.less(x,this.a[p]))break;this.a[i]=this.a[p];i=p;this.a[i]=x;}}
  less(a,b){return a.t<b.t||(a.t===b.t&&(a.phase<b.phase||(a.phase===b.phase&&a.i<b.i)));}
  pop(){const a=this.a,x=a[0],last=a.pop();if(a.length){let i=0;a[0]=last;while(2*i+1<a.length){let j=2*i+1;if(j+1<a.length&&this.less(a[j+1],a[j]))j++;if(!this.less(a[j],last))break;a[i]=a[j];i=j;a[i]=last;}}return x;}
}
const stats=()=>({count:0,sum:0,min:Infinity,max:-Infinity});
function observe(s,x){s.count++;s.sum+=x;s.min=Math.min(s.min,x);s.max=Math.max(s.max,x);}
function summary(s){return {count:s.count,sum:s.sum,min:s.count?s.min:null,max:s.count?s.max:null,mean:s.count?s.sum/s.count:null};}
function calendar(c,startDate){
  const valid=day=>c.days.includes(((day%7)+7)%7);
  const next=t=>{let day=Math.floor(t/1440);for(let i=0;i<8;i++,day++){const a=day*1440+c.start,b=day*1440+c.end;if(valid(day)&&t<b-EPS)return Math.max(t,a);}throw Error('Календарь недоступен.');};
  const finish=(t,dur)=>{t=next(t);while(dur>EPS){const end=Math.floor(t/1440)*1440+c.end,span=end-t;if(dur<=span+EPS)return t+dur;dur-=span;t=next(end);}return t;};
  const working=(a,b)=>{if(b<=a)return 0;let total=0;for(let day=Math.floor(a/1440);day<=Math.floor(b/1440);day++){if(valid(day))total+=Math.max(0,Math.min(b,day*1440+c.end)-Math.max(a,day*1440+c.start));}return total;};
  const date=new Date(startDate+'Z'),offset=((date.getUTCDay()+6)%7)*1440+date.getUTCHours()*60+date.getUTCMinutes();
  return {next:t=>next(t+offset)-offset,finish:(t,d)=>finish(t+offset,d)-offset,working:(a,b)=>working(a+offset,b+offset)};
}
// Build an ephemeral execution graph. Every invocation gets its own node namespace,
// but repeated invocations share the declared resources of the referenced diagram.
function executionGraph(diagram, raw, workspace) {
  const rootCfg=normalizeSimulation(raw,diagram).simulation;
  const docs=new Map(workspace.map(d=>[d.id,d]));docs.set(diagram.id,diagram);
  const warnings=[],nodes=[],edges=[],operations=Object.create(null),probabilities=Object.create(null),conditions=Object.create(null),events=Object.create(null),resources=[],resourceKeys=new Map();
  let serial=0;
  const reserved=new Set([...diagram.nodes.map(n=>n.id),...diagram.edges.map(e=>e.id),...rootCfg.resources.map(r=>r.id)]);
  const unique=()=>{let id;do{id='nested__'+(++serial);}while(reserved.has(id));reserved.add(id);return id;};
  const addEdge=(from,to,id=unique(),kind='sequence')=>edges.push({id,from,to,kind});
  function compile(d,cfg,path,stack,root=false,rootNode=null){
    if(stack.includes(d.id))fail('Рекурсивная ссылка на подпроцесс: '+[...stack,d.id].join(' → '));
    if(stack.length>12||nodes.length>10000)fail('Превышено ограничение глубины или размера декомпозиции.');
    const graph=simulationGraph(d),localIds=new Map(),resIds=new Map(),scope=root?'root':unique();
    const flowKinds=['sequence','conditional','default'];
    const unsupported=d.nodes.filter(n=>(['eventBased','complex','boundaryEvent','collapsedPool','interface'].includes(n.type)&&(n.attachedTo||d.edges.some(e=>flowKinds.includes(e.kind)&&(e.from===n.id||e.to===n.id))))||graph.map.has(n.id)&&((n.loopKind&&n.loopKind!=='none')||n.compensation||(n.subprocessKind&&n.subprocessKind!=='standard')||(n.eventKind&&n.eventKind!=='none'&&!(n.type==='start'&&n.eventKind==='timer'))));
    if(unsupported.length)fail('Неподдерживаемые элементы управления потоком имитации: '+unsupported.map(n=>n.label||n.type).join(', '));
    if(d.notation==='bpmn'&&d.edges.some(e=>e.kind==='message'))warnings.push('Потоки сообщений BPMN информационные: внешняя синхронизация не моделируется.');
    for(const n of graph.nodes)if(['send','receive'].includes(n.taskKind)||n.eventKind==='timer')warnings.push('Событийная синхронизация не моделируется для '+n.label+'; используются заданные параметры времени.');
    if(d.notation==='idef0'){
      const indegree=new Map(graph.nodes.map(n=>[n.id,graph.incoming.get(n.id).length])),todo=graph.starts.map(n=>n.id);let count=0;
      while(todo.length){const id=todo.pop();count++;for(const e of graph.out.get(id)){indegree.set(e.to,indegree.get(e.to)-1);if(!indegree.get(e.to))todo.push(e.to);}}
      if(count!==graph.nodes.length)fail('IDEF0 с циклическими зависимостями требует явного потока BPMN/EPC.');
      warnings.push('IDEF0 '+d.title+': связи трактуются как зависимости готовности, а не условия ветвления.');
    }
    const ends=graph.nodes.filter(n=>!graph.out.get(n.id).length);
    if(!graph.starts.length||!ends.length)fail('В подпроцессе нет начала или конца: '+d.title);
    if(!root&&d.notation!=='idef0'&&(graph.starts.length!==1||ends.length!==1))fail('Связанный подпроцесс BPMN/EPC должен иметь одно начало и один конец: '+d.title);
    if(d.notation==='bpmn')for(const n of graph.nodes){
      if(n.type==='start'&&graph.incoming.get(n.id).length||n.type==='end'&&graph.out.get(n.id).length||!root&&n.type!=='end'&&!graph.out.get(n.id).length)fail('Некорректное начальное или конечное событие BPMN: '+n.label);
    }
    if(!root&&cfg.currency!==rootCfg.currency)fail('Валюта подпроцесса отличается от родительского процесса: '+d.title);
    const localResourceKeys=new Set();
    for(const r of cfg.resources){
      const key=r.objectId?'object:'+r.objectId:'local:'+d.id+':'+r.id;
      if(localResourceKeys.has(key))fail('Повторная идентичность ресурса: '+r.name);localResourceKeys.add(key);
      let shared=resourceKeys.get(key);
      if(shared){
        const {id:ignore1,name:ignore2,...a}=shared,{id:ignore3,name:ignore4,...b}=r;
        if(JSON.stringify(a)!==JSON.stringify(b))fail('Несогласованные параметры общего ресурса: '+r.name);
      }else{
        shared={...r,id:root?r.id:unique()};resourceKeys.set(key,shared);resources.push(shared);
      }
      resIds.set(r.id,shared.id);
    }
    const remap=values=>Object.fromEntries(Object.entries(values??{}).map(([id,q])=>[resIds.get(id),q]));
    for(const n of graph.nodes)localIds.set(n.id,{entry:root?n.id:unique(),exit:null});
    for(const n of graph.nodes){
      const local=localIds.get(n.id),id=local.entry, label=path+n.label;
      const metadata={diagramId:d.id,sourceNodeId:n.id,rootNodeId:rootNode??n.id,scope,calendarSpec:cfg.calendar,dependencyMode:d.notation==='idef0',allowFork:d.notation==='idef0'};
      const child=n.processId?docs.get(n.processId):n.type==='activity'?[...docs.values()].find(c=>c.parent?.diagramId===d.id&&c.parent?.nodeId===n.id):null;
      const childLinked=operationTypes.has(n.type)&&child&&supportedSimulation(child);
      if(childLinked){
        local.exit=unique();
        const entry={...metadata,id,label,type:'intermediate',allowFork:true},exit={...metadata,id:local.exit,label,type:'intermediate',dependencyMode:child.notation==='idef0',allowFork:metadata.allowFork};
        nodes.push(entry,exit);
        const sub=compile(child,normalizeSimulation(child.simulation??{...defaultSimulation(),currency:rootCfg.currency},child).simulation,label+' / ',[...stack,d.id],false,metadata.rootNodeId);
        if(Object.keys(sub.variables).length){entry.initScope={id:sub.scope,variables:sub.variables};exit.endScope=sub.scope;}
        exit.assignments=cfg.operations[n.id]?.assignments;
        for(const start of sub.starts)addEdge(id,start);
        for(const end of sub.ends)addEdge(end,local.exit);
        warnings.push('Раскрыт подпроцесс: '+label+'. Параметры операций дочерней диаграммы заменяют параметры родительской операции; собственные параметры поступления экземпляров не используются.');
      }else{
        local.exit=id;
        const type=!root&&d.notation==='bpmn'&&['start','end'].includes(n.type)?'intermediate':n.type;
        nodes.push({...n,...metadata,id,label,type});
        if(n.processId)warnings.push('Недоступный или неподдерживаемый подпроцесс моделируется как атомарная операция: '+label);
        const op=cfg.operations[n.id];
        if(op)operations[id]={...op,resources:remap(op.resources),outputs:remap(op.outputs),costShares:remap(op.costShares)};
        if(root&&cfg.events[n.id])events[id]=cfg.events[n.id];
      }
    }
    for(const e of graph.edges){
      const id=root?e.id:unique();
      addEdge(localIds.get(e.from).exit,localIds.get(e.to).entry,id,e.kind);
      if(own(cfg.probabilities,e.id))probabilities[id]=cfg.probabilities[e.id];
      if(own(cfg.conditions,e.id))conditions[id]=cfg.conditions[e.id];
    }
    return {scope,variables:cfg.variables,starts:graph.starts.map(n=>localIds.get(n.id).entry),ends:ends.map(n=>localIds.get(n.id).exit)};
  }
  const main=compile(diagram,rootCfg,'',[],true);
  const map=new Map(nodes.map(n=>[n.id,n])),out=new Map(nodes.map(n=>[n.id,[]])),incoming=new Map(nodes.map(n=>[n.id,[]]));
  for(const e of edges){out.get(e.from).push(e);incoming.get(e.to).push(e);}
  return {cfg:{...rootCfg,resources,operations,events,probabilities,conditions},rootCfg,warnings,g:{nodes,edges,map,out,incoming,starts:main.starts.map(id=>map.get(id))}};
}
export function runSimulation(diagram, raw=diagram.simulation??defaultSimulation(),workspace=[]){
  const {cfg,rootCfg,warnings,g}=executionGraph(diagram,raw,workspace),{nodes,map,out,incoming,starts}=g;
  if(!starts.length)fail('Нет начального события или начального блока.');
  if(!nodes.some(n=>operationTypes.has(n.type)))fail('Добавьте хотя бы одну операцию.');
  const parallel=n=>['parallel','and','or','inclusive'].includes(n.type);
  const xor=n=>['exclusive','xor'].includes(n.type);
  const reachable=new Set(), visit=[...starts.map(n=>n.id)];
  while(visit.length){const id=visit.pop();if(reachable.has(id))continue;reachable.add(id);visit.push(...out.get(id).map(e=>e.to));}
  const unreachable=nodes.filter(n=>!reachable.has(n.id));
  if(unreachable.length)fail('Недостижимые элементы: '+unreachable.map(n=>n.label||n.id).join(', '));
  if(!nodes.some(n=>!out.get(n.id).length))fail('Нет конечного события или конечного блока.');
  for(const n of nodes){
    if(n.diagramId===diagram.id&&diagram.notation==='bpmn'&&(n.type==='start'&&incoming.get(n.id).length||n.type==='end'&&out.get(n.id).length))fail('Некорректное начальное или конечное событие: '+n.label);
    if(!n.allowFork&&out.get(n.id).length>1&&!parallel(n)&&!xor(n))fail('Для ветвления добавьте логический оператор: '+n.label);
    const branch=out.get(n.id);
    if(branch.some(e=>['conditional','default'].includes(e.kind))){
      if(!xor(n)&&!['or','inclusive'].includes(n.type))fail('Условные переходы и переходы по умолчанию требуют шлюза XOR/OR: '+n.label);
      if(branch.filter(e=>e.kind==='default').length>1)fail('Несколько переходов по умолчанию: '+n.label);
      if(!branch.some(e=>own(cfg.conditions,e.id))&&branch.some(e=>e.kind!=='default'&&!own(cfg.probabilities,e.id)))fail('Задайте вероятности условных переходов: '+n.label);
    }
    if(parallel(n)&&incoming.get(n.id).length>1&&out.get(n.id).length>1)fail('Разделите объединение и ветвление на два шлюза: '+n.label);
  }
  // Structured AND/OR splits synchronize at the closest common compatible join.
  const distances=start=>{const m=new Map([[start,0]]), q=[start];for(let i=0;i<q.length;i++){for(const e of out.get(q[i]))if(!m.has(e.to)){m.set(e.to,m.get(q[i])+1);q.push(e.to);}}return m;};
  const joins=new Map();
  for(const n of nodes.filter(n=>parallel(n)&&out.get(n.id).length>1)){
    const paths=out.get(n.id).map(e=>distances(e.to)), candidates=nodes.filter(a=>a.id!==n.id&&parallel(a)&&incoming.get(a.id).length>1&&(n.type==='or'?a.type==='or':a.type===n.type)&&paths.every(m=>m.has(a.id)));
    candidates.sort((a,b)=>Math.max(...paths.map(m=>m.get(a.id)))-Math.max(...paths.map(m=>m.get(b.id))));
    if(!candidates.length)fail('Не найден парный объединяющий шлюз: '+n.label);
    joins.set(n.id,candidates[0].id);
  }
  for(const n of nodes.filter(n=>operationTypes.has(n.type)))if(!own(cfg.operations,n.id)||cfg.operations[n.id].duration.type==='constant'&&cfg.operations[n.id].duration.value===0)warnings.push('Нулевая длительность: '+n.label+' (проверьте параметры).');
  if(diagram.notation==='idef0')warnings.push('IDEF0: связи вход/выход интерпретируются как зависимости готовности; логические условия не моделируются.');
  if(Object.keys(rootCfg.variables).length||nodes.some(n=>n.initScope))warnings.push('Переменные локальны для экземпляра и вызова подпроцесса; присваивания выполняются по порядку завершения операций (при совпадении времени — в порядке событий симулятора).');
  if(cfg.resources.some(r=>r.type==='product'))warnings.push('Затраты выпуска распределяются по явно заданной доле стоимости операции; полной калькуляции всей цепочки пока нет.');
  const rng=random(cfg.seed),q=new Queue(),cal=calendar(cfg.calendar,cfg.startDate),resources=new Map(cfg.resources.map(r=>[r.id,{...r,busy:0,used:0,produced:0,productionCost:0,charged:0,remaining:r.stock,peak:0,queueCount:0,queueArea:0,queueAt:0,maxQueue:0,wait:stats()}]));
  const intersect=calendars=>({start:Math.max(...calendars.map(c=>c.start)),end:Math.min(...calendars.map(c=>c.end)),days:calendars[0].days.filter(d=>calendars.every(c=>c.days.includes(d)))});
  const operationCalendar=new Map();
  for(const n of nodes.filter(n=>operationTypes.has(n.type))){
    const ids=Object.keys(cfg.operations[n.id]?.resources??{}),shifts=[cfg.calendar,n.calendarSpec??cfg.calendar,...ids.map(id=>resources.get(id)).filter(r=>r.type==='work'&&r.calendar).map(r=>r.calendar)];
    const combined=intersect(shifts);
    if(!combined.days.length||combined.start>=combined.end)fail('Нет общего рабочего времени ресурсов операции: '+n.label);
    operationCalendar.set(n.id,calendar(combined,cfg.startDate));
  }
  const byOp=new Map(nodes.filter(n=>operationTypes.has(n.type)).map(n=>[n.id,{id:n.id,name:n.label,diagramId:n.diagramId,sourceNodeId:n.sourceNodeId,rootNodeId:n.rootNodeId,started:0,completed:0,duration:stats(),waiting:stats(),resourceWaiting:stats(),materialWaiting:stats(),calendarWaiting:stats(),technicalWaiting:stats(),cost:stats(),blocked:0,peakQueue:0}]));
  const cases=[],pending=[],arrivals=[],cycle=stats(),cost=stats(),chronology=[],segments=[];
  let now=0,steps=0,nextCase=0,nextGroup=0,waitingSeq=0,completed=0,limit=false,queueWake=-1,dispatchAt=-1;
  const round=x=>Math.max(0,Math.ceil((Math.min(x,1e9)-EPS)/cfg.step)*cfg.step);
  const schedule=(t,fn,phase=0)=>{if(t<=cfg.horizon+EPS)q.push(Math.max(now,t),fn,phase);};
  function requestDrain(){if(dispatchAt===now)return;dispatchAt=now;schedule(now,()=>{dispatchAt=-1;drain();},1);}
  const log=(c,n,state,t=now)=>{if(chronology.length<25000)chronology.push({instance:c.id,nodeId:n.id,diagramId:n.diagramId,sourceNodeId:n.sourceNodeId,rootNodeId:n.rootNodeId,operation:n.label||n.id,state,time:t});};
  function finishCase(c){if(c.tokens===0&&!c.done&&c.groups.size===0&&c.dependencies.size===0){c.done=true;c.finished=now;completed++;observe(cycle,now-c.started);observe(cost,c.cost);}}
  function route(c,n,frames){
    const edges=out.get(n.id);
    if(!edges.length){c.tokens--;log(c,n,'Завершено');finishCase(c);return;}
    let selected=edges;
    if(edges.some(e=>own(cfg.conditions,e.id))){
      const vars=c.scopes.get(n.scope);
      selected=edges.filter(e=>{const cond=cfg.conditions[e.id];return cond&&matches(vars[cond.variable],cond.op,cond.value);});
      if(xor(n)&&selected.length>1)fail('Одновременно выполнены несколько условий XOR: '+n.label);
      if(!selected.length){const fallback=edges.find(e=>e.kind==='default');if(!fallback)fail('Ни одно условие не выполнено, путь по умолчанию отсутствует: '+n.label);selected=[fallback];}
    }else if(edges.length>1&&xor(n)){
      const probabilities=edges.map(e=>cfg.probabilities[e.id]??(e.kind==='default'?100-edges.filter(x=>x!==e).reduce((sum,x)=>sum+(cfg.probabilities[x.id]??0),0):100/edges.length));
      const total=probabilities.reduce((a,b)=>a+b,0);
      if(probabilities.some(p=>p<0)||Math.abs(total-100)>0.001)fail('Вероятности XOR должны составлять 100%: '+n.label);
      let r=rng()*total;let ix=probabilities.findIndex(v=>(r-=v)<0);selected=[edges[ix<0?edges.length-1:ix]];
    }else if(edges.length>1&&['or','inclusive'].includes(n.type)){
      const normal=edges.filter(e=>e.kind!=='default');
      selected=normal.filter(e=>rng()*100<(cfg.probabilities[e.id]??100));
      if(!selected.length){const fallback=edges.find(e=>e.kind==='default');if(fallback)selected=[fallback];else if(edges.some(e=>e.kind==='conditional'))fail('Не выбран условный переход, а путь по умолчанию отсутствует: '+n.label);else selected=[edges[Math.floor(rng()*edges.length)]];}
    }
    let nextFrames=frames;
    if(joins.has(n.id)){
      const group={id:++nextGroup,join:joins.get(n.id),expected:selected.length,arrived:0};
      c.groups.add(group.id);nextFrames=[...frames,group];
    }
    c.tokens+=selected.length-1;
    for(const e of selected)schedule(now,()=>enter(c,map.get(e.to),nextFrames,e.from));
  }
  function applyAssignments(c,n,rows){
    if(!rows?.length)return;
    const vars=c.scopes.get(n.scope);
    for(const a of rows){const v=a.op==='add'?vars[a.variable]+a.value:a.value;vars[a.variable]=scalar(v,'simulation.operations.'+n.sourceNodeId+'.assignments');}
  }
  function enter(c,n,frames,from){
    if(++c.visits>50000)fail('Зацикленный экземпляр процесса: '+c.id);
    if(parallel(n)&&incoming.get(n.id).length>1){
      const f=frames.at(-1);
      if(!f||f.join!==n.id)fail('Несогласованный шлюз объединения: '+n.label);
      f.arrived++;if(f.arrived<f.expected){c.tokens--;return;}c.groups.delete(f.id);frames=frames.slice(0,-1);
    }
    if(n.dependencyMode&&incoming.get(n.id).length>1){
      const arrived=c.dependencies.get(n.id)??new Set();arrived.add(from);c.dependencies.set(n.id,arrived);
      if(arrived.size<new Set(incoming.get(n.id).map(e=>e.from)).size){c.tokens--;return;}c.dependencies.delete(n.id);
    }
    if(n.initScope){
      if(c.scopes.has(n.initScope.id))fail('Повторный одновременный вызов подпроцесса с локальными переменными: '+n.label);
      c.scopes.set(n.initScope.id,Object.assign(Object.create(null),n.initScope.variables));
    }
    if(n.endScope)c.scopes.delete(n.endScope);
    if(!operationTypes.has(n.type)){applyAssignments(c,n,n.assignments);route(c,n,frames);return;}
    const op=own(cfg.operations,n.id)?cfg.operations[n.id]:{duration:{type:'constant',value:0},delay:{type:'constant',value:0},cost:0,priority:0,resources:{}};
    const s=byOp.get(n.id),segment={instance:c.id,nodeId:n.id,diagramId:n.diagramId,sourceNodeId:n.sourceNodeId,rootNodeId:n.rootNodeId,operation:n.label||n.id,queuedAt:now,startedAt:null,finishedAt:null,plannedEnd:null,delay:0,resourceIds:Object.keys(op.resources)};
    if(segments.length<25000)segments.push(segment);
    pending.push({segment,c,n,frames,op,s,at:now,lastAt:now,reason:null,waitTotals:{work:0,material:0,calendar:0},blockedIds:[],resourceWaits:new Map(),seq:waitingSeq++});log(c,n,'В очереди');requestDrain();
  }
  function drain(){
    if(!pending.length)return;
    let wake=Infinity;
    function waitFor(w,workCal,reason,ids=[]){
      const elapsed=now-w.lastAt,working=workCal.working(w.lastAt,now);
      if(w.reason==='work'||w.reason==='material'){
        w.waitTotals[w.reason]+=working;w.waitTotals.calendar+=Math.max(0,elapsed-working);
        for(const id of w.blockedIds)w.resourceWaits.set(id,(w.resourceWaits.get(id)??0)+working);
      }else if(w.reason==='calendar')w.waitTotals.calendar+=elapsed;
      w.reason=reason;w.lastAt=now;w.blockedIds=ids;
    }
    pending.sort((a,b)=>b.op.priority-a.op.priority||a.seq-b.seq);
    for(let i=0;i<pending.length;){
      const w=pending[i],req=Object.entries(w.op.resources).map(([id,count])=>[resources.get(id),count]),workCal=operationCalendar.get(w.n.id)??cal;
      const next=workCal.next(now);if(next>now+EPS){waitFor(w,workCal,'calendar');wake=Math.min(wake,next);i++;continue;}
      const shortage=req.filter(([r,a])=>r.type==='work'?r.busy+a>r.capacity:r.type==='material'?r.remaining+EPS<a:false);
      if(shortage.length){waitFor(w,workCal,shortage.some(([r])=>r.type==='material')?'material':'work',shortage.filter(([r])=>r.type==='work').map(([r])=>r.id));i++;continue;}
      waitFor(w,workCal,null);
      pending.splice(i,1);const {c,n,frames,op,s,at}=w;
      const duration=Math.max(0,round(sample(op.duration,rng))),delay=Math.max(0,round(sample(op.delay,rng)));
      const begin=now,end=workCal.finish(begin,duration);let charge=op.cost;
      w.segment.startedAt=begin;w.segment.plannedEnd=end;w.segment.delay=delay;
      for(const [r,a] of req){
        const prev=c.resTotals.get(r.id)??{used:0,cost:0};
        if(r.type==='work'){r.busy+=a;r.peak=Math.max(r.peak,r.busy);const occupied=workCal.working(begin,Math.min(end,cfg.horizon))*a;r.used+=occupied;const v=occupied*r.cost/60;r.charged+=v;charge+=v;prev.used+=occupied;prev.cost+=v;}
        else if(r.type==='material'){r.remaining-=a;r.used+=a;r.charged+=a*r.cost;charge+=a*r.cost;prev.used+=a;prev.cost+=a*r.cost;}
        else{r.used+=a;r.charged+=a*r.cost;charge+=a*r.cost;prev.used+=a;prev.cost+=a*r.cost;}
        c.resTotals.set(r.id,prev);
      }
      c.cost+=charge;
      const taskRecord=c.opTotals.get(n.id)??{count:0,duration:0,waiting:0,tech:0,work:0,material:0,calendar:0,cost:0};
      taskRecord.count++;taskRecord.duration+=duration;taskRecord.waiting+=begin-at;taskRecord.tech+=delay;taskRecord.work+=w.waitTotals.work;taskRecord.material+=w.waitTotals.material;taskRecord.calendar+=w.waitTotals.calendar;taskRecord.cost+=charge;
      c.opTotals.set(n.id,taskRecord);
      s.started++;observe(s.waiting,begin-at);
      observe(s.resourceWaiting,w.waitTotals.work);observe(s.materialWaiting,w.waitTotals.material);observe(s.calendarWaiting,w.waitTotals.calendar);
      for(const [r] of req)if(r.type==='work'){const waited=w.resourceWaits.get(r.id)??0;if(waited>0)observe(r.wait,waited);}log(c,n,'Выполняется');
      schedule(end,()=>{
        for(const [r,a] of req)if(r.type==='work')r.busy-=a;
        for(const [id,a] of Object.entries(op.outputs??{})){
          const r=resources.get(id);r.produced+=a;
          if(r.type==='material')r.remaining+=a;
          else if(r.type==='product')r.productionCost+=charge*(op.costShares?.[id]??0)/100;
        }
        applyAssignments(c,n,op.assignments);w.segment.finishedAt=now;observe(s.duration,duration);observe(s.technicalWaiting,delay);observe(s.cost,charge);s.completed++;log(c,n,'Выполнено');
        schedule(now+delay,()=>route(c,n,frames));requestDrain();
      });
    }
    const lengths=new Map();for(const w of pending)lengths.set(w.n.id,(lengths.get(w.n.id)??0)+1);
    for(const [id,count] of lengths){const s=byOp.get(id);s.peakQueue=Math.max(s.peakQueue,count);}
    const queues=new Map();for(const w of pending)for(const id of w.blockedIds)queues.set(id,(queues.get(id)??0)+1);
    for(const r of resources.values())if(r.type==='work'){r.queueArea+=(now-r.queueAt)*r.queueCount;r.queueAt=now;r.queueCount=queues.get(r.id)??0;r.maxQueue=Math.max(r.maxQueue,r.queueCount);}
    if(wake<Infinity&&(queueWake<0||wake<queueWake)){queueWake=wake;schedule(wake,()=>{if(queueWake===wake)queueWake=-1;requestDrain();});}
  }
  function createCase(startNodes,t){
    const c={scopes:new Map([['root',Object.assign(Object.create(null),rootCfg.variables)]]),id:++nextCase,started:t,finished:null,tokens:startNodes.length,visits:0,cost:0,done:false,dependencies:new Map(),groups:new Set(),opTotals:new Map(),resTotals:new Map()};cases.push(c);
    for(const n of startNodes) schedule(t,()=>enter(c,n,[],null));
  }
  function stream(startNodes,settings){
    let t=0;for(let i=0;i<settings.instances&&t<=cfg.horizon;i++){
      const time=t;arrivals.push({t:time,nodes:startNodes});t+=Math.max(cfg.step,round(sample(settings.arrival,rng)));
    }
  }
  if(diagram.notation==='idef0')stream(starts,cfg);
  else for(const n of starts)stream([n],own(cfg.events,n.id)?cfg.events[n.id]:cfg);
  if(arrivals.length>10000)fail('Не более 10 000 экземпляров за запуск.');
  arrivals.sort((a,b)=>a.t-b.t);for(const a of arrivals)schedule(a.t,()=>createCase(a.nodes,a.t));
  while(q.a.length){const e=q.pop();now=e.t;if(++steps>maxEvents){limit=true;break;}e.fn();}
  if(limit)fail('Достигнут лимит событий. Уменьшите период или устраните циклы.');
  for(const w of pending)w.s.blocked++;
  const working=cal.working(0,cfg.horizon);
  const completedOps=new Map(),completedResources=new Map();
  for(const c of cases.filter(c=>c.done)){
    for(const [id,x] of c.opTotals){const prev=completedOps.get(id)??{count:0,duration:0,waiting:0,tech:0,work:0,material:0,calendar:0,cost:0};for(const k of Object.keys(prev))prev[k]+=x[k];completedOps.set(id,prev);}
    for(const [id,x] of c.resTotals){const prev=completedResources.get(id)??{used:0,cost:0};prev.used+=x.used;prev.cost+=x.cost;completedResources.set(id,prev);}
  }
  const average=x=>completed?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,v/completed])):null;
  const hist=(values,width)=>{const bins=new Map();for(const v of values){const n=Math.floor(v/width);bins.set(n,(bins.get(n)??0)+1);}return [...bins].sort((a,b)=>a[0]-b[0]).map(([n,count])=>({from:n*width,to:(n+1)*width,count}));};
  return {settings:rootCfg,playbackDiagram:{id:diagram.id,title:diagram.title,notation:diagram.notation,nodes:diagram.nodes,edges:diagram.edges,...(diagram.parent?{parent:diagram.parent}:{}),...(diagram.code?{code:diagram.code}:{}),...(diagram.rootCode!==undefined?{rootCode:diagram.rootCode}:{}),...(diagram.frameOrigin?{frameOrigin:diagram.frameOrigin}:{}),...(diagram.frameSize?{frameSize:diagram.frameSize}:{})},executionResources:cfg.resources,warnings,histograms:{time:hist(cases.filter(c=>c.done).map(c=>c.finished-c.started),cfg.timeBin),cost:hist(cases.filter(c=>c.done).map(c=>c.cost),cfg.costBin)},started:cases.length,completed,unfinished:cases.length-completed,blocked:pending.length,cycle:summary(cycle),cost:summary(cost),totalCost:cases.reduce((a,c)=>a+c.cost,0),
    operations:[...byOp.values()].map(s=>({...s,perCompletedCase:average(completedOps.get(s.id)??{count:0,duration:0,waiting:0,tech:0,work:0,material:0,calendar:0,cost:0}),duration:summary(s.duration),waiting:summary(s.waiting),resourceWaiting:summary(s.resourceWaiting),materialWaiting:summary(s.materialWaiting),calendarWaiting:summary(s.calendarWaiting),technicalWaiting:summary(s.technicalWaiting),cost:summary(s.cost)})),
    resources:[...resources.values()].map(r=>{
      const c=r.calendar?intersect([cfg.calendar,r.calendar]):cfg.calendar,available=c.days.length&&c.end>c.start?calendar(c,cfg.startDate).working(0,cfg.horizon):0;
      const availability=r.type==='work'?available*r.capacity:null;
      return {name:r.name,id:r.id,type:r.type,...(r.objectId?{objectId:r.objectId}:{}),perCompletedCase:average(completedResources.get(r.id)??{used:0,cost:0}),used:r.used,produced:r.produced,productionCost:r.productionCost,cost:r.charged,rate:r.cost,unit:r.unit??null,availability,peak:r.peak,remaining:r.remaining??null,capacity:r.capacity??null,utilization:availability?r.used/availability*100:null,queue:r.type==='work'?{meanLength:(r.queueArea+(cfg.horizon-r.queueAt)*r.queueCount)/cfg.horizon,maxLength:r.maxQueue,unfinished:r.queueCount,wait:summary(r.wait)}:null};
    }),
    instances:cases.map(c=>({id:c.id,started:c.started,finished:c.finished,duration:c.done?c.finished-c.started:null,cost:c.cost,...(Object.keys(rootCfg.variables).length?{variables:{...c.scopes.get('root')}}:{}),status:c.done?'Завершён':'Не завершён'})),segments,segmentsTruncated:segments.length>=25000,chronology,chronologyTruncated:chronology.length>=25000};
}
