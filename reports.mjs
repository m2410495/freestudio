import { idefPage, processCode, processCaption } from './model.mjs';
import { reportCodes, responsibilityLabels } from './report-fields.mjs';
import { simulationGraph, gatewayTypes } from './simulation.mjs';
import {catalogIdentity} from './catalog.mjs';
import {bpmnSequences,epcObjectKinds} from './notation-options.mjs';

export const reportTypes = {
  description:{format:'docx',titles:{idef0:'Описание функции IDEF0',bpmn:'Описание процесса BPMN',epc:'Описание процесса EPC'}},
  children:{format:'docx',title:'Описание дочерних единиц деятельности'},
  descendants:{format:'docx',title:'Описание единицы деятельности и потомков'},
  sadt:{format:'docx',title:'Стрелки SADT'},
  check:{format:'docx',titles:{idef0:'Проверка правильности построения диаграммы SADT',bpmn:'Проверка правильности построения диаграммы BPMN',epc:'Проверка правильности построения диаграммы EPC'}},
  roleMatrix:{format:'xlsx',title:'Матрица ответственности единицы деятельности с ролями'},
  regulation:{format:'docx',titles:{idef0:'Регламент функции IDEF0',bpmn:'Регламент процесса BPMN',epc:'Регламент процесса EPC'}},
  documents:{format:'docx',title:'Документооборот единицы деятельности'},
  matrix:{format:'xlsx',title:'Матрица ответственности единицы деятельности'},
  department:{format:'docx',title:'Положение о подразделении'},
  position:{format:'docx',title:'Должностная инструкция'},
  subject:{format:'xlsx',title:'Матрица ответственности оргединицы'},
};
const activities = {
  idef0:['activity'], bpmn:['task','subprocess'], epc:['function','process'], org:[], vad:[],
};
const subjectTypes = ['department','position','orgRole','externalUnit','orgGroup','role','lane','pool','externalPool','collapsedPool','system','systemModule','systemFunction'];
const dataTypes = ['document','data','database','datastore','material','information','system','systemModule','systemFunction','term','objectGroup','other'];
export function availableReports(diagram) {
  if (diagram.notation === 'org') return ['department','position','subject'].filter(id =>
    diagram.nodes.some(n => id === 'subject' || n.type === id));
  if (!['idef0','bpmn','epc'].includes(diagram.notation)) return [];
  return ['description','documents','matrix','regulation','children','descendants','roleMatrix','check',...(diagram.notation === 'idef0' ? ['sadt'] : [])];
}
export function reportTitle(id, notation) {
  const entry = reportTypes[id];
  return entry.titles?.[notation] ?? entry.title;
}
export function reportTargets(diagram,id) {
  if (diagram.notation !== 'org') return [];
  return diagram.nodes.filter(n => id === 'subject' || n.type === id);
}

const field = (item,key) => item?.report?.[key] ?? '';
const lines = values => values.filter(Boolean).join('\n');
const caption = (d,n) => n ? processCaption(n.label,d.notation === 'idef0' && n.type === 'activity' ? 'A'+n.code : n.code) :
  processCaption(d.title,processCode(d));
const identity = (d,n) => d.id+'/'+(n?.id ?? '');
const roles = (entry,kind) => lines([...new Map(entry.roles.filter(a => a.kind === kind).map(a => [a.id,a.name])).values()]);

function processOrder(d) {
  if (d.notation === 'idef0') return d.nodes.filter(n => n.type === 'activity')
    .sort((a,b) => a.code.localeCompare(b.code,'ru',{numeric:true}));
  const index = new Map(d.nodes.map(n => [n.id,n]));
  const outgoing = new Map(), incoming = new Set();
  for (const e of d.edges) {
    if (!bpmnSequences.has(e.kind)) continue;
    if (!outgoing.has(e.from)) outgoing.set(e.from,[]);
    outgoing.get(e.from).push(e.to);
    incoming.add(e.to);
  }
  const visited = new Set(), ordered = [];
  for (const n of [...d.nodes.filter(n => !incoming.has(n.id)),...d.nodes]) {
    const queue = [n.id];
    for (let i=0; i<queue.length; i++) {
      const id = queue[i];
      if (visited.has(id)) continue;
      visited.add(id);
      const node = index.get(id);
      if (activities[d.notation].includes(node?.type)) ordered.push(node);
      for (const target of outgoing.get(id) ?? []) if (!visited.has(target)) queue.push(target);
    }
  }
  return ordered;
}

