import {types,edgeKinds,epcRoleKinds,idefPage} from './model.mjs';
import {bpmnActivities,bpmnEvents,bpmnGateways,bpmnSequences,bpmnContainers,functionalShapes,epcFlowShapes,orgShapes,eventKinds} from './notation-options.mjs';

const uniq=a=>[...new Set(a.filter(x=>typeof x==='string'&&x.length))];
const label=n=>n?.label?.trim()||n?.id||'без названия';
const inside=(a,b)=>a.x>=b.x&&a.y>=b.y&&a.x+a.w<=b.x+b.w&&a.y+a.h<=b.y+b.h;
const overlaps=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
const gateway=t=>bpmnGateways.has(t)||['xor','and','or'].includes(t);
const xor=t=>['exclusive','xor'].includes(t)||/exclusiveGateway/i.test(t??'');
const flowStart=t=>t==='start'||/^startEvent/i.test(t??'')||/^start[A-Z_-]/.test(t??'');
const flowEnd=t=>t==='end'||/^endEvent/i.test(t??'')||/^end[A-Z_-]/.test(t??'');
const epcEvent=t=>t==='event'||/^event[A-Z_-]/.test(t??'');
const epcBoundary=n=>epcEvent(n.type)||n.type==='process'&&Boolean(n.processId)||/processInterface|interface|processLink/i.test(n.type??'');
const activity=t=>['activity','task','subprocess','function','process'].includes(t)||/task|subprocess|activity/i.test(t??'');
const auxiliary=t=>bpmnContainers.has(t)||functionalShapes.has(t)||['collapsedPool','role','risk','annotation','text','boundary'].includes(t);
const catchKinds=new Set(['message','timer','conditional','signal','multiple','parallelMultiple','link']);
const throwKinds=new Set(['none','message','signal','multiple','escalation','link','compensation']);
const startKinds=new Set(['none','message','timer','conditional','signal','multiple','parallelMultiple','error','escalation','compensation']);
const endKinds=new Set(['none','message','signal','multiple','error','escalation','compensation','terminate','cancel']);
const boundaryKinds=new Set(['message','timer','conditional','signal','multiple','parallelMultiple','error','escalation','compensation','cancel']);
const actorsNeedConnection=n=>!['orgGroup','orgRole','externalUnit'].includes(n.type);
const allowedEventKind=n=>n.type==='start'?startKinds.has(n.eventKind):n.type==='end'?endKinds.has(n.eventKind):n.type==='boundaryEvent'?boundaryKinds.has(n.eventKind):(n.eventDirection==='throw'?throwKinds:catchKinds).has(n.eventKind)||n.eventKind==='none';
const eventBasedTarget=n=>n?.type==='task'&&n.taskKind==='receive'||n?.type==='intermediate'&&n.eventDirection!=='throw'&&['message','timer','conditional','signal','multiple','parallelMultiple'].includes(n.eventKind);

