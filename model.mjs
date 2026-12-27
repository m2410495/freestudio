import { normalizeReport, reportKeys } from './report-fields.mjs';
import { normalizeSimulation } from './simulation.mjs';
import { epcObjectKinds,bpmnRiskKinds,normalizeNotationNode,normalizeNotationEdge,syncBoundaryEvents,bpmnActivities } from './notation-options.mjs';

export const types = {
  org: { label: 'Оргструктура', icon: 'org', color: '#5267d8', shapes: {
    department: ['Подразделение', 120, 60, '#e8eef7'], position: ['Должность', 120, 60, '#ffffff'], orgRole: ['Роль',120,60,'#ffffff'], externalUnit: ['Внешняя оргединица',120,60,'#ffffff'], orgGroup: ['Группа оргединиц',420,180,'#ffffff'],
  }},
  bpmn: { label: 'BPMN', icon: 'flow', color: '#327ac0', shapes: {
    task: ['Задача', 144, 66, '#e8eef7'], subprocess: ['Подпроцесс', 144, 66, '#e8eef7'], start: ['Старт', 36, 36, '#a0fb6d'], intermediate: ['Событие', 36, 36, '#fff890'], end: ['Конец', 36, 36, '#ff866e'], exclusive: ['Шлюз XOR', 52, 52, '#fff890'], parallel: ['Шлюз AND', 52, 52, '#fff890'], data: ['Данные', 42, 52, '#aebfd3'], lane: ['Дорожка', 640, 154, '#fdfdff'], inclusive: ['Шлюз OR',52,52,'#fff890'], complex: ['Комплексный шлюз',52,52,'#fff890'], eventBased: ['Шлюз по событиям',52,52,'#fff890'], boundaryEvent: ['Граничное событие',36,36,'#fff890'], pool: ['Основной пул',760,340,'#ffffff'], externalPool: ['Развернутый пул',760,340,'#ffffff'], collapsedPool: ['Свернутый пул',380,65,'#ffffff'], datastore: ['Хранилище данных',56,60,'#aebfd3'], annotation: ['Сноска',160,60,'transparent'], risk: ['Риск',120,64,'#ffd9d9'],
  }},
  epc: { label: 'EPC', icon: 'hex', color: '#2d986e', shapes: {
    event: ['Событие', 164, 60, '#f4b9ed'], function: ['Функция', 164, 60, '#88fc7d'], process: ['Деятельность', 194, 130, '#ffffff'], xor: ['XOR', 38, 38, '#ececec'], and: ['AND', 38, 38, '#ececec'], or: ['OR', 38, 38, '#ececec'], role: ['Исполнитель', 140, 62, '#fffb8c'], document: ['Документ', 126, 62, '#aebfd3'], database: ['База данных', 126, 64, '#aebfd3'], system: ['ИТ-система', 126, 62, '#f5ae77'], interface: ['Интерфейс процесса',164,62,'#88fc7d'], material: ['Материальный объект',126,62,'#aebfd3'], information: ['Информация',126,62,'#aebfd3'], systemModule: ['Модуль информационной системы',126,62,'#f5ae77'], systemFunction: ['Функция информационной системы',126,62,'#f5ae77'], term: ['Термин',126,62,'#e1e3e7'], objectGroup: ['Группа объектов',126,62,'#aebfd3'], other: ['Прочее',126,62,'#aebfd3'], risk: ['Риск',120,64,'#ffd9d9'],
  }},
  vad: { label: 'VAD', icon: 'vad', color: '#5267a0', shapes: {
    vadFunction: ['Функция VAD', 162, 90, '#e8eef7'], vadGroup: ['Функция VAD группа', 540, 180, '#ffffff'], role:['Оргединица',140,62,'#fffb8c'], document:['Документ',126,62,'#aebfd3'], material:['Материальный объект',126,62,'#aebfd3'], information:['Информация',126,62,'#aebfd3'], system:['ИТ-система',126,62,'#f5ae77'], systemModule:['Модуль информационной системы',126,62,'#f5ae77'], systemFunction:['Функция информационной системы',126,62,'#f5ae77'], database:['База данных',126,64,'#aebfd3'], term:['Термин',126,62,'#e1e3e7'], objectGroup:['Группа объектов',126,62,'#aebfd3'], other:['Прочее',126,62,'#aebfd3'], risk:['Риск',120,64,'#ffd9d9'],
  }},
  idef0: { label: 'IDEF0', icon: 'box', color: '#b77644', shapes: {
    activity: ['Функциональный блок', 164, 85, '#e8eef7'], boundary: ['Граница стрелки', 110, 30, '#ffffff'],
    text: ['Текстовое поле', 180, 54, 'transparent'], externalReference:['Внешняя ссылка',120,45,'#ffffff'], annotation:['Сноска',160,60,'transparent'],
  }},
};
export const epcRoleKinds = {
  performs: 'выполняет',
  informed_completion: 'д/б информирован о выполнении',
  informed_exception: 'д/б информирован о нестандартном завершении',
  reports_results: 'должен информировать о результатах выполнения',
  technical_responsibility: 'отвечает за техническую часть',
  it_responsibility: 'отвечает по ИТ за',
  decides: 'принимает решение по',
  assists: 'способствует при выполнении',
  approves: 'утверждает результат',
  consults: 'участвует в качестве консультанта',
  owns: 'является владельцем',
};
export const edgeKinds = {
  org: { hierarchy: 'Подчинение', functional: 'Функциональная связь', assignment:'Назначение на роль', membership:'Вхождение в группу', composition:'Состав' },
  bpmn: { sequence: 'Поток управления', conditional:'Условный поток управления', default:'Поток управления по умолчанию', message: 'Поток сообщений', association: 'Ассоциация', directionalAssociation:'Направленная ассоциация', ...bpmnRiskKinds },
  epc: { sequence: 'Поток управления', association: 'Ассоциация', ...epcRoleKinds, ...epcObjectKinds },
  vad: {precedes:'Предшествует',aggregation:'Агрегация',association:'Ассоциация',usedBy:'Используется',outputObject:'Имеет на выходе',isInput:'Является входом для'},
  idef0: { input: 'Вход', control: 'Управление', output: 'Выход', mechanism: 'Механизм' },
};
export function diagramStatistics(d) {
  const grouped = (items,key,labels) => {
    const counts = new Map();
    for (const item of items) counts.set(item[key],(counts.get(item[key]) ?? 0)+1);
    return Object.entries(labels).filter(([id]) => counts.has(id))
      .map(([id,label]) => ({id,label:Array.isArray(label) ? label[0] : label,count:counts.get(id)}));
  };
  return {
    nodeTotal:d.nodes.length, edgeTotal:d.edges.length,
    nodes:grouped(d.nodes,'type',types[d.notation].shapes),
    edges:grouped(d.edges,'kind',edgeKinds[d.notation]),
  };
}
export const uid = () => globalThis.crypto.randomUUID();
export const portSides = ['left', 'right', 'top', 'bottom'];
export const maxWaypoints = 256;
export const waypointLimit = 110000;
export const oppositeSide = {left:'right',right:'left',top:'bottom',bottom:'top'};
export function portStops(node,side) {
  const length = ['top','bottom'].includes(side) ? node.w : node.h;
  const count = 1+2*Math.min(7,Math.floor(length/72));
  return Array.from({length:count},(_,index) => (index+1)/(count+1));
}
export const permitsSize = v => Number.isFinite(v) && v >= 20 && v <= 4000;
export const idefSheet = {x:9.19347,y:11.2102,w:814.696,h:567.733,footer:17.0079};
export const idefFrameSizeLimit = 220000;
export const idefKind = { left: 'input', top: 'control', bottom: 'mechanism' };
export const idefSide = { input: 'left', control: 'top', mechanism: 'bottom', output: 'right' };
const idefBaseCode = d => d.parent?.code ?? d.rootCode;
export const idefPage = d => idefBaseCode(d) === undefined ? 'A-0' : 'A' + idefBaseCode(d);
export const processCode = d => d.notation === 'idef0' ? 'A' + (idefBaseCode(d) ?? '0') : d.code ?? '';
export const processCaption = (label,code) => [code,label].filter(Boolean).join(' ');
export const isProcessNode = type => ['process','vadFunction','subprocess','interface','externalPool','collapsedPool'].includes(type);
export const vadInset = ({w,h}) => Math.min(18,w*.15,h*.25);
export function nextIdefCode(d) {
  const base = idefBaseCode(d);
  if (base === undefined) return '0';
  const prefix = base === '0' ? '' : base + '.';
  const existing = d.nodes.filter(n => n.type === 'activity').map(n => n.code);
  let number = 1;
  while (existing.includes(prefix + number)) number++;
  return prefix + number;
}
export function decomposeDiagram(d, node) {
  const child = {
    id: uid(), notation: 'idef0', title: node.label.trim().slice(0,160) || 'Декомпозиция',
    parent: { diagramId: d.id, nodeId: node.id, code: node.code },
    nodes: [], edges: [],
  };
  const flows = { left:[],right:[],top:[],bottom:[] };
  for (const edge of d.edges.filter(e => e.to === node.id || e.from === node.id)) {
    const outgoing = edge.from === node.id;
    const side = outgoing ? 'right' : idefSide[edge.kind] === 'right' ? 'left' : idefSide[edge.kind];
    flows[side].push(edge.label);
  }
  const {x,y,w,h,footer} = idefSheet;
  for (const [side,labels] of Object.entries(flows)) labels.forEach((label,index) => {
    const t = (index+1)/(labels.length+1), outgoing = side === 'right';
    const positions = { left:[x+120,y+(h-footer)*t], right:[x+w-120,y+(h-footer)*t],
      top:[x+w*t,y+100], bottom:[x+w*t,y+h-footer-100] };
    const [px,py] = positions[side];
    const frame = { frame:side,t }, free = {x:px,y:py,side};
    child.edges.push({
      id:uid(), from:null, to:null, kind:outgoing ? 'output' : idefKind[side], label,
      fromFree:outgoing ? free : frame, toFree:outgoing ? frame : free,
    });
  });
  return child;
}
export function makeNode(notation, type, label, x, y, id = uid(), code = '') {
  const [, w, h, fill] = types[notation].shapes[type];
  return { id, type, label, x, y, w, h, fill, code };
}
export function example(notation) {
  const nodes = [], edges = [];
  const add = (id, type, label, x, y, code) => nodes.push(makeNode(notation, type, label, x, y, id, code));
  const link = (from, to, kind = Object.keys(edgeKinds[notation])[0], label = '') =>
    edges.push({ id: uid(), from, to, kind, label });
  let title;
  if (notation === 'org') {
    title = 'Организационная структура';
    add('director','position','Генеральный директор',307,85);
    add('commercial','department','Коммерческий отдел',83,224);
    add('operations','department','Операционный отдел',307,224);
    add('finance','department','Финансовый отдел',531,224);
    add('sales','position','Менеджер по продажам',83,357);
    add('projects','position','Руководитель проектов',307,357);
    add('accounting','position','Главный бухгалтер',531,357);
    for (const id of ['commercial','operations','finance']) link('director',id);
    link('commercial','sales'); link('operations','projects'); link('finance','accounting');
  } else if (notation === 'bpmn') {
    title = 'Согласование заявки';
    add('lane1','lane','Инициатор',52,80); add('lane2','lane','Согласующий',52,234);
    nodes[0].w = nodes[1].w = 696;
    add('start','start','Старт',112,122); add('draft','task','Создать заявку',190,107);
    add('review','task','Проверить заявку',352,274);
    add('decision','exclusive','Одобрено?',539,281);
    add('end','end','Готово',664,289); add('revise','task','Доработать',512,107);
    link('start','draft'); link('draft','review'); link('review','decision');
    link('decision','end','sequence','Да'); link('decision','revise','sequence','Нет'); link('revise','review');
  } else if (notation === 'epc') {
    title = 'Обработка обращения';
    add('received','event','Обращение получено',318,48);
    add('register','function','Зарегистрировать обращение',318,150);
    add('operator','role','Специалист поддержки',560,150);
    add('form','document','Карточка обращения',97,150);
    add('registered','event','Обращение зарегистрировано',318,252);
    add('resolve','function','Подготовить ответ',318,354);
    add('closed','event','Ответ отправлен',318,456);
    link('received','register'); link('register','registered'); link('registered','resolve'); link('resolve','closed');
    link('operator','register','performs','выполняет'); link('register','form','association');
  } else if (notation === 'vad') {
    title = 'Цепочка создания ценности';
    add('operations','vadGroup','Основные бизнес-процессы',54,72,'A1');
    add('plan','vadFunction','Спланировать производство',90,126,'A1.1');
    add('produce','vadFunction','Изготовить продукцию',234,126,'A1.2');
    add('deliver','vadFunction','Отгрузить продукцию',378,126,'A1.3');
  } else {
    title = 'Исполнение заказа';
    add('input','boundary','Заявка клиента',66,242);
    add('policy','boundary','Регламент обработки',332,95);
    add('action','activity','Обработать заказ',318,212,'0');
    add('staff','boundary','Менеджер',332,393);
    add('output','boundary','Подтверждённый заказ',598,242);
    link('input','action','input','Заявка клиента'); link('policy','action','control','Регламент обработки');
    link('action','output','output','Подтверждённый заказ'); link('staff','action','mechanism','Менеджер');
  }
  return { id: uid(), notation, title, nodes, edges };
}