function normalize(diagrams) {
  const byId = new Map(diagrams.map(d => [d.id,d]));
  const nodes = new Map(diagrams.map(d => [d.id,new Map(d.nodes.map(n => [n.id,n]))]));
  const children = new Map(diagrams.filter(d => d.parent).map(d => [d.parent.diagramId+'/'+d.parent.nodeId,d]));
  const lookup = (d,ref) => {
    if (!ref) return null;
    const diagram = byId.get(ref.diagramId ?? d.id);
    const node = nodes.get(diagram?.id)?.get(ref.nodeId);
    return node ? {d:diagram,n:node} : null;
  };
  function canonical(d,n,kind) {
    const allowed = kind === 'subject' ? subjectTypes : [...dataTypes,'boundary','externalReference'];
    const visited = new Set();
    while (n && allowed.includes(n.type)) {
      const id = identity(d,n);
      if (visited.has(id)) return null;
      visited.add(id);
      const ref = n.report?.[kind];
      if (!ref) return {id:catalogIdentity(d,n),name:n.label,d,n};
      const next = lookup(d,ref);
      if (!next) return null;
      ({d,n} = next);
    }
    return null;
  }
  const entries = new Map();
  for (const d of diagrams) {
    const index = nodes.get(d.id);
    const root = {id:identity(d),d,n:null,name:caption(d),roles:[],flows:[]};
    entries.set(root.id,root);
    const ordered = processOrder(d);
    for (const n of ordered) {
      const entry = {id:identity(d,n),d,n,name:caption(d,n),roles:[],flows:[]};
      const target = byId.get(n.processId);
      if (target) entry.name = caption(target);
      entries.set(entry.id,entry);
    }
    function addRole(entry, subject, kind, code, object) {
      if (!entry || !subject) return;
      const abbreviation = code || reportCodes[kind] || responsibilityLabels[kind];
      if (!entry.roles.some(r => r.id === subject.id && r.kind === kind && r.code === abbreviation && r.object === object)) {
        entry.roles.push({...subject,kind,code:abbreviation,object});
      }
    }
    for (const entry of [root,...ordered.map(n => entries.get(identity(d,n)))]) {
      for (const a of (entry.n ?? d).report?.assignments ?? []) {
        const subject = lookup(d,a.subject);
        if (subject) {
          const object = lookup(d,a.object);
          addRole(entry,canonical(subject.d,subject.n,'subject'),a.kind,a.code,object ? identity(object.d,object.n) : undefined);
        }
      }
      if (entry.n?.report?.laneId) addRole(entry,canonical(d,index.get(entry.n.report.laneId),'subject'),'performs');
      else if (d.notation === 'bpmn' && entry.n && !entry.roles.some(r=>r.kind === 'performs')) {
        const n=entry.n,lanes=d.nodes.filter(l=>l.type==='lane'&&n.x>=l.x&&n.y>=l.y&&n.x+n.w<=l.x+l.w&&n.y+n.h<=l.y+l.h);
        if(lanes.length===1) addRole(entry,canonical(d,lanes[0],'subject'),'performs');
      }
    }
    for (const e of d.edges) {
      const a = index.get(e.from), b = index.get(e.to);
      const from = a && entries.get(identity(d,a)), to = b && entries.get(identity(d,b));
      if (d.notation === 'epc' && Object.hasOwn(responsibilityLabels,e.kind)) {
        const subject = from ? b : a;
        if (subjectTypes.includes(subject?.type)) addRole(from ?? to,canonical(d,subject,'subject'),e.kind);
        continue;
      }
      if(d.notation==='epc'&&['systemSupports','systemPerforms'].includes(e.kind)){const subject=from?b:a;addRole(from??to,canonical(d,subject,'subject'),e.kind==='systemPerforms'?'performs':'supports');}
      const explicit = lookup(d,e.report?.document);
      const object = [a,b].find(n => dataTypes.includes(n?.type) ||
        (['boundary','externalReference'].includes(n?.type) && (n.report?.document || n.report?.objectType)));
      const document = explicit ? canonical(explicit.d,explicit.n,'document') :
        !e.report?.document && object && (['data','document'].includes(object.type) || object.report?.document || field(object,'objectType').toLowerCase() === 'документ') ?
          canonical(d,object,'document') : null;
      const idef = d.notation === 'idef0' && e.kind !== 'mechanism';
      const dataFlow = e.kind === 'message' || ((['association','directionalAssociation'].includes(e.kind)||Object.hasOwn(epcObjectKinds,e.kind)) && (document || object));
      if (!idef && !dataFlow) continue;
      const transfer = (entry, direction, peer) => {
        const external = field(e,'external');
        const other = peer?.type === 'activity' || activities[d.notation].includes(peer?.type) ?
          caption(d,peer) : external || (peer && !object && ['boundary','externalReference','collapsedPool','externalPool'].includes(peer.type) ? peer.label : '');
        const flow = {id:identity(d,e),edge:e,entry,direction,other,document,
          objectType:field(document?.n ?? object,'objectType'),name:Object.hasOwn(epcObjectKinds,e.kind)?document?.name || object?.label || e.label || '':e.label || document?.name || object?.label || '',
          status:field(e,'status') || e.label,route:field(e,'route'),operation:field(e,'operation') ||
            (Object.hasOwn(epcObjectKinds,e.kind)?epcObjectKinds[e.kind]:direction === 'control' ? 'Управление' :
              e.kind === 'message' ? (direction === 'out' ? 'Передача' : 'Получение') : (direction === 'out' ? 'Выход' : 'Вход'))};
        entry.flows.push(flow);
        if (entry !== root && !(from && to)) root.flows.push(flow);
      };
      if (from) transfer(from,'out',b);
      if (to) {
        const direction = idef && e.kind === 'control' ? 'control' : 'in';
        transfer(to,direction,a);
      }
      if (idef && !from && !to && (!a || !b)) {
        transfer(root,e.kind === 'output' ? 'out' : e.kind === 'control' ? 'control' : 'in',
          e.kind === 'output' ? b : a);
      }
      if (d.notation === 'bpmn' && dataFlow && object && !from && !to) {
        transfer(root,a === object ? 'in' : 'out',null);
      }
    }
  }
  return {byId,children,entries,lookup};
}

