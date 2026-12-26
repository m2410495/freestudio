// Notation-specific metadata and shape classifications used across model and editor.
export const taskKinds={abstract:'Абстрактная',user:'Пользовательская',service:'Сервисная',send:'Отправка сообщения',receive:'Получение сообщения',manual:'Ручное выполнение',businessRule:'Бизнес-правило',script:'Задача-сценарий'};
export const subprocessKinds={standard:'Обычный',event:'Событийный',transaction:'Транзакция',adHoc:'Ad-Hoc'};
export const loopKinds={none:'Без цикла',standard:'Стандартный цикл',parallel:'Многоэкземплярный параллельный',sequential:'Многоэкземплярный последовательный'};
export const eventKinds={none:'Неопределенное',message:'Сообщение',timer:'Таймер',conditional:'Условие',signal:'Сигнал',multiple:'Множественное',parallelMultiple:'Параллельное множественное',escalation:'Эскалация',error:'Ошибка',link:'Ссылка',compensation:'Компенсация',terminate:'Завершение',cancel:'Отмена'};
export const eventDirections={catch:'Обработчик (получение)',throw:'Инициатор (отправка)'};
export const dataKinds={none:'Объект данных',input:'Входные данные',output:'Выходные данные'};
export const epcOrgKinds={position:'Должность',department:'Подразделение',role:'Роль',external:'Внешняя оргединица',group:'Группа оргединиц'};
export const bpmnActivities=new Set(['task','subprocess']);
export const bpmnEvents=new Set(['start','intermediate','end','boundaryEvent']);
export const bpmnGateways=new Set(['exclusive','parallel','inclusive','complex','eventBased']);
export const bpmnSequences=new Set(['sequence','conditional','default']);
export const bpmnContainers=new Set(['pool','externalPool','lane']);
export const functionalShapes=new Set(['data','datastore','document','database','material','information','system','systemModule','systemFunction','term','objectGroup','other']);
export const orgShapes=new Set(['department','position','orgRole','externalUnit','orgGroup']);
export const epcFlowShapes=new Set(['event','function','process','interface','and','or','xor']);
export const epcObjectKinds={
  change:'изменяет',outputObject:'имеет на выходе',createOutput:'создает на выходе',archiveObject:'помещает в архив',distributeObject:'распределяет',readObject:'считывает',destroyObject:'уничтожает',
  providesInput:'предоставляет входные данные для',isInput:'является входом для',usedBy:'используется',uses:'использует',provides:'обеспечивает',enables:'устанавливает',
  develops:'отвечает за разработку',userOf:'является пользователем',access:'имеет доступ к',establishes:'активизирует',systemSupports:'поддерживает',systemPerforms:'выполняет',
  riskInfluence:'Влияние риска',riskControl:'Контрольная процедура риска'
};
export const bpmnRiskKinds={riskInfluence:epcObjectKinds.riskInfluence,riskControl:epcObjectKinds.riskControl};
export const isContainer=type=>bpmnContainers.has(type)||['vadGroup','orgGroup'].includes(type);
export const isSquareShape=type=>bpmnEvents.has(type)||bpmnGateways.has(type)||['xor','and','or'].includes(type);

// Optional marker fields preserve legacy JSON: unset fields are omitted, not synthesized.
export function normalizeNotationNode(notation,node,path,check,key){
  const n={},type=node.type;
  const enumValue=(name,values,allowed)=>{
    if(node[name]===undefined)return;check(allowed&&Object.hasOwn(values,node[name]),'Недопустимый параметр элемента.',path+'.'+name);n[name]=node[name];
  };
  const flag=(name,allowed)=>{
    if(node[name]===undefined)return;check(allowed&&typeof node[name]==='boolean','Ожидается логическое значение.',path+'.'+name);n[name]=node[name];
  };
  const bpmn=notation==='bpmn',event=bpmn&&bpmnEvents.has(type),activity=bpmn&&bpmnActivities.has(type);
  enumValue('taskKind',taskKinds,bpmn&&type==='task');
  enumValue('subprocessKind',subprocessKinds,bpmn&&type==='subprocess');
  enumValue('loopKind',loopKinds,activity);
  flag('compensation',activity);
  enumValue('eventKind',eventKinds,event);
  enumValue('eventDirection',eventDirections,event&&type==='intermediate');
  flag('interrupting',event&&(type==='boundaryEvent'||type==='start'));
  enumValue('dataKind',dataKinds,bpmn&&type==='data');
  enumValue('epcOrgKind',epcOrgKinds,notation==='epc'&&type==='role');
  if(node.attachedTo!==undefined){
    check(bpmn&&type==='boundaryEvent'&&key(node.attachedTo)&&node.attachedTo!==node.id,'Укажите ID задачи или подпроцесса для граничного события.',path+'.attachedTo');
    n.attachedTo=node.attachedTo;
    if(node.attachmentSide!==undefined){check(['left','right','top','bottom'].includes(node.attachmentSide),'Неизвестная сторона привязки.',path+'.attachmentSide');n.attachmentSide=node.attachmentSide;}
    if(node.attachmentT!==undefined){check(Number.isFinite(node.attachmentT)&&node.attachmentT>=0&&node.attachmentT<=1,'Привязка должна быть от 0 до 1.',path+'.attachmentT');n.attachmentT=node.attachmentT;}
  }
  return n;
}
const range=(x,min,max)=>Math.min(max,Math.max(min,x));
export function attachBoundaryEvent(diagram,node,hostId){
  if(node.type!=='boundaryEvent')return false;
  const host=diagram.nodes.find(n=>n.id===hostId&&bpmnActivities.has(n.type));
  if(!host){delete node.attachedTo;delete node.attachmentSide;delete node.attachmentT;return false;}
  const cx=node.x+node.w/2,cy=node.y+node.h/2;
  const choices=[['left',Math.abs(cx-host.x), (cy-host.y)/host.h],['right',Math.abs(cx-host.x-host.w),(cy-host.y)/host.h],['top',Math.abs(cy-host.y),(cx-host.x)/host.w],['bottom',Math.abs(cy-host.y-host.h),(cx-host.x)/host.w]];
  choices.sort((a,b)=>a[1]-b[1]);
  const [side,,t]=choices[0];
  node.attachedTo=host.id;node.attachmentSide=side;node.attachmentT=range(t,0,1);
  syncBoundaryEvents(diagram);return true;
}
export function syncBoundaryEvents(diagram){
  if(diagram.notation!=='bpmn')return;
  const byId=new Map(diagram.nodes.map(n=>[n.id,n]));
  for(const node of diagram.nodes.filter(n=>n.type==='boundaryEvent'&&n.attachedTo)){
    const host=byId.get(node.attachedTo);if(!host||!bpmnActivities.has(host.type))continue;
    const side=node.attachmentSide??'bottom',t=node.attachmentT??.5;
    const x=side==='left'?host.x:side==='right'?host.x+host.w:host.x+host.w*t;
    const y=side==='top'?host.y:side==='bottom'?host.y+host.h:host.y+host.h*t;
    node.x=range(x-node.w/2,-100000,100000);node.y=range(y-node.h/2,-100000,100000);
  }
}
export function normalizeNotationEdge(notation,edge,path,check){
  const fields={};
  for(const name of ['fromTunnel','toTunnel'])if(edge[name]!==undefined){
    check(notation==='idef0'&&typeof edge[name]==='boolean','Тоннель допустим только у стрелки IDEF0.',path+'.'+name);fields[name]=edge[name];
  }
  return fields;
}