export class DiagramError extends Error {
  constructor(message,path = '') { super(message); this.path = path; }
}
function check(condition, message, path) { if (!condition) throw new DiagramError(message,path); }
const str = (v, max) => typeof v === 'string' && v.length <= max;
const key = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(v);
const hierarchyCode = v => typeof v === 'string' && v.length <= 31 && /^\d+(\.\d+)*$/.test(v);
export function collectBranches(diagrams, ids) {
  const included = new Set(ids);
  const children = new Map();
  for (const diagram of diagrams) {
    if (!diagram.parent) continue;
    const siblings = children.get(diagram.parent.diagramId) ?? [];
    siblings.push(diagram.id);
    children.set(diagram.parent.diagramId,siblings);
  }
  for (const id of included) for (const child of children.get(id) ?? []) included.add(child);
  return diagrams.filter(d => included.has(d.id));
}
export function detachDiagram(diagram) {
  if (!diagram.parent) return;
  diagram.rootCode = diagram.parent.code;
  delete diagram.parent;
}
export function diagramDocument(diagram) {
  const {id,nodes,edges,...fields} = diagram;
  return {...fields,nodes:nodes.map(({fill,...node}) => node),edges};
}
export function validateDocument(document,id,compatibility = false) {
  check(document && typeof document === 'object' && !Array.isArray(document), 'Ожидается объект диаграммы.');
  if (!compatibility) {
    check(!Object.hasOwn(document,'id'), 'ID диаграммы создаётся автоматически. Удалите поле id.', 'id');
    if (Array.isArray(document.nodes)) document.nodes.forEach((node,index) => {
      check(!node || !Object.hasOwn(node,'fill'), 'Заливка определяется типом фигуры. Удалите поле fill.', `nodes.${index}.fill`);
    });
  }
  return validateDiagram({...document,id},compatibility);
}
export function validateDiagram(value, legacy = false) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'Ожидается объект диаграммы.');
  check(key(value.id), 'Некорректный ID диаграммы.', 'id');
  check(Object.hasOwn(types,value.notation), 'Укажите нотацию org, bpmn, epc, vad или idef0.', 'notation');
  check(str(value.title,160) && value.title.trim(), 'Название должно содержать от 1 до 160 символов.', 'title');
  const diagramCode = value.notation === 'idef0' ? undefined : value.code;
  if (diagramCode !== undefined) check(str(diagramCode,36), 'Код процесса должен быть строкой до 36 символов.', 'code');
  check(Array.isArray(value.nodes) && value.nodes.length <= 1000, 'Ожидается массив из не более 1000 фигур.', 'nodes');
  check(Array.isArray(value.edges) && value.edges.length <= 3000, 'Ожидается массив из не более 3000 связей.', 'edges');
  const claimed = new Set();
  const unique = (id,path) => {
    check(key(id), 'ID элемента должен содержать от 1 до 80 латинских букв, цифр, дефисов или подчёркиваний.', path);
    check(!claimed.has(id), 'Этот ID уже занят другим элементом диаграммы.', path);
    claimed.add(id);
  };
  const parent = value.notation === 'idef0' ? value.parent : undefined;
  const folderId = !parent ? value.folderId ?? null : null;
  check(folderId === null || key(folderId), 'Некорректный ID папки.', 'folderId');
  const frameOrigin = value.notation === 'idef0' ? value.frameOrigin : undefined;
  const frameSize = value.notation === 'idef0' ? value.frameSize : undefined;
  const rootCode = value.notation === 'idef0' && !parent ? value.rootCode : undefined;
  if (rootCode !== undefined) check(hierarchyCode(rootCode), 'Некорректный код листа IDEF0.', 'rootCode');
  const base = parent?.code ?? rootCode;
  const oldOrg = legacy && value.notation === 'org' && value.nodes.some(n => ['manager','group'].includes(n?.type));
  if (frameOrigin) check([frameOrigin.x,frameOrigin.y].every(v => Number.isFinite(v) && Math.abs(v) <= 100000), 'Некорректная позиция рамки.', 'frameOrigin');
  if (frameSize !== undefined) check(frameSize && typeof frameSize === 'object' && !Array.isArray(frameSize) &&
    ['w','h'].every(k => Number.isFinite(frameSize[k]) && frameSize[k] >= idefSheet[k] && frameSize[k] <= idefFrameSizeLimit),
    'Размер рамки должен быть не меньше стандартного листа и не больше 220000.', 'frameSize');
  if (parent) check(key(parent.diagramId) && parent.diagramId !== value.id && key(parent.nodeId) &&
    hierarchyCode(parent.code), 'Некорректная ссылка на родительский блок.', 'parent');
  const usedCodes = new Set();
  const nodes = value.nodes.map((node,index) => {
    const path = `nodes.${index}`;
    check(node && typeof node === 'object' && !Array.isArray(node), 'Ожидается объект фигуры.', path);
    let { id, type, label, x, y, w, h, code = '' } = node;
    unique(id,path+'.id');
    if (value.notation === 'org' && legacy) type = ({ manager:'position', group:'department' })[type] ?? type;
    check(Object.hasOwn(types[value.notation].shapes, type), 'Неизвестный тип фигуры для этой нотации.', path+'.type');
    for (const [field,coord] of Object.entries({x,y})) check(Number.isFinite(coord) && Math.abs(coord) <= 100000,
      'Координата должна быть числом от −100000 до 100000.', path+'.'+field);
    for (const [field,size] of Object.entries({w,h})) check(permitsSize(size),
      'Размер должен быть числом от 20 до 4000.', path+'.'+field);
    check(str(label,240), 'Подпись фигуры должна быть строкой до 240 символов.', path+'.label');
    check(str(code,36), 'Код должен быть строкой до 36 символов.', path+'.code');
    const processId = isProcessNode(type) ? node.processId : undefined;
    if (processId !== undefined) check(key(processId) && processId !== value.id,
      'Укажите ID другой диаграммы.', path+'.processId');
    const report = normalizeReport(node.report,path+'.report',check,key,reportKeys(value.notation,'node',type));
    const notationData=normalizeNotationNode(value.notation,{...node,type},path,check,key);
    if(node.objectId!==undefined)check(key(node.objectId),'Некорректный ID объекта справочника.',path+'.objectId');
    const objectLink=node.objectId?{objectId:node.objectId}:{};
    const fill = types[value.notation].shapes[type][3];
    if (value.notation === 'org') {
      const [, defaultWidth,defaultHeight,color] = types.org.shapes[type];
      const width = oldOrg ? defaultWidth : w, height = oldOrg ? defaultHeight : h;
      if (oldOrg) { x += (w-width)/2; y += (h-height)/2; }
      return { id,type,label,x,y,w:width,h:height,fill:color,code:'',...report,...objectLink,...notationData };
    }
    if (value.notation === 'idef0' && type === 'activity') {
      if (legacy && base === undefined && (!/^\d+$/.test(code) || usedCodes.has(code))) {
        let number = usedCodes.size;
        while (usedCodes.has(String(number))) number++;
        code = String(number);
      }
      const prefix = base && base !== '0' ? base + '.' : '';
      check(!usedCodes.has(code) && (base !== undefined ? code.startsWith(prefix) && /^[1-9]\d*$/.test(code.slice(prefix.length)) :
        /^\d+$/.test(code)), 'Код функционального блока не соответствует уровню IDEF0 или уже занят.', path+'.code');
      usedCodes.add(code);
    }
    return { id, type, label, x, y, w, h, fill, code, ...report, ...objectLink,...notationData, ...(processId ? {processId} : {}) };
  });
  const ids = new Set(claimed);
  const byId = new Map(nodes.map(n => [n.id,n]));
  for (const [index,node] of nodes.entries()) {
    if(node.attachedTo)check(bpmnActivities.has(byId.get(node.attachedTo)?.type),'Граничное событие должно быть привязано к задаче или подпроцессу.','nodes.'+index+'.attachedTo');
    if (node.report?.laneId) check(byId.get(node.report.laneId)?.type === 'lane',
      'Укажите существующую дорожку этой диаграммы.',`nodes.${index}.report.laneId`);
  }
  syncBoundaryEvents({notation:value.notation,nodes});
  const edges = value.edges.map((edge,index) => {
    const path = `edges.${index}`;
    check(edge && typeof edge === 'object' && !Array.isArray(edge), 'Ожидается объект связи.', path);
    let { id, from, to, kind, label = '', fromPort, toPort, fromFree, toFree, labelOffset, waypoints } = edge;
    unique(id,path+'.id');
    const idef = value.notation === 'idef0', endpoints = {};
    for (const [name,nodeId,free] of [['from',from,fromFree],['to',to,toFree]]) {
      if (ids.has(nodeId) && free === undefined) continue;
      check(idef && nodeId === null && free, 'Конец связи должен ссылаться на существующую фигуру. Для свободного конца IDEF0 укажите null и ' + name + 'Free.', path+'.'+name);
      if (free.frame !== undefined) {
        check(portSides.includes(free.frame) && Number.isFinite(free.t) && free.t >= 0 && free.t <= 1, 'Некорректная точка рамки.', path+'.'+name+'Free');
        endpoints[name+'Free'] = {frame:free.frame,t:free.t};
      } else {
        check([free.x,free.y].every(v => Number.isFinite(v) && Math.abs(v) <= 100000) && portSides.includes(free.side), 'Некорректный свободный конец.', path+'.'+name+'Free');
        endpoints[name+'Free'] = {x:free.x,y:free.y,side:free.side};
      }
    }
    check(from === null || from !== to, 'Связь должна соединять две разные фигуры.', path+'.to');
    check(Object.hasOwn(edgeKinds[value.notation], kind), 'Неизвестный тип связи для этой нотации.', path+'.kind');
    check(str(label,120), 'Подпись связи должна быть строкой до 120 символов.', path+'.label');
    if (value.notation === 'epc') {
      const endpoints = [byId.get(from)?.type,byId.get(to)?.type];
      const roleLink = endpoints.includes('role') && endpoints.some(t=>['function','process','interface'].includes(t));
      if (legacy && kind === 'association' && roleLink) {
        kind = Object.keys(epcRoleKinds).find(key => epcRoleKinds[key] === label.trim()) ?? kind;
      }
      if (Object.hasOwn(epcRoleKinds,kind)) check(roleLink,'Тип связи исполнителя применяется между исполнителем и функцией.', path+'.kind');
    }
    if (value.notation === 'idef0') {
      const a = byId.get(from), b = byId.get(to);
      check(!['text','annotation'].includes(a?.type), 'Стрелку нельзя привязать к текстовому полю.', path+'.from');
      check(!['text','annotation'].includes(b?.type), 'Стрелку нельзя привязать к текстовому полю.', path+'.to');
      if (legacy && !label.trim()) label = (a?.type === 'boundary' ? a.label : b?.type === 'boundary' ? b.label : '').trim() || 'Поток ' + (index + 1);
      check(label.trim(), 'У каждой стрелки IDEF0 должна быть подпись.', path+'.label');
      check(!['boundary','externalReference'].includes(a?.type) || !['boundary','externalReference'].includes(b?.type), 'Стрелка IDEF0 должна соединяться с функциональным блоком.', path+'.to');
      label = label.trim();
    }
    const ports = {};
    for (const [name,port] of Object.entries({fromPort,toPort})) {
      if (port === undefined) continue;
      check(port && portSides.includes(port.side) && Number.isFinite(port.t) && port.t >= 0 && port.t <= 1, 'Укажите сторону порта и t от 0 до 1.', path+'.'+name);
      ports[name] = { side:port.side, t:port.t };
    }
    if (idef && labelOffset !== undefined) check(labelOffset &&
      [labelOffset.x,labelOffset.y].every(v => Number.isFinite(v) && Math.abs(v) <= 100000), 'Некорректное положение подписи стрелки.', path+'.labelOffset');
    if (waypoints !== undefined) {
      check((value.notation === 'org' || idef) && Array.isArray(waypoints) && waypoints.length <= maxWaypoints,
        'Для оргструктуры и IDEF0 укажите массив из не более 256 углов.', path+'.waypoints');
      for (const [i,point] of waypoints.entries()) {
        check(point && [point.x,point.y].every(v => Number.isFinite(v) && Math.abs(v) <= waypointLimit),
          'Некорректная координата угла связи.', path+`.waypoints.${i}`);
        const previous = waypoints[i-1];
        check(!previous || point.x === previous.x || point.y === previous.y, 'Отрезки ручного маршрута должны быть горизонтальными или вертикальными.', path+`.waypoints.${i}`);
      }
    }
    const report = normalizeReport(edge.report,path+'.report',check,key,reportKeys(value.notation,'edge'));
    return { id, from, to, kind, label, ...ports, ...endpoints, ...report,...normalizeNotationEdge(value.notation,edge,path,check),
      ...(waypoints?.length ? {waypoints:waypoints.map(({x,y}) => ({x,y}))} : {}),
      ...(idef && labelOffset ? {labelOffset:{x:labelOffset.x,y:labelOffset.y}} : {}) };
  });
  const report = normalizeReport(value.report,'report',check,key,reportKeys(value.notation,'diagram'));
  if(value.objectId!==undefined)check(key(value.objectId),'Некорректный ID объекта справочника.','objectId');
  const simulation = normalizeSimulation(value.simulation,{notation:value.notation,nodes,edges});
  return { ...report, ...simulation, ...(value.objectId?{objectId:value.objectId}:{}), id: value.id, notation: value.notation, title: value.title, ...(diagramCode ? {code:diagramCode} : {}),
    ...(folderId ? {folderId} : {}),
    ...(frameOrigin ? {frameOrigin:{x:frameOrigin.x,y:frameOrigin.y}} : {}),
    ...(frameSize ? {frameSize:{w:frameSize.w,h:frameSize.h}} : {}),
    ...(rootCode !== undefined ? {rootCode} : {}),
    ...(parent ? {parent:{diagramId:parent.diagramId,nodeId:parent.nodeId,code:parent.code}} : {}), nodes, edges };
}