function collect(model,d,depth) {
  const list = [], pictures = [], visited = new Set(), seenPictures = new Set();
  const addPicture = diagram => pictures.push(diagram);
  const root = model.entries.get(identity(d));
  const parent = d.parent && model.lookup(d,d.parent);
  const context = d.notation === 'idef0' && idefPage(d) === 'A-0' &&
    d.nodes.find(n => n.type === 'activity' && n.code === '0');
  if (parent) addPicture(parent.d);
  addPicture(d);
  seenPictures.add(d.id);
  if (parent) seenPictures.add(parent.d.id);
  const anchor = parent ? model.entries.get(identity(parent.d,parent.n)) :
    context ? model.entries.get(identity(d,context)) : root;
  const first = {...anchor,name:caption(d),code:processCode(d),label:d.title,roles:[...anchor.roles,...(anchor === root ? [] : root.roles)],
    props:{...anchor.n?.report,...d.report},flows:anchor.flows.length ? anchor.flows : root.flows};
  list.push(first);
  visited.add(anchor.id);
  function descend(diagram,level,parentName,parentId) {
    if (level > depth) return;
    for (const node of processOrder(diagram)) {
      const id = identity(diagram,node);
      const child = model.children.get(id) ?? model.byId.get(node.processId);
      const isAnchor = id === anchor.id;
      if (!visited.has(id)) {
        const entry = model.entries.get(id), linked = child && model.entries.get(identity(child));
        list.push({...entry,level,parentName,parentId,child:child && !seenPictures.has(child.id) ? child : null,code:child ? processCode(child) : diagram.notation === 'idef0' ? 'A'+node.code : node.code,
          label:child?.title ?? node.label,props:{...linked?.d.report,...node.report},
          roles:[...entry.roles,...(linked?.roles ?? [])]});
        visited.add(id);
      }
      if (child && !seenPictures.has(child.id)) {
        seenPictures.add(child.id);
        if (d.notation === 'idef0' || level < depth) addPicture(child);
        descend(child,isAnchor ? level : level+1,caption(child),isAnchor ? parentId : id);
      }
    }
  }
  descend(d,1,first.name,first.id);
  return {list,pictures};
}

const section = (heading,text) => text ? [{heading,text}] : [];
const table = (heading,headers,rows,widths) => ({heading,headers,rows,widths});
const names = (entry,direction) => lines(entry.flows.filter(f => f.direction === direction).map(f => f.name));

function description(d,list,pictures) {
  const [root,...children] = list;
  const idef = d.notation === 'idef0', unit = idef ? 'функции' : 'процесса';
  const performers = roles(root,'performs') || roles({roles:children.flatMap(c => c.roles)},'performs');
  const sections = [
    ...pictures.map((diagram,index) => ({diagram,heading:d.notation === 'epc' && !index ? 'Диаграмма ЕРС' : ''})),
    ...section('Владелец '+unit,roles(root,'owns')),
    ...section('Исполнители '+unit,performers && 'Оргединицы, выполняющие '+(idef ? 'функцию' : 'процесс')+':\n'+performers),
    ...section('Содержание '+unit,root.props.description),
    ...section('Начало '+unit,root.props.start),
    ...section(idef ? 'Результат выполнения' : 'Результат процесса',root.props.result),
    ...section('Требования к срокам',root.props.deadline),
  ];
  for (const [direction,heading,label,peer] of [
    ['in','Входы '+unit,'Вход','Поступает от'], ['out','Выходы '+unit,'Выход','Передается'],
    ...(idef ? [['control','Управление функции','Вход','Поступает от']] : []),
  ]) {
    const records = root.flows.filter(f => f.direction === direction);
    if (records.length) sections.push(table(heading,['№',label,'Объекты',peer],
      records.map((f,i) => [i+1,f.name,f.document?.name || f.objectType || '',f.other]),idef ? [3.5,24.26,25.98,46.26] : [5,32,31,32]));
  }
  if (children.length) sections.push(table(idef ? 'Описание подфункций' : 'Описание подпроцессов',
    ['№',idef ? 'Функция' : 'Процесс',...(idef ? ['Владелец'] : []),'Исполнители','Входы','Выходы'],
    children.map((c,i) => [i+1,c.name,...(idef ? [roles(c,'owns')] : []),roles(c,'performs'),names(c,'in'),names(c,'out')]),
    idef ? [4.32,14.82,11.10,12.06,32.42,25.28] : [3.66,14.56,14.56,33.06,34.16]));
  return sections;
}