function graph(nodes,edges){
 const map=new Map(nodes.map(n=>[n.id,n])), valid=edges.filter(e=>map.has(e.from)&&map.has(e.to));
 const incoming=new Map(nodes.map(n=>[n.id,[]])),outgoing=new Map(nodes.map(n=>[n.id,[]]));
 for(const e of valid){incoming.get(e.to).push(e);outgoing.get(e.from).push(e);}
 const walk=(roots,reverse=false)=>{
  const visited=new Set(),queue=roots.map(n=>typeof n==='string'?n:n.id);
  for(let i=0;i<queue.length;i++){
   const id=queue[i];if(visited.has(id)||!map.has(id))continue;
   visited.add(id);for(const e of (reverse?incoming:outgoing).get(id))queue.push(reverse?e.from:e.to);
  }
  return visited;
 };
 return {nodes,edges:valid,map,incoming,outgoing,walk};
}
function cycles(g){
 const index=new Map(),low=new Map(),stack=[],onStack=new Set(),result=[];let i=0;
 function visit(id){
  index.set(id,i);low.set(id,i++);stack.push(id);onStack.add(id);
  for(const e of g.outgoing.get(id)){
   const t=e.to;if(!index.has(t)){visit(t);low.set(id,Math.min(low.get(id),low.get(t)));}
   else if(onStack.has(t))low.set(id,Math.min(low.get(id),index.get(t)));
  }
  if(index.get(id)===low.get(id)){
   const group=[];let n;do{n=stack.pop();onStack.delete(n);group.push(n);}while(n!==id);
   if(group.length>1||g.outgoing.get(id).some(e=>e.to===id))result.push(group);
  }
 }
 for(const n of g.nodes)if(!index.has(n.id))visit(n.id);
 return result;
}
const ruleTitles={
 empty:'Пустая диаграмма',duplicateId:'Повтор идентификатора',unknownType:'Неизвестный тип',missingEnd:'Связь без конца',unknownEdge:'Неизвестный тип связи',unnamed:'Нет названия',duplicateEdge:'Повтор связи',
 boundaryAttachment:'Привязка граничного события',boundaryIncoming:'Поток граничного события',eventTrigger:'Тип события',defaultFlow:'Поток по умолчанию',conditionalFlow:'Условный поток',eventBasedTarget:'Шлюз по событиям',orgRelation:'Связь оргструктуры',vadRelation:'Связь VAD',
 noStart:'Начало процесса',noEnd:'Завершение процесса',startIncoming:'Связь начального события',endOutgoing:'Связь конечного события',sequenceEndpoint:'Поток управления',unreachable:'Достижимость от начала',deadEnd:'Путь к завершению',
 gatewayDegree:'Логический оператор',implicitBranch:'Неявное ветвление',implicitMerge:'Неявное слияние',epcAlternation:'Чередование EPC',epcEndpoint:'Начало и конец EPC',epcRole:'Связь исполнителя',epcData:'Вспомогательный объект',
 xorProbability:'Вероятности XOR',branchProbability:'Вероятность перехода',orJoin:'Синхронизация ветвей',lanePlacement:'Размещение в дорожке',
 orgCycle:'Цикл подчинения',orgParents:'Несколько руководителей',orgRoots:'Вершины оргструктуры',orgIsolated:'Изолированный субъект',
 idefContext:'Контекстный лист',idefCount:'Число функций',idefCode:'Номер функции',idefArrowName:'Название стрелки',idefArrowEnd:'Концы стрелки',idefSide:'Сторона стрелки',idefOutput:'Результат функции',idefControl:'Управление функции',idefMechanism:'Механизм функции',idefParent:'Родительский лист',idefBalance:'Баланс ICOM',idefCycle:'Обратная зависимость IDEF0',
 vadContainment:'Размещение функции VAD',vadEmpty:'Пустая группа VAD',processReference:'Связанный процесс',reportReference:'Ссылка в данных отчёта',simulationOp:'Настройки операции',simulationResource:'Ресурс имитации',simulationRef:'Привязка параметров',simulationTime:'Время операции'
};
// Non-destructive, notation-aware diagnostics, intentionally distinct from JSON validation.
// Model schema remains the authority for supported element types.
export function validateModel(diagram,{diagrams}={}){
 const d=diagram??{},nodes=Array.isArray(d.nodes)?d.nodes.filter(n=>n&&typeof n==='object'):[],edges=Array.isArray(d.edges)?d.edges.filter(e=>e&&typeof e==='object'):[];
 const byId=new Map(nodes.filter(n=>n.id).map(n=>[n.id,n])),issues=[],seen=new Set(),sig=new Map();
 function add(rule,severity,message,suggestion,nodeIds=[],edgeIds=[]){
  nodeIds=uniq(nodeIds);edgeIds=uniq(edgeIds);
  const key=JSON.stringify([rule,nodeIds,edgeIds,message]);if(seen.has(key))return;seen.add(key);
  issues.push({id:'issue-'+issues.length,rule,title:ruleTitles[rule]??rule,severity,message,suggestion,nodeIds,edgeIds});
 }
 function node(rule,severity,n,message,suggestion,es=[]){add(rule,severity,`«${label(n)}»: ${message}`,suggestion,[n.id],es.map(e=>e.id));}
 function edge(rule,severity,e,message,suggestion){add(rule,severity,`${e.label?.trim()?'«'+e.label.trim()+'»':label(byId.get(e.from))+' → '+label(byId.get(e.to))}: ${message}`,suggestion,[e.from,e.to].filter(id=>byId.has(id)),[e.id]);}
 const known=types[d.notation]?.shapes??{},kinds=edgeKinds[d.notation]??{};
 if(!nodes.length)add('empty','warning','На диаграмме нет элементов.','Создайте фигуры, соответствующие цели диаграммы.');
 const ids=new Map();
 for(const [kind,items] of [['node',nodes],['edge',edges]])for(const item of items){
  if(typeof item.id!=='string'||!item.id.trim()){add('duplicateId','error','У элемента отсутствует идентификатор.','В JSON задайте уникальный непустой id.');continue;}
  if(ids.has(item.id))add('duplicateId','error',`Идентификатор «${item.id}» используется несколько раз.`,'Назначьте уникальные ID и обновите ссылки.',kind==='node'||ids.get(item.id)==='node'?[item.id]:[],kind==='edge'||ids.get(item.id)==='edge'?[item.id]:[]);
  else ids.set(item.id,kind);
 }
 for(const n of nodes){
  if(!Object.hasOwn(known,n.type))node('unknownType','error',n,`тип «${n.type}» не поддерживается выбранной нотацией.`,'Выберите допустимый тип из палитры.');
  if(!String(n.label??'').trim()&&!gateway(n.type)&&!bpmnEvents.has(n.type)&&!flowStart(n.type)&&!flowEnd(n.type)&&n.type!=='boundary'&&n.type!=='text')
   node('unnamed','info',n,'нет названия.','Заполните название в свойствах, если фигура обозначает конкретный объект.');
 }
 for(const e of edges){
  const validEnd=(id,field)=>byId.has(id)||(d.notation==='idef0'&&id===null&&e[field]&&(e[field].frame||Number.isFinite(e[field].x)&&Number.isFinite(e[field].y)));
  if(!validEnd(e.from,'fromFree')||!validEnd(e.to,'toFree'))edge('missingEnd','error',e,'нет существующего источника или получателя.','Подсоедините оба конца стрелки к допустимым фигурам или границам IDEF0.');
  if(!Object.hasOwn(kinds,e.kind))edge('unknownEdge','error',e,`тип связи «${e.kind}» недопустим для данной нотации.`,'Выберите тип связи, доступный в свойствах.');
  const sigKey=JSON.stringify([e.from,e.to,e.kind,e.label??'',e.fromFree,e.toFree,e.fromPort,e.toPort]);
  if(sig.has(sigKey))add('duplicateEdge','warning','Найдены одинаковые связи между одними объектами.','Проверьте, не создан ли один поток дважды.',[e.from,e.to].filter(id=>byId.has(id)),[sig.get(sigKey).id,e.id]);
  else sig.set(sigKey,e);
 }
 if(['bpmn','epc'].includes(d.notation)){
  const bpmn=d.notation==='bpmn',sequence=edges.filter(e=>bpmn?bpmnSequences.has(e.kind):e.kind==='sequence');
  const flowNodes=nodes.filter(n=>bpmn?bpmnActivities.has(n.type)||bpmnEvents.has(n.type)||bpmnGateways.has(n.type):epcFlowShapes.has(n.type));
  const g=graph(flowNodes,sequence);
  for(const e of sequence)if(!g.map.has(e.from)||!g.map.has(e.to))edge('sequenceEndpoint','error',e,'поток управления должен соединять управляющие элементы.','Используйте поток управления между событиями, работами и шлюзами; для данных применяйте ассоциацию.');
  const starts=g.nodes.filter(n=>bpmn?flowStart(n.type):epcBoundary(n)&&!g.incoming.get(n.id).length),ends=g.nodes.filter(n=>bpmn?flowEnd(n.type):epcBoundary(n)&&!g.outgoing.get(n.id).length);
  if(flowNodes.length&&!starts.length)add('noStart','error','Не найдено начальное событие.','Добавьте начальное событие и соедините его с выполняемым процессом.');
  if(flowNodes.length&&!ends.length)add('noEnd','error','Не найдено конечное событие.','Добавьте конечное событие, обозначающее результат выполнения процесса.');
  // A boundary event becomes reachable only when its attached activity is reachable.
  // These synthetic links are used for traversal, never gateway degrees or edge diagnostics.
  const attachmentEdges=bpmn?flowNodes.filter(n=>n.type==='boundaryEvent'&&bpmnActivities.has(byId.get(n.attachedTo)?.type))
   .map(n=>({from:n.attachedTo,to:n.id})):[],
   reachGraph=graph(flowNodes,[...sequence,...attachmentEdges]);
  const reached=reachGraph.walk(starts),back=reachGraph.walk(ends,true);

  for(const n of g.nodes){
   const ins=g.incoming.get(n.id),outs=g.outgoing.get(n.id);
   if(starts.length&&!reached.has(n.id))node('unreachable','error',n,'элемент недостижим от начального события.','Свяжите его с достижимой частью процесса либо проверьте, нужен ли он на этом листе.');
   if(ends.length&&!back.has(n.id)&&!(bpmn&&n.type==='boundaryEvent'&&n.eventKind==='compensation'))node('deadEnd','error',n,'нет пути к конечному событию.','Добавьте корректный путь завершения; для цикла предусмотрите выход.');
   if(bpmn&&flowStart(n.type)&&ins.length)node('startIncoming','error',n,'начальное событие имеет входящий поток управления.','Уберите входящий sequence или замените событие промежуточным.',ins);
   if(bpmn&&flowEnd(n.type)&&outs.length)node('endOutgoing','error',n,'конечное событие имеет исходящий поток управления.','Завершите поток на событии или используйте промежуточное событие.',outs);
   if(bpmn){
    if(n.type==='boundaryEvent'){
     if(!bpmnActivities.has(byId.get(n.attachedTo)?.type))node('boundaryAttachment','error',n,'граничное событие не закреплено на задаче или подпроцессе.','Выберите задачу или подпроцесс в поле привязки.');
     if(ins.length)node('boundaryIncoming','error',n,'граничное событие не должно получать входящий поток управления.','Удалите входящие потоки: событие запускается при выполнении прикреплённой операции.',ins);
     if(n.eventKind===undefined)node('eventTrigger','warning',n,'не указан триггер граничного события.','Выберите тип триггера в свойствах события, например таймер или сообщение.');
     if(n.eventKind==='cancel'&&byId.get(n.attachedTo)?.subprocessKind!=='transaction')node('eventTrigger','error',n,'отмена допустима только на границе транзакции.','Привяжите событие к транзакционному подпроцессу или выберите другой тип события.');
    }
    if(bpmnEvents.has(n.type)&&n.eventKind&&(!Object.hasOwn(eventKinds,n.eventKind)||!allowedEventKind(n)))node('eventTrigger','error',n,'выбранный триггер несовместим с видом события.','Выберите допустимый тип события и направление: получение или отправка.');
    if(n.type==='boundaryEvent'&&n.interrupting===false&&['error','cancel'].includes(n.eventKind))node('eventTrigger','error',n,'ошибка и отмена должны прерывать прикреплённую операцию.','Включите прерывание события.');
    const defaults=outs.filter(e=>e.kind==='default');
    if(defaults.length>1)node('defaultFlow','error',n,'у элемента несколько исходящих потоков по умолчанию.','Оставьте один поток по умолчанию.',defaults);
    if(defaults.length&&!(bpmnActivities.has(n.type)||['exclusive','inclusive','complex'].includes(n.type)))node('defaultFlow','error',n,'для этого элемента нельзя задать поток по умолчанию.','Замените его обычным потоком или используйте соответствующий шлюз.',defaults);
    const conditionals=outs.filter(e=>e.kind==='conditional');
    if(conditionals.length&&!(bpmnActivities.has(n.type)||['exclusive','inclusive','complex'].includes(n.type)))node('conditionalFlow','error',n,'для этого элемента нельзя задать условный поток.','Замените его обычным потоком или используйте соответствующий шлюз.',conditionals);
    if(n.type==='eventBased'){
     if(outs.length<2)node('gatewayDegree','error',n,'шлюз по событиям должен выбирать между как минимум двумя событиями.','Добавьте второй путь ожидания.',outs);
     for(const e of outs)if(e.kind!=='sequence'||!eventBasedTarget(g.map.get(e.to)))edge('eventBasedTarget','error',e,'ветвь шлюза по событиям должна вести к промежуточному событию-получателю или задаче получения сообщения.','Используйте обычный поток к допустимому событию ожидания или задаче получения.');
    }
   }
   if(!bpmn&&(!ins.length||!outs.length)&&!epcBoundary(n))node('epcEndpoint','error',n,'начало и конец EPC должны быть событиями или связанными процессами.','Добавьте соответствующее событие и связь sequence.',[...ins,...outs]);
   if(gateway(n.type)){
    if(!ins.length||!outs.length)node('gatewayDegree','error',n,'оператор не имеет входящего или исходящего потока.','Добавьте входящие и исходящие sequence.',[...ins,...outs]);
    else if(ins.length===1&&outs.length===1)node('gatewayDegree','warning',n,'оператор не разделяет и не объединяет потоки.','Проверьте необходимость оператора; для прямой последовательности достаточно связи.',[...ins,...outs]);
    if(['parallel','and','inclusive','or'].includes(n.type)&&outs.length>1&&d.simulation){
     const reach=outs.map(e=>g.walk([e.to]));
     if(!g.nodes.some(j=>j.id!==n.id&&j.type===n.type&&g.incoming.get(j.id).length>1&&reach.every(s=>s.has(j.id))))
      node('orJoin','warning',n,'не найден общий парный оператор объединения для имитации.','Создайте согласованный шлюз объединения для всех ветвей или проверьте назначение модели.',outs);
    }
    if(xor(n.type)&&outs.length>1&&d.simulation){
     const p=d.simulation.probabilities??{},specified=outs.filter(e=>Object.hasOwn(p,e.id));
     if(specified.length&&specified.length!==outs.length)node('xorProbability','warning',n,'вероятности заданы не для всех исходящих ветвей.','Укажите вероятность каждой исходящей стрелки в процентах.',outs);
     else if(specified.length===outs.length&&Math.abs(specified.reduce((a,e)=>a+Number(p[e.id]),0)-100)>.001)node('xorProbability','error',n,'сумма вероятностей ветвей не равна 100%.','Распределите вероятности исходящих стрелок так, чтобы сумма составила 100%.',outs);
    }
   }else if(!bpmn&&outs.length>1)node('implicitBranch','warning',n,'несколько исходящих связей без логического оператора.','Укажите XOR, AND или OR, чтобы выбор ветвей был однозначным.',outs);
   else if(bpmn&&outs.length>1)node('implicitBranch','info',n,'разветвление выполняется без отдельного шлюза.','При необходимости имитации добавьте явный шлюз; BPMN допускает неявное разветвление, но логика должна быть ясной.',outs);
   if(!bpmn&&!gateway(n.type)&&ins.length>1)node('implicitMerge','warning',n,'несколько входящих связей без логического оператора.','Добавьте оператор объединения, если это альтернативные или параллельные ветви.',ins);
  }
  if(!bpmn){
   for(const e of g.edges){const a=g.map.get(e.from),b=g.map.get(e.to);if((epcEvent(a.type)&&epcEvent(b.type))||(activity(a.type)&&activity(b.type)))edge('epcAlternation','error',e,'два события или две функции связаны непосредственно.','Чередуйте события и функции, используя логические операторы при ветвлении.');}
   for(const e of edges.filter(e=>Object.hasOwn(epcRoleKinds,e.kind))){const a=byId.get(e.from),b=byId.get(e.to);if(a&&b&&!((a.type==='role'&&activity(b.type))||(b.type==='role'&&activity(a.type))))edge('epcRole','error',e,'назначение исполнителя не соединяет роль с функцией.','Выберите роль и выполняемую работу.');}
   for(const n of nodes.filter(n=>auxiliary(n.type)))if(!edges.some(e=>e.from===n.id||e.to===n.id))node('epcData','info',n,'вспомогательный объект не связан с процессом.','Свяжите документ, ресурс или роль с работой, если они относятся к процессу.');
  } else {
   const lanes=nodes.filter(n=>n.type==='lane');
   for(const n of g.nodes.filter(n=>activity(n.type))){
    if(n.report?.laneId&&!lanes.some(l=>l.id===n.report.laneId))node('lanePlacement','warning',n,'ссылка на дорожку недействительна.','Выберите существующую дорожку в свойствах отчёта.');
    else if(n.report?.laneId){const lane=lanes.find(l=>l.id===n.report.laneId);if(lane&&!inside(n,lane))node('lanePlacement','warning',n,'положение не соответствует указанной дорожке.','Переместите элемент на назначенную дорожку или исправьте laneId.');}
   }
  }
 }
 if(d.notation==='org'){
  const subjects=nodes.filter(n=>orgShapes.has(n.type)),administrative=subjects.filter(n=>!['orgRole','orgGroup','externalUnit'].includes(n.type)),g=graph(subjects,edges.filter(e=>e.kind==='hierarchy'));
  for(const e of edges){
   const a=byId.get(e.from),b=byId.get(e.to);if(!a||!b)continue;
   if(e.kind==='membership'&&!([a.type,b.type].includes('orgGroup')))edge('orgRelation','error',e,'вхождение должно соединять оргединицу с группой.','Выберите группу оргединиц либо другой тип связи.');
   if(e.kind==='assignment'&&!([a.type,b.type].includes('orgRole')))edge('orgRelation','error',e,'назначение должно соединять оргединицу с ролью.','Выберите роль либо другой тип связи.');
  }

  for(const group of cycles(g)){const members=new Set(group);add('orgCycle','error','Обнаружен цикл административного подчинения.','Измените направление или удалите одну из ошибочных связей подчинения; функциональные связи не считаются административными.',group,g.edges.filter(e=>members.has(e.from)&&members.has(e.to)).map(e=>e.id));}
  const roots=administrative.filter(n=>!g.incoming.get(n.id)?.length);
  if(administrative.length>1&&roots.length>1)add('orgRoots','info',`Несколько корневых субъектов: ${roots.length}.`,'Если это одна организация, уточните административное подчинение; для нескольких независимых организаций это допустимо.',roots.map(n=>n.id));
  for(const n of nodes){
   const ins=g.incoming.get(n.id)??[],outs=g.outgoing.get(n.id)??[];
   if(new Set(ins.map(e=>e.from)).size>1)node('orgParents','warning',n,'несколько административных руководителей.','Оставьте одного административного руководителя, а другие отношения задайте функциональными, если модель не предусматривает матричное подчинение.',ins);
   if(actorsNeedConnection(n)&&nodes.length>1&&!ins.length&&!outs.length&&!edges.some(e=>e.from===n.id||e.to===n.id))node('orgIsolated','warning',n,'не связан с оргструктурой.','Укажите административное либо функциональное отношение.');
  }
 }
 if(d.notation==='idef0'){
  const blocks=nodes.filter(n=>n.type==='activity'),page=idefPage(d),base=d.parent?.code??d.rootCode,context=base===undefined;
  if(context&&blocks.length!==1)add('idefContext','error',`Контекстный лист ${page} должен содержать один блок; сейчас ${blocks.length}.`,'Оставьте на контекстном листе один блок A0; разложите функцию на дочернем листе.',blocks.map(n=>n.id));
  if(!context&&(blocks.length<3||blocks.length>6))add('idefCount','warning',`На листе ${page} ${blocks.length} функций; обычно декомпозиция содержит 3–6.`,'Проверьте уровень детализации; при необходимости распределите функции по дочерним листам.',blocks.map(n=>n.id));
  const codes=new Map();
  for(const n of blocks){
   const prefix=base==='0'||base===undefined?'':base+'.';
   const valid=context?n.code==='0':typeof n.code==='string'&&n.code.startsWith(prefix)&&/^[1-9]\d*$/.test(n.code.slice(prefix.length));
   if(!valid)node('idefCode','error',n,'номер блока не соответствует листу.','На контекстном листе используйте 0; на дочернем — номер в иерархии родительского блока.');
   if(codes.has(n.code))add('idefCode','error',`Повтор номера функции «${n.code}».`,'Назначьте уникальные номера функциональных блоков.',[codes.get(n.code),n.id]);
   else codes.set(n.code,n.id);
   const inbound=edges.filter(e=>e.to===n.id),outbound=edges.filter(e=>e.from===n.id);
   if(!outbound.length)node('idefOutput','error',n,'не показан ни один выход функции.','Укажите результат, который выходит из правой стороны блока.');
   if(!inbound.some(e=>e.kind==='control'||e.toPort?.side==='top'))node('idefControl','warning',n,'не указано управление функцией.','Добавьте регламент, условие или управляющее воздействие сверху.');
   if(!inbound.some(e=>e.kind==='mechanism'||e.toPort?.side==='bottom'))node('idefMechanism','info',n,'не указан механизм выполнения.','Укажите исполнителя, систему или ресурс снизу, если это требуется уровнем модели.');
  }
  for(const e of edges){
   if(!String(e.label??'').trim())edge('idefArrowName','error',e,'нет названия стрелки.','Назовите объект, информацию, управление или механизм.');
   if(e.from===null&&e.to===null)edge('idefArrowEnd','warning',e,'стрелка не присоединена к функциональному блоку.','Подсоедините её к блоку или уточните назначение.');
   if(byId.get(e.from)?.type==='activity'&&e.fromPort&&e.fromPort.side!=='right')edge('idefSide','warning',e,'выход функции расположен не справа.','Перенесите источник стрелки на правую сторону блока.');
   const side={input:'left',control:'top',mechanism:'bottom'}[e.kind];
   if(byId.get(e.to)?.type==='activity'&&e.toPort&&side&&e.toPort.side!==side)edge('idefSide','warning',e,`стрелка «${kinds[e.kind]??e.kind}» входит не с предусмотренной стороны.`,`Выберите порт ${({left:'слева',top:'сверху',bottom:'снизу'})[side]}.`);
  }
  if(d.simulation){
   const g=graph(blocks,edges.filter(e=>['input','output'].includes(e.kind)));
   for(const group of cycles(g))add('idefCycle','warning','Цикл входов/выходов IDEF0 не поддерживается симулятором этого листа.','Для имитации используйте ациклическую модель или создайте отдельную диаграмму процесса. Сам IDEF0 может содержать обратную связь.',group,g.edges.filter(e=>group.includes(e.from)&&group.includes(e.to)).map(e=>e.id));
  }
  if(d.parent&&Array.isArray(diagrams)){
   const pd=diagrams.find(x=>x.id===d.parent.diagramId),pn=pd?.nodes?.find(x=>x.id===d.parent.nodeId);
   if(!pn)add('idefParent','error','Родительская функция не найдена.','Выберите существующую декомпозируемую функцию или проверьте ссылки parent.');
   else{
    const external=edges.filter(e=>(e.from===null||byId.get(e.from)?.type==='boundary')||(e.to===null||byId.get(e.to)?.type==='boundary'));
    for(const e of (pd.edges??[]).filter(e=>e.from===pn.id||e.to===pn.id)){
     const name=e.label?.trim().toLocaleLowerCase('ru');if(name&&!external.some(x=>x.label?.trim().toLocaleLowerCase('ru')===name))
      add('idefBalance','warning',`Родительская стрелка «${e.label}» не найдена на границе листа.`,'Проверьте баланс ICOM: добавьте соответствующую внешнюю стрелку или уточните ее название.');
    }
   }
  }
 }
 if(d.notation==='vad'){
  const groups=nodes.filter(n=>n.type==='vadGroup'),funcs=nodes.filter(n=>n.type==='vadFunction');
  for(const n of funcs){
   const containing=groups.filter(g=>inside(n,g)),partial=groups.filter(g=>overlaps(n,g)&&!inside(n,g));
   if(partial.length&&!containing.length)node('vadContainment','warning',n,'функция частично пересекает границу группы.','Переместите функцию целиком внутрь группы либо за её пределы.');
  }
  for(const e of edges.filter(e=>e.kind==='precedes')){
   const a=byId.get(e.from),b=byId.get(e.to);
   if(a&&b&&![a.type,b.type].every(t=>['vadFunction','vadGroup'].includes(t)))edge('vadRelation','error',e,'предшествование должно связывать функции или группы функций.','Для ресурса или документа используйте связь входа, выхода, использования или ассоциацию.');
  }
  for(const g of groups)if(!funcs.some(n=>inside(n,g)))node('vadEmpty','info',g,'группа не содержит функций.','Поместите в группу функции цепочки создания ценности, если она нужна.');
 }
 const workspace=Array.isArray(diagrams)?new Map(diagrams.map(x=>[x.id,x])):null;
 if(workspace&&d.id)workspace.set(d.id,d);
 for(const n of nodes)if(n.processId&&workspace&&!workspace.has(n.processId))node('processReference','warning',n,'связанная диаграмма не найдена.','Выберите существующую диаграмму процесса.');
 function checkReport(r,owner,kind){
  if(!r)return;
  const refs=['subject','document','manager'].flatMap(k=>r[k]&&typeof r[k]==='object'?[r[k]]:[]);
  for(const a of r.assignments??[])if(a?.subject)refs.push(a.subject);
  for(const a of r.assignments??[])if(a?.object)refs.push(a.object);
  for(const ref of refs){
   const local=!ref.diagramId||ref.diagramId===d.id;
   const bad=local?!byId.has(ref.nodeId):workspace?!workspace.get(ref.diagramId)?.nodes?.some(n=>n.id===ref.nodeId):false;
   if(bad)add('reportReference','warning',`Данные отчёта ссылаются на отсутствующий объект «${ref.nodeId}».`,'Выберите актуальный объект или очистите устаревшее назначение.',kind==='node'?[owner.id]:[],kind==='edge'?[owner.id]:[]);
  }
 }
 checkReport(d.report,d,'diagram');for(const n of nodes)checkReport(n.report,n,'node');for(const e of edges)checkReport(e.report,e,'edge');
 if(d.simulation&&['bpmn','epc','idef0'].includes(d.notation)){
  const s=d.simulation,res=new Map((s.resources??[]).map(r=>[r.id,r]));
  for(const [id,op] of Object.entries(s.operations??{})){
   const n=byId.get(id);
   if(!n||!activity(n.type)){add('simulationOp','warning',`Параметры имитации ссылаются на отсутствующую операцию «${id}».`,'Удалите устаревшие параметры или укажите правильный ID операции.',n?[id]:[]);continue;}
   for(const [rid,count] of Object.entries(op.resources??{})){
    const r=res.get(rid);
    if(!r||r.type==='product'||(r.type==='work'&&count>r.capacity))node('simulationResource','error',n,`недопустимая потребность в ресурсе «${rid}».`,'Проверьте существование ресурса, назначение и требуемое количество.');
   }
   for(const rid of Object.keys(op.outputs??{}))if(!res.has(rid)||!['material','product'].includes(res.get(rid).type))node('simulationResource','error',n,`недопустимый выпуск ресурса «${rid}».`,'Для выпуска используйте существующий material или product.');
   if(op.duration?.type==='constant'&&op.duration.value===0)node('simulationTime','warning',n,'задана нулевая длительность операции.','Проверьте, действительно ли операция мгновенная.');
  }
  for(const n of nodes.filter(n=>activity(n.type)))if(!Object.hasOwn(s.operations??{},n.id))node('simulationTime','warning',n,'длительность операции не задана.','Укажите время выполнения в параметрах имитации.');
  for(const id of Object.keys(s.events??{}))if(!byId.has(id))add('simulationRef','warning',`Параметры события «${id}» не привязаны к фигуре.`,'Исправьте ID события в настройках.');
  const edgeIds=new Set(edges.map(e=>e.id));
  for(const [id,p] of Object.entries(s.probabilities??{}))if(!edgeIds.has(id))add('simulationRef','warning',`Вероятность относится к отсутствующей связи «${id}».`,'Исправьте ID стрелки.');
   else if(!Number.isFinite(p)||p<0||p>100)add('branchProbability','error',`Для связи «${id}» недопустимая вероятность.`,'Укажите число от 0 до 100.',[],[id]);
 }
 const order={error:0,warning:1,info:2};return issues.sort((a,b)=>order[a.severity]-order[b.severity]);
}
export function validationSummary(issues){const count={error:0,warning:0,info:0};for(const i of issues)if(Object.hasOwn(count,i.severity))count[i.severity]++;return count;}