const directionLabels = {in:'Вход',out:'Выход',control:'Управление',mechanism:'Механизм'};
function childFlows(list) {
  const rows = list.flatMap(entry => {
    const flows = entry.flows.slice().sort((a,b) =>
      Object.keys(directionLabels).indexOf(a.direction)-Object.keys(directionLabels).indexOf(b.direction));
    return flows.length ? flows.map(f => [entry.code,entry.label,directionLabels[f.direction],f.name]) :
      [[entry.code,entry.label,'','']];
  });
  return [{...table('', ['Код','Единица деятельности','Тип','Наименование сегмента стрелки (объекта EPC/BPMN)'],rows,[8,20,19,53]),
    headerGroups:[['Код',1],['Единица деятельности',1],['Сегменты стрелок (Связи)',2]],
    mergeColumns:[0,1,2], mergeGroup:(row,i) => JSON.stringify(row.slice(0,Math.max(i+1,2)))}];
}

function descendantSections(list,pictures) {
  const [root,...children] = list;
  const groups = new Map();
  for (const child of children) {
    if (!groups.has(child.parentId)) groups.set(child.parentId,[]);
    groups.get(child.parentId).push(child);
  }
  const occurrences = (entry,kind) => entry.flows.filter(f => kind === 'out' ? f.direction === 'out' : f.direction !== 'out');
  const objectName = f => f?.document?.name ?? '';
  const shown = new Set();
  return [root,...children.filter(c => c.child)].flatMap((entry,index) => {
    const diagram = index ? entry.child : pictures.find(d => d.parent?.diagramId === root.d.id &&
      d.parent.nodeId === root.n?.id) ?? pictures.find(d => caption(d) === root.name) ?? pictures[0];
    const nested = groups.get(entry.id) ?? [];
    const result = [];
    if (diagram && !shown.has(diagram.id)) {
      result.push({heading:index ? entry.name : '',diagram,newPage:index>0});
      shown.add(diagram.id);
    } else if (index) {
      result.push({heading:entry.name,newPage:true});
    }
    result.push(...section('Содержание деятельности',entry.props.description),
      ...section('Владелец единицы деятельности',roles(entry,'owns')),
      ...section('Исполнители единицы деятельности',roles(entry,'performs')));
    if (entry.flows.length) result.push(table('Входы и выходы',
      ['№','Тип','Название','Объекты',...(index ? ['Единица деятельности/Внешняя среда','Потребители/Поставщики'] : [])],
      entry.flows.map((f,i) => [i+1,directionLabels[f.direction],f.name,objectName(f),
        ...(index ? [f.other,field(f.edge,'external')] : [])]),
      index ? [4,10,26,20,23,17] : [5,15,40,40]));
    if (nested.length) {
      const rows = nested.flatMap((c,i) => {
        const input = occurrences(c,'in'), output = occurrences(c,'out');
        return Array.from({length:Math.max(input.length,output.length,1)},(_,j) => [i+1,c.name,roles(c,'owns'),roles(c,'performs'),
          directionLabels[input[j]?.direction] ?? '',input[j]?.name ?? '',objectName(input[j]),output[j]?.name ?? '',objectName(output[j])]);
      });
      result.push({...table('Дочерние единицы деятельности',
        ['№','Единица деятельности','Владелец','Исполнители','Тип','Название','Объекты','Название','Объекты'],
        rows,[4,18,11,11,7,14,10,14,11]),
        headerGroups:[['№',1],['Единица деятельности',1],['Владелец',1],['Исполнители',1],['Входы',3],['Выходы',2]],
        mergeColumns:[0,1,2,3],mergeGroup:row => row[0],
      });
    }
    return result;
  });
}

function sadtArrows(pictures) {
  const rows = [];
  for (const d of pictures.filter(d => d.notation === 'idef0')) {
    const nodes = new Map(d.nodes.map(n => [n.id,n]));
    for (const e of d.edges) {
      const from = nodes.get(e.from), to = nodes.get(e.to);
      const source = from?.type === 'activity' ? caption(d,from) : (e.kind !== 'output' && field(e,'external')) || from?.label || '';
      const destination = to?.type === 'activity' ? caption(d,to) : (e.kind === 'output' && field(e,'external')) || to?.label || '';
      const input = e.kind === 'output' && to?.type === 'activity' ? 'Вход' :
        directionLabels[e.kind === 'input' ? 'in' : e.kind] ?? '';
      rows.push([rows.length+1,e.label,source,from?.type === 'activity' ? 'Выход' : '',
        destination,e.kind !== 'output' || to?.type === 'activity' ? input : '']);
    }
  }
  return [{...table('', ['№','Наименование стрелки','Единица деятельности','Тип стрелки','Единица деятельности','Тип стрелки'],rows,[5,23,22,16,19,15]),
    headerGroups:[['№',1],['Наименование стрелки',1],['Исходит из',2],['Входит в',2]]}];
}

function checkSadt(d,list,pictures) {
  const sheets = pictures.filter(s => s.notation === 'idef0');
  const root = list[0];
  const activities = list.slice(1).filter(e => e.d.notation === 'idef0');
  const functions = [root,...activities];
  const studied = sheets.filter(s => s.id !== d.parent?.diagramId);
  const links = studied.flatMap(s => s.edges.map(e => ({s,e,caption:idefPage(s)+' — '+e.label})));
  const hasActivity = (s,id) => s.nodes.some(n => n.id === id && n.type === 'activity');
  const ownerGroups = entry => new Map(entry.roles.filter(a => a.kind === 'owns').map(a => [a.id,a]));
  const withoutArrow = (input,has) => functions.filter(entry => {
    const n = entry.n;
    return n && !entry.d.edges.some(e => e[input] === n.id && has(e));
  }).map(e => e.name);
  const rules = [
    ['На листе должно быть не более шести функций.',studied.flatMap(s => {
      const count = s.nodes.filter(n => n.type === 'activity').length;
      return count>6 ? [idefPage(s)+' — количество функций: '+count] : [];
    })],
    ['Для каждой единицы деятельности должен быть назначен владелец.',functions.filter(e => !roles(e,'owns')).map(e => e.name)],
    ['Если владельцев несколько, для каждого должен быть указан объект деятельности.',functions.filter(e =>
      ownerGroups(e).size > 1 && [...ownerGroups(e).values()].some(a => !a.object)).map(e => e.name)],
    ['Для каждой единицы деятельности должен быть назначен исполнитель.',functions.filter(e => !roles(e,'performs')).map(e => e.name)],
    ['Для каждого назначения оргединицы указывается тип связи.',[]],
    ['У каждой функции должна быть входящая сверху стрелка управления.',
      withoutArrow('to',e => e.kind === 'control' && (!e.toPort || e.toPort.side === 'top'))],
    ['У каждой функции должна быть стрелка, исходящая справа.',
      withoutArrow('from',e => !e.fromPort || e.fromPort.side === 'right')],
    ['Каждая стрелка должна иметь название.',links.filter(({e}) => !e.label.trim()).map(({s,e}) => idefPage(s)+' — '+e.id)],
    ['Стрелка должна быть присоединена к фигуре.',links.filter(({e}) => !e.from && !e.to).map(x => x.caption)],
    ['Для стрелки должны быть определены стороны передачи.',
      links.filter(({s,e}) => !field(e,'external') &&
        (!hasActivity(s,e.from) && !e.from && !e.fromFree?.frame ||
         !hasActivity(s,e.to) && !e.to && !e.toFree?.frame)).map(x => x.caption)],
    ['Для именованной стрелки должен быть указан объект.',
      links.filter(({s,e}) => !e.report?.document && !s.nodes.some(n =>
        (n.id === e.from || n.id === e.to) && (n.report?.document || n.report?.objectType))).map(x => x.caption)],
    ['Поток объектов при ветвлении должен сохраняться.',[], 'Топология ветвления стрелок в модели FreeStudio не задана.'],
  ];
  return rules.map(([text,issues,notice],i) => ({heading:'Правило '+(i+1),text,
    result:notice || (issues.length ? issues.join('\n') : 'Ошибок не обнаружено.'),issue:issues.length>0}));
}

function regulation(d,list,pictures) {
  const [root,...children] = list;
  const idef = d.notation === 'idef0', epc = d.notation === 'epc';
  const flows = (direction,label) => {
    const matching = root.flows.filter(f => f.direction === direction);
    return matching.length ? [table(label,['№','Объект / поток','Поставщик / получатель'],
      matching.map((f,i) => [i+1,f.name,f.other]),[5,52,43])] : [];
  };
  const namesByDocument = [...new Map(list.flatMap(a => a.flows).filter(f => f.document)
    .map(f => [f.document.id,f.document.name])).values()];
  const workTitle = epc ? '3. Описание функций процесса' : idef ?
    '4. Организация выполнения процесса' : '3. Организация выполнения процесса';
  const work = children.length ? [
    {heading:workTitle},
    ...children.flatMap((entry,i) => [
      {heading:(i+1)+'. '+entry.name,text:entry.props.description},
      ...section('Исполнители',roles(entry,'performs')),
      ...section('Начало выполнения',entry.props.start),
      ...section('Результат',entry.props.result),
      ...section('Требования к срокам',entry.props.deadline),
      ...section('Входы',names(entry,'in')),
      ...section('Выходы',names(entry,'out')),
    ]),
  ] : [];
  const activityIds = new Set([root,...children].flatMap(a => a.n ? [identity(a.d,a.n)] : []));
  const mechanisms = idef ? [...new Set(pictures.flatMap(sheet => sheet.edges.filter(e =>
    e.kind === 'mechanism' && (activityIds.has(sheet.id+'/'+e.to) || (!e.from && !e.to)))
    .map(e => e.label)))].filter(Boolean) : [];
  const appendices = [];
  if (root.props.metrics && idef) appendices.push(...section('5. Показатели процесса',root.props.metrics));
  if (root.props.deviations) appendices.push(...section('Управление отклонениями',root.props.deviations));
  if (root.props.terms) appendices.push(...section('Термины и сокращения',root.props.terms));
  return [
    {heading:'1. Общие положения'},
    ...section('Содержание деятельности',root.props.description),
    ...section('Цели процесса',root.props.goals),
    ...section('Владелец процесса',roles(root,'owns')),
    ...section('Исполнители процесса',roles(root,'performs')),
    ...section('Начало выполнения процесса',root.props.start),
    ...section('Результат процесса',root.props.result),
    ...section('Требования к срокам',root.props.deadline),
    ...(idef ? [] : [...flows('in','Входы процесса'),...flows('out','Выходы процесса')]),
    ...section('Документация процесса',lines(namesByDocument)),
    ...(epc ? section('Программное обеспечение, поддерживающее выполнение процесса',
      lines([...new Set(list.flatMap(a => a.roles).filter(a => a.n.type === 'system').map(a => a.name))])) : []),
    ...pictures.map((diagram,index) => ({diagram,heading:index ? diagram.title : '2. Диаграмма процесса'})),
    ...(idef && (root.flows.length || mechanisms.length) ? [
      {heading:'3. Взаимодействие с другими процессами и внешней средой'},
      ...flows('in','3.1. Взаимодействие по Входу'),...flows('out','3.2. Взаимодействие по Выходу'),
      ...flows('control','3.3. Управление процесса'),
      ...section('3.4. Механизмы процесса',lines(mechanisms)),
    ] : []),
    ...work,...appendices,
  ];
}

function documents(list) {
  const groups = new Map(), seen = new Set(), actual=new Map(list.map(e=>[e.id,e])), records=[];
  // Deduplicate root aliases while retaining the actual operation and its parent.
  for (const entry of list) {
    for (const f of entry.flows) {
      if (!f.document) continue;
      const key = f.id+'/'+f.entry.id+'/'+f.direction;
      if (seen.has(key)) continue;
      seen.add(key);
      const operation=actual.get(f.entry.id)??entry;
      records.push({f,operation,parent:operation.parentName??list[0].name});
    }
  }
  for(const record of records){
    const {f,operation,parent}=record;
    if(!groups.has(f.document.id))groups.set(f.document.id,{document:f.document,routes:new Map()});
    const group=groups.get(f.document.id);
    // A BS6 table belongs to a concrete process/route, not to an arbitrary document name.
    const routeKey=JSON.stringify([parent,f.route]);
    if(!group.routes.has(routeKey))group.routes.set(routeKey,{route:f.route,rows:[]});
    const peer=f.other||[...new Set(records.filter(r=>r.f.document.id===f.document.id&&r.operation.id!==operation.id&&
      (f.direction==='out'?r.f.direction!=='out':r.f.direction==='out')&&(!f.route||r.f.route===f.route)).map(r=>r.operation.name))].join('\n');
    const {rows}=group.routes.get(routeKey);
    rows.push(['1.',parent,operation.n && operation.id!==list[0].id?operation.name:'',
      roles(operation,'performs'),field(operation.n??operation.d,'deadline')||operation.props.deadline,
      f.operation,f.status,peer]);
  }
  return [...groups.values()].sort((a,b)=>a.document.name.localeCompare(b.document.name,'ru')).flatMap(({document,routes}) => [...routes.values()].map(({route,rows},i) => ({
    ...table(i===0?document.name:'',
      ['№','Единица деятельности','Дочерняя единица деятельности','Исполнитель','Требования к срокам',
        'Тип связи с документом','Статус документа (Название стрелки)','Предыдущая/Следующая единица деятельности'],
      rows,[3.62,10.72,16.42,16.54,12.78,10.42,11.92,17.58]),
    route,mergeRoute:true,
  })));
}
function matrix(list,groupRoles = false) {
  const columns = new Map(), legend = new Map(), rows = [];
  for (const entry of list) {
    const cells = new Map();
    for (const a of entry.roles) {
      columns.set(a.id,a.name);
      if (!cells.has(a.id)) cells.set(a.id,new Set());
      const role = groupRoles ? {owns:['В','Владелец'],performs:['И','Исполнитель']}[a.kind] ?? ['ПУ','Прочий участник'] : null;
      const [code,label] = role ?? [a.code,responsibilityLabels[a.kind]];
      cells.get(a.id).add(code);
      legend.set(code+'/'+label,[code,label]);
    }
    rows.push({name:'  '.repeat(Math.max(0,(entry.level ?? 0)-1))+entry.name,cells});
  }
  return {headers:[groupRoles ? 'Деятельность / Оргединица' : 'Процесс / Субъект',...columns.values()],
    rows:rows.map(r => [r.name,...[...columns.keys()].map(id => [...(r.cells.get(id) ?? [])].join('\n'))]),
    legend:[...legend.values()]};
}

function subjectMatrix(diagram,target,depth,model) {
  const org = new Map(diagram.nodes.map(n => [n.id,n]));
  const hierarchy = new Map();
  for (const e of diagram.edges.filter(e => e.kind === 'hierarchy')) {
    if (!hierarchy.has(e.from)) hierarchy.set(e.from,[]);
    hierarchy.get(e.from).push(e.to);
  }
  const seen = new Set(), subjects = [];
  function visit(id,level) {
    if (level > depth || seen.has(id)) return;
    seen.add(id);
    subjects.push({id:catalogIdentity(diagram,org.get(id)),name:'  '.repeat(level)+org.get(id).label});
    for (const child of hierarchy.get(id) ?? []) visit(child,level+1);
  }
  visit(target.id,0);
  const selected = new Set(subjects.map(s => s.id)), columns = [], legend = new Map();
  for (const entry of model.entries.values()) {
    const cells = new Map();
    for (const a of entry.roles) {
      if (!selected.has(a.id)) continue;
      if (!cells.has(a.id)) cells.set(a.id,new Set());
      cells.get(a.id).add(a.code);
      legend.set(a.code+'/'+a.kind,[a.code,responsibilityLabels[a.kind]]);
    }
    if (cells.size) columns.push({entry,cells});
  }
  return {headers:['Субъект / Процесс',...columns.map(c => c.entry.name)],
    rows:subjects.map(s => [s.name,...columns.map(c => [...(c.cells.get(s.id) ?? [])].join('\n'))]),
    legend:[...legend.values()]};
}

function departmentDiagram(d,n) {
  const members = new Set([n.id]), outgoing = new Map();
  for (const e of d.edges.filter(e => e.kind === 'hierarchy')) {
    if (!outgoing.has(e.from)) outgoing.set(e.from,[]);
    outgoing.get(e.from).push(e.to);
  }
  for (const id of members) for (const child of outgoing.get(id) ?? []) members.add(child);
  return {...d,title:n.label,nodes:d.nodes.filter(n => members.has(n.id)),
    edges:d.edges.filter(e => members.has(e.from) && members.has(e.to))};
}

function orgSections(d,n,model) {
  const byId = new Map(d.nodes.map(n => [n.id,n]));
  const labels = (kind,incoming) => lines(d.edges.filter(e => e.kind === kind && (incoming ? e.to : e.from) === n.id)
    .map(e => byId.get(incoming ? e.from : e.to)?.label));
  const manager = model.lookup(d,n.report?.manager);
  const related = kind => lines([...model.entries.values()].filter(entry =>
    entry.roles.some(a => a.id === catalogIdentity(d,n) && a.kind === kind)).map(entry => entry.name));
  const owned = related('owns'), performed = related('performs');
  const admin = labels('hierarchy',true), functional = labels('functional',true);
  const general = {heading:'1. Общие положения',text:field(n,'description')};
  if (n.type === 'department') return [
    general,
    ...section('1.1. Руководитель подразделения',manager?.n.type === 'position' ? manager.n.label : ''),
    ...section('1.4. Ответственность',field(n,'liability')),
    ...section('2. Организационная структура подразделения',lines([
      admin && 'Административное подчинение: '+admin,labels('hierarchy',false)])),
    {heading:'2.2. Организационная диаграмма',diagram:departmentDiagram(d,n)},
    ...section('3. Задачи подразделения',field(n,'tasks')),
    ...section('3.1. Бизнес-процессы подразделения',owned),
    ...section('3.2. Выполняемые процессы',performed),
    ...section('4. Функции подразделения',field(n,'functions')),
    ...section('5. Права подразделения',field(n,'rights')),
    ...section('6. Взаимодействие с другими подразделениями и внешней средой',lines([
      functional && 'Функциональное подчинение: '+functional,labels('functional',false)])),
  ];
  return [
    general,
    ...section('1.1. Требования к квалификации',field(n,'requirements')),
    ...section('1.2. Руководство',admin),
    ...section('1.3. Функциональное руководство',functional),
    ...(field(n,'duties') || owned || performed ? [{heading:'2. Должностные обязанности'}] : []),
    ...section('2.1. Владелец бизнес-процессов',owned),
    ...section('2.2. Выполняемые функции',performed),
    ...section('2.3. Прочие обязанности',field(n,'duties')),
    ...section('4. Права',field(n,'rights')),
    ...section('5. Ответственность',field(n,'liability')),
    ...section('6. Взаимодействие с другими сотрудниками и сторонними организациями',labels('functional',false)),
    ...section('Подчинённые',labels('hierarchy',false)),
  ];
}

// Validates the control-flow graph without running or sampling simulation.
function checkControlFlow(d,pictures) {
  const relevant=pictures.filter(x=>['bpmn','epc'].includes(x.notation));
  return relevant.flatMap(diagram=>{
    const g=simulationGraph(diagram), issues=[];
    const issue=(rule,text)=>issues.push({text:rule,result:text,issue:true});
    const ok=(rule,text)=>issues.push({text:rule,result:text});
    const test=(rule,values)=>values.length?issue(rule,values.join('\n')):ok(rule,'Нарушений не обнаружено.');
    const captionNode=n=>n.label||n.id;
    test('Наличие начального события',g.starts.length?[]:['Начальное событие отсутствует.']);
    const ends=g.nodes.filter(n=>!g.out.get(n.id).length&&(diagram.notation==='epc'?n.type==='event':n.type==='end'));
    test('Наличие конечного события',ends.length?[]:['Конечное событие отсутствует.']);
    test('Допустимые концы потока управления',diagram.edges.filter(e=>e.kind==='sequence'&&(!g.map.has(e.from)||!g.map.has(e.to))).map(e=>e.label||e.id));
    const reachable=new Set(),queue=g.starts.map(n=>n.id);
    for(let i=0;i<queue.length;i++){const id=queue[i];if(reachable.has(id))continue;reachable.add(id);queue.push(...g.out.get(id).map(e=>e.to));}
    test('Достижимость элементов от начальных событий',g.nodes.filter(n=>!reachable.has(n.id)).map(captionNode));
    const exits=new Set(),back=ends.map(n=>n.id);
    for(let i=0;i<back.length;i++){const id=back[i];if(exits.has(id))continue;exits.add(id);back.push(...g.incoming.get(id).map(e=>e.from));}
    test('Достижимость конечных событий',g.nodes.filter(n=>!exits.has(n.id)).map(captionNode));
    test('Связи начальных и конечных событий',g.nodes.filter(n=>diagram.notation==='bpmn'&&(n.type==='start'&&g.incoming.get(n.id).length||n.type==='end'&&g.out.get(n.id).length)).map(captionNode));
    test('Логические операторы имеют необходимые связи',g.nodes.filter(n=>gatewayTypes.has(n.type)&&(!g.incoming.get(n.id).length||!g.out.get(n.id).length||(g.incoming.get(n.id).length===1&&g.out.get(n.id).length===1))).map(captionNode));
    test('Ветвление потока управления',g.nodes.filter(n=>!gatewayTypes.has(n.type)&&g.out.get(n.id).length>1).map(captionNode));
    if(diagram.notation==='epc'){
      const invalid=g.edges.filter(e=>{const a=g.map.get(e.from),b=g.map.get(e.to);return (a.type==='event'&&b.type==='event')||(['function','process'].includes(a.type)&&['function','process'].includes(b.type));});
      test('Чередование событий и функций EPC',invalid.map(e=>captionNode(g.map.get(e.from))+' → '+captionNode(g.map.get(e.to))));
    }
    return [{heading:diagram.title},...issues];
  });
}

export function buildReport(diagrams,{diagramId,type,targetId,depth = 1}) {
  const d = diagrams.find(d => d.id === diagramId);
  if (!d || !availableReports(d).includes(type)) throw new Error('Отчёт недоступен для этой диаграммы.');
  if (!Number.isInteger(depth) || depth < 0 || depth > 20) throw new Error('Укажите глубину от 0 до 20.');
  const model = normalize(diagrams);
  const target = reportTargets(d,type).find(n => n.id === targetId);
  if (d.notation === 'org' && !target) throw new Error('Выберите оргединицу.');
  const title = reportTitle(type,d.notation);
  const name = caption(d,target);
  const {format} = reportTypes[type];
  const base = {title,name,code:target?.code || (target ? '' : processCode(d)),format,type,notation:d.notation,company:field(d,'company')};
  if (type === 'subject') return {...base,...subjectMatrix(d,target,depth,model)};
  if (target) {
    const department = target.type === 'position' && d.edges.find(e =>
      e.kind === 'hierarchy' && e.to === target.id && d.nodes.some(n => n.id === e.from && n.type === 'department'));
    return {...base,subtitle:department ? d.nodes.find(n => n.id === department.from).label : '',
      sections:orgSections(d,target,model)};
  }
  const {list,pictures} = collect(model,d,depth);
  if (type === 'matrix' || type === 'roleMatrix') return {...base,...matrix(list,type === 'roleMatrix')};
  if (type === 'check') return {...base,sections:d.notation === 'idef0' ? checkSadt(d,list,pictures) : checkControlFlow(d,pictures)};
  if (type === 'children') return {...base,sections:childFlows(list)};
  if (type === 'sadt') return {...base,sections:sadtArrows(pictures)};
  if (type === 'descendants') return {...base,sections:descendantSections(list,pictures)};
  if (type === 'regulation') return {...base,sections:regulation(d,list,pictures)};
  return {...base,sections:type === 'documents' ? documents(list) : description(d,list,pictures)};
}
