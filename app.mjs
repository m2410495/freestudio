import { types, edgeKinds, epcRoleKinds, makeNode, example, uid, validateDiagram, diagramDocument, diagramStatistics, idefPage, idefKind, idefSide, portSides, portStops, oppositeSide, idefSheet, idefFrameSizeLimit, nextIdefCode, decomposeDiagram, collectBranches, maxWaypoints, waypointLimit, processCode, processCaption, isProcessNode, vadInset } from './model.mjs';
import { icon, shape, setLocalBpmnMarkers, escape as esc, renderGraph, bounds, exportBounds, toSVG, portPoint, orthogonal, linePath, roundedPath, idefGeometry, framePoint, orgGeometry, moveOrgSegment } from './graphics.mjs';
import { inspectSource, describeDiagnostic, sourceDiagnostic } from './json-editor.mjs';

import { reportFields, reportKeys, responsibilityLabels, documentOperations } from './report-fields.mjs';
import { availableReports, buildReport, reportTargets, reportTitle, reportTypes } from './reports.mjs';
import { makeOfficeReport } from './office-reports.mjs';
import { supportedSimulation, operationTypes, gatewayTypes } from './simulation.mjs';
import { openSimulation } from './simulation-ui.mjs';
import {hydrateDiagram,compatibleObjectTypes} from './catalog.mjs';
import {openCatalog} from './catalog-ui.mjs';
import {openValidation,applyValidationHighlights} from './validation-ui.mjs';
import {validateModel} from './validation.mjs';
import {openVersionHistory} from './versions-ui.mjs';
import { taskKinds,subprocessKinds,loopKinds,eventKinds,eventDirections,dataKinds,epcOrgKinds,bpmnActivities,bpmnEvents,bpmnGateways,bpmnContainers,bpmnSequences,functionalShapes,epcFlowShapes,epcObjectKinds,isContainer,isSquareShape,attachBoundaryEvent,syncBoundaryEvents } from './notation-options.mjs';

const $ = id => document.getElementById(id);
const canvas = $('canvas'), scene = $('scene'), dialog = $('modal');
const button = (id, name, glyph) => { $(id).innerHTML = icon(glyph) + name; };
button('export','Экспорт','export'); button('reports','Отчёты','export'); button('mcp-open','MCP','plug');
button('import-global','Импорт','import');
$('import-global').title = 'Импорт JSON';
$('import-global').setAttribute('aria-label','Импорт JSON');
button('help','Справка','help'); button('visual-tab','Холст','grid'); button('code-tab','JSON','code');
$('new').innerHTML = icon('plus'); $('crumb-arrow').innerHTML = icon('chevron');
$('new-folder').innerHTML = icon('folder');
$('inspector-icon').innerHTML = icon('sliders');

let documents = new Map(), activeId, selected, linkFrom, placing, drag;
let folders = [], refreshVersion = 0,catalogObjects=[];
let validationMarks={diagramId:null,issues:[]};
const librarySelection = new Set();
let multiSelect = false, rangeStart, diagramClipboard, pasteFolder = '', libraryBusy = false;
let selectedImportFolder = null, importBusy = false;
const collapsed = new Set(JSON.parse(localStorage.getItem('freestudio-collapsed') ?? '[]'));
let tool = 'select', mode = 'visual', grid = true, snap = true, magnets = true, moveOrgChildren = true;
let hover, pointer, guides = [], spacePan = false, previousTap;
let view = { x: 0, y: 0, s: 1 };
let undo = [], redo = [], toastTimer;
const pending = new Map(), writing = new Map(), failures = new Map();
const active = () => documents.get(activeId)?.diagram;
const clone = structuredClone;
const childrenOf = id => [...documents.values()].map(item => item.diagram).filter(d => d.parent?.diagramId === id);
const childOf = (id,nodeId) => childrenOf(id).find(d => d.parent.nodeId === nodeId);
const workspaceDiagrams = () => [...documents.values()].map(item => item.diagram);
const processTarget = node => documents.get(node?.processId)?.diagram;
const processDetails = target => {const t=hydrateDiagram(target,catalogObjects);return {processId:t.id,label:t.title,code:processCode(t)};};
function withProcessDetails(diagram) {
  diagram=hydrateDiagram(diagram,catalogObjects);
  if (!diagram.nodes.some(node => node.processId)) return diagram;
  return {...diagram,nodes:diagram.nodes.map(node => {
    const target = processTarget(node);
    return target ? {...node,...processDetails(target)} : node;
  })};
}
function theme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme').innerHTML = icon(dark ? 'sun' : 'moon');
  $('theme').setAttribute('aria-pressed',String(dark));
  $('theme').setAttribute('aria-label','Тёмная тема');
  $('theme').title = dark ? 'Включить светлую тему' : 'Включить тёмную тему';
  document.querySelector('meta[name=theme-color]').content = dark ? '#151924' : '#f7f8fc';
  localStorage.setItem('freestudio-theme',dark ? 'dark' : 'light');
}
theme(localStorage.getItem('freestudio-theme') === 'dark');
$('theme').onclick = () => theme(document.documentElement.dataset.theme !== 'dark');

async function request(path, options) {
  const response = await fetch(path, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Ошибка сохранения');
  return payload;
}
let originalBpmnMarkers={},useOriginalBpmn=false;
const originalMarkerButton=$('bpmn-marker-mode');
function updateBpmnMarkerButton(){
  const available=Object.keys(originalBpmnMarkers).length>0;
  originalMarkerButton.disabled=!available;
  originalMarkerButton.setAttribute('aria-pressed',String(useOriginalBpmn));
  originalMarkerButton.classList.toggle('active',useOriginalBpmn);
  originalMarkerButton.textContent=useOriginalBpmn?'BPMN: BS6':'BPMN: FreeStudio';
  originalMarkerButton.title=available?(useOriginalBpmn?'Оригинальные значки BS6 (локальные). Нажмите для встроенных.':'Встроенные значки. Нажмите для оригинальных локальных BS6.'):
    'Business Studio 6 не обнаружена на этом компьютере; используются встроенные маркеры.';
}
function applyBpmnMarkerMode(enabled){
  useOriginalBpmn=enabled&&Object.keys(originalBpmnMarkers).length>0;
  setLocalBpmnMarkers(useOriginalBpmn?originalBpmnMarkers:{});
  updateBpmnMarkerButton();
  if(active()&&mode==='visual'){renderPalette();renderScene();}
}
originalMarkerButton.onclick=()=>{
  applyBpmnMarkerMode(!useOriginalBpmn);
  localStorage.setItem('freestudio-bpmn-markers',useOriginalBpmn?'local':'built-in');
  toast(useOriginalBpmn?'Оригинальные значки BS6: локальный режим':'Встроенные значки FreeStudio');
};
async function loadBpmnMarkerMode(){
  try{
    const response=await request('/api/local-bpmn-markers');
    originalBpmnMarkers=response.available?response.markers:{};
  }catch{originalBpmnMarkers={};}
  applyBpmnMarkerMode(localStorage.getItem('freestudio-bpmn-markers')!=='built-in');
}
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3400);
}
function saveStatus() {
  $('save-state').hidden = !failures.size;
}
function flush(id) {
  if (writing.has(id)) return writing.get(id);
  if (!pending.has(id)) return Promise.resolve();
  const task = writeDiagram(id);
  writing.set(id,task);
  saveStatus();
  return task;
}
async function writeDiagram(id) {
  try {
    while (pending.has(id)) {
      const current = pending.get(id);
      const entry = documents.get(id);
      const saved = await request('/api/diagrams/' + id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diagram: current, revision: entry.revision }),
      });
      entry.revision = saved.revision;
      if (pending.get(id) === current) pending.delete(id);
    }
    failures.delete(id);
  } catch (error) {
    failures.set(id, error.message);
    toast(error.message);
  } finally {
    writing.delete(id);
    saveStatus();
  }
}
function persist(diagram) {
  pending.set(diagram.id, clone(diagram));
  void flush(diagram.id);
}
window.addEventListener('beforeunload', e => {
  if (pending.size || writing.size || sourceDirty()) e.preventDefault();
});
async function refresh() {
  const version = refreshVersion;
  const known = new Map([...documents].map(([id,item]) => [id,item.revision]));
  const [list,nextFolders,nextCatalog] = await Promise.all([request('/api/diagrams'),request('/api/folders'),request('/api/catalog')]);
  if (version !== refreshVersion) return;
  const present = new Set(list.map(item => item.diagram.id));
  let changed = false, currentChanged = false;
  const catalogWasChanged=JSON.stringify(catalogObjects)!==JSON.stringify(nextCatalog);
  if(catalogWasChanged){catalogObjects=nextCatalog;changed=true;}
  for (const [id,revision] of known) {
    if (!present.has(id) && documents.get(id)?.revision === revision &&
        !pending.has(id) && !writing.has(id) && !(id === activeId && (drag || sourceDirty()))) {
      documents.delete(id);
      changed = true;
    }
  }
  if (JSON.stringify(folders) !== JSON.stringify(nextFolders)) { folders = nextFolders; changed = true; }
  for (const item of list) {
    const id = item.diagram.id;
    if (pending.has(id) || writing.has(id) || (id === activeId && (drag || sourceDirty()))) continue;
    if ((documents.get(id)?.revision ?? -1) < item.revision) {
      documents.set(id,item);
      changed = true;
      if (id === activeId) currentChanged = true;
    }
  }
  if (!active() && documents.size) choose(documents.keys().next().value);
  else if (!active()) render();
  else if (currentChanged) { undo = []; redo = []; render(); }
  else if (changed) {
    renderList();
    if (mode === 'visual' && (catalogWasChanged||active().nodes.some(node => node.processId))) {
      if (catalogWasChanged||active().nodes.some(node => node.id === selected && node.processId)) renderInspector();
      if(catalogWasChanged){$('diagram-title').textContent=hydrateDiagram(active(),catalogObjects).title;$('crumb').textContent=hydrateDiagram(active(),catalogObjects).title;}
      renderScene();
    }
  }
}
function choose(id) {
  if (id === activeId) return;
  if (sourceDirty()) { toast('Примените изменения JSON или сбросьте их.'); return; }
  activeId = id;
  $('palette-filter').value = '';
  selected = linkFrom = placing = hover = pointer = null;
  guides = [];
  previousTap = null;
  tool = 'select'; mode = 'visual'; undo = []; redo = [];
  render();
  fit();
}
function commit(previous) {
  const d = active();
  syncBoundaryEvents(d);
  if(validationMarks.diagramId===d.id&&validationMarks.issues.length)validationMarks={diagramId:d.id,issues:validateModel(withProcessDetails(d),{diagrams:workspaceDiagrams().map(withProcessDetails)})};
  if (JSON.stringify(previous) === JSON.stringify(d)) return;
  undo.push(previous);
  if (undo.length > 80) undo.shift();
  redo = [];
  persist(d);
  render();
}
function mutate(fn) {
  const before = clone(active());
  fn(active());
  commit(before);
}
function history(direction) {
  const stack = direction === 'undo' ? undo : redo;
  if (!stack.length || sourceDirty()) return;
  if (!preservesChildren(stack.at(-1))) return;
  (direction === 'undo' ? redo : undo).push(clone(active()));
  documents.get(activeId).diagram = stack.pop();
  selected = null; linkFrom = null;
  persist(active()); render();
}
const sourceText = () => active() ? JSON.stringify(diagramDocument(active()), null, 2) : '';
const sourceDirty = () => mode === 'code' && $('source').value !== sourceText();
function setMode(next) {
  if (next === 'visual' && sourceDirty()) { toast('Примените правки JSON или нажмите «Сбросить».'); return; }
  mode = next;
  render();
  if (mode === 'visual') fit();
}
function setTool(next) {
  tool = next;
  placing = linkFrom = hover = pointer = null;
  renderToolbar(); renderScene();
}
function preservesChildren(d) {
  if (childrenOf(d.id).some(child => d.notation !== 'idef0' ||
      !d.nodes.some(n => n.id === child.parent.nodeId && n.type === 'activity' && n.code === child.parent.code))) {
    toast('У блока есть декомпозиция. Сохраните блок и его код.');
    return false;
  }
  return true;
}
async function decompose(nodeId) {
  const d = active();
  const n = d?.notation === 'idef0' && d.nodes.find(n => n.id === nodeId && n.type === 'activity');
  if (!n || sourceDirty()) return;
  const existing = childOf(d.id,n.id);
  if (existing) { choose(existing.id); return; }
  if (pending.has(d.id)) await flush(d.id);
  if (active() !== d || !d.nodes.includes(n) || pending.has(d.id) || childOf(d.id,n.id)) return;
  try {
    const child = validateDiagram(decomposeDiagram(d,n));
    documents.set(child.id,{diagram:child,revision:0});
    persist(child);
    choose(child.id);
  } catch (error) { toast(error.message); }
}
function renderList() {
  const diagrams = workspaceDiagrams();
  for (const id of librarySelection) if (!documents.has(id)) librarySelection.delete(id);
  renderLibraryTools();
  const folderIds = new Set(folders.map(f => f.id));
  const tree = (d,depth,path = new Set()) => {
    d=hydrateDiagram(d,catalogObjects);
    if (path.has(d.id)) return '';
    const branch = new Set([...path,d.id]);
    const t = types[d.notation];
    const children = childrenOf(d.id), key = 'diagram-'+d.id;
    return `<div class="tree-row" style="--indent:${Math.min(depth*10,36)}px">
      ${children.length ? `<button type="button" class="tree-toggle" data-toggle="${key}" aria-label="Декомпозиции" aria-expanded="${!collapsed.has(key)}">${icon('chevron')}</button>` : ''}
      <button type="button" class="diagram-link ${d.id === activeId ? 'active' : ''} ${librarySelection.has(d.id) ? 'marked' : ''} ${diagramClipboard?.mode === 'cut' && diagramClipboard.ids.includes(d.id) ? 'cut-item' : ''}" data-diagram="${d.id}" draggable="${!d.parent && !multiSelect}" title="${esc(d.title)}"
        ${multiSelect ? `aria-pressed="${librarySelection.has(d.id)}"` : ''}>
      ${multiSelect ? `<span class="row-check" aria-hidden="true">${librarySelection.has(d.id) ? icon('check') : ''}</span>` : ''}
      <span class="tile" style="--tile:${t.color}">${icon(t.icon)}</span><span><strong>${esc(d.title)}</strong><small>${t.label}${d.notation === 'idef0' ? ' · ' + idefPage(d) : ''}</small></span></button></div>
      ${collapsed.has(key) ? '' : children.map(child => tree(child,depth+1,branch)).join('')}`;
  };
  const roots = diagrams.filter(d => !d.parent || !documents.has(d.parent.diagramId));
  const selectedFolder = importDestination();
  $('diagrams').innerHTML = folders.map(f => {
    const key = 'folder-'+f.id;
    return `<button type="button" class="folder-row ${selectedFolder === f.id ? 'folder-selected' : ''}" data-folder="${f.id}" data-toggle="${key}" aria-current="${selectedFolder === f.id}" aria-expanded="${!collapsed.has(key)}" title="Выбрать папку или перетащить в неё диаграмму / JSON">
      ${icon('chevron')}${icon('folder')}<span>${esc(f.title)}</span></button>
      ${collapsed.has(key) ? '' : roots.filter(d => d.folderId === f.id).map(d => tree(d,1)).join('')}`;
  }).join('') + `<button type="button" class="root-drop ${selectedFolder === '' ? 'folder-selected' : ''}" data-folder="" aria-current="${selectedFolder === ''}" title="Выбрать корень или перетащить в него диаграмму / JSON">Без папки</button>` +
    roots.filter(d => !folderIds.has(d.folderId)).map(d => tree(d,0)).join('');
}
function renderLibraryTools() {
  const count = librarySelection.size;
  const unavailable = multiSelect ? !count : !activeId;
  const operations = (multiSelect || diagramClipboard) ? [
    ['copy','copy','Копировать (Ctrl+C)',unavailable],
    ['cut','cut','Вырезать (Ctrl+X)',unavailable],
    ['paste','paste','Вставить (Ctrl+V)',!diagramClipboard],
    ['duplicate','duplicate','Дублировать (Ctrl+D)',unavailable],
    ['delete','trash','Удалить (Delete)',unavailable],
  ].map(([action,glyph,label,disabled]) => `<button type="button" class="icon-button" data-library="${action}"
    title="${label}" aria-label="${label}" ${disabled || libraryBusy ? 'disabled' : ''}>${icon(glyph)}</button>`).join('') : '';
  $('library-tools').innerHTML = `<div class="library-toolbar"><button type="button" class="button subtle" data-library="toggle" aria-pressed="${multiSelect}">
    ${icon('multi')}${multiSelect ? 'Выбрано ' + count : 'Выбрать несколько'}</button>${multiSelect ? '<button type="button" class="icon-button" data-library="clear" title="Снять выбор" aria-label="Снять выбор">'+icon('close')+'</button>' : ''}</div>
    ${operations ? `<div class="library-operations">${operations}</div>` : ''}
    ${diagramClipboard && folders.length ? `<label class="field library-folder"><span>Вставить в</span><select id="paste-folder"><option value="">Без папки</option>${folders.map(f => `<option value="${f.id}" ${f.id === pasteFolder ? 'selected' : ''}>${esc(f.title)}</option>`).join('')}</select></label>` : ''}`;
}
function selectLibraryRow(id,event) {
  if (!multiSelect && activeId && activeId !== id) {
    librarySelection.add(activeId);
    rangeStart = activeId;
  }
  multiSelect = true;
  if (event.shiftKey && rangeStart) {
    const visible = [...$('diagrams').querySelectorAll('[data-diagram]')].map(btn => btn.dataset.diagram);
    const start = visible.indexOf(rangeStart), end = visible.indexOf(id);
    if (start >= 0 && end >= 0) {
      if (!event.ctrlKey && !event.metaKey) librarySelection.clear();
      visible.slice(Math.min(start,end),Math.max(start,end)+1).forEach(id => librarySelection.add(id));
    } else librarySelection.add(id);
  } else {
    if (librarySelection.has(id)) librarySelection.delete(id);
    else librarySelection.add(id);
    rangeStart = id;
  }
  renderList();
  [...$('diagrams').querySelectorAll('[data-diagram]')].find(btn => btn.dataset.diagram === id)?.focus({preventScroll:true});
}
function render() {
  const d = active();
  renderList();
  if (!d) {
    $('diagram-title').textContent = 'Создайте диаграмму';
    $('crumb').textContent = 'Диаграммы';
    for (const id of ['notation','palette-tag','palette','inspector','counts','status-left','status-right','scene']) $(id).textContent = '';
    renderToolbar();
    $('export').disabled = true;
    $('reports').hidden = true;
    $('simulation').hidden = true;
    $('validate-model').hidden=true;$('versions').hidden=true;
    $('diagram-stats').hidden = true;
    lastStatistics = '';
    $('source-panel').hidden = true;
    canvas.hidden = false;
    $('canvas-tools').textContent = '';
    return;
  }
  const t = types[d.notation];
  $('crumb').textContent = hydrateDiagram(d,catalogObjects).title;
  $('notation').innerHTML = icon(t.icon) + t.label + (d.notation === 'idef0' ? ' · ' + idefPage(d) : '');
  $('notation').style.setProperty('--tile',t.color);
  if (d.parent && documents.has(d.parent.diagramId)) {
    $('notation').insertAdjacentHTML('beforeend',`<button type="button" class="parent-link" data-diagram="${d.parent.diagramId}">↑ К родительской диаграмме</button>`);
  }
  $('diagram-title').textContent = hydrateDiagram(d,catalogObjects).title;
  $('palette-tag').textContent = d.notation === 'org' ? 'Оргструктура' : t.label;
  renderPalette();
  $('visual-tab').classList.toggle('active',mode === 'visual');
  $('code-tab').classList.toggle('active',mode === 'code');
  canvas.hidden = mode === 'code';
  $('source-panel').hidden = mode !== 'code';
  if (mode === 'code') resetSource();
  $('export').disabled = false;
  $('reports').hidden = !availableReports(d).length;
  $('simulation').hidden = !supportedSimulation(d);
  $('validate-model').hidden=false;$('versions').hidden=false;
  renderToolbar(); renderInspector(); renderScene();
}
const ctl = (action, glyph, title, label='', active=false, disabled=false) =>
  `<button type="button" class="tool-button ${active ? 'active' : ''}" data-action="${action}" title="${title}" aria-label="${title}" ${disabled ? 'disabled' : ''}>${icon(glyph)}${label}</button>`;
const divider = '<span class="tool-divider"></span>';
function renderToolbar() {
  const canLink = active() && Object.keys(edgeKinds[active().notation]).length;
  if (!canLink && tool === 'link') {
    tool = 'select';
    linkFrom = hover = pointer = null;
  }
  canvas.dataset.tool = tool;
  $('toolbar').hidden = mode === 'code';
  $('toolbar').innerHTML = ctl('select','mouse','Выбор (V)','Выбор',tool === 'select') +
    ctl('pan','hand','Перемещение холста (H)','Рука',tool === 'pan') +
    (canLink ? ctl('link','link','Связь (L)','Связь',tool === 'link') : '') + divider +
    ctl('undo','undo','Отменить (Ctrl+Z)','',false,!undo.length) + ctl('redo','redo','Повторить (Ctrl+Shift+Z)','',false,!redo.length) +
    divider + ctl('grid','grid','Показать или скрыть сетку (G)','',grid) + ctl('fit','fit','Вписать диаграмму (F)','Вписать');
  const idef = active()?.notation === 'idef0';
  const instruction = tool === 'place' ? 'Щёлкните на холсте для размещения' : tool === 'link' ?
    (linkFrom ? 'Отпустите на подсвеченной точке' : idef ? 'Потяните от любой стороны блока или от рамки' :
      'Наведите на фигуру и потяните за точку на контуре') : 'Готово к редактированию';
  $('status-left').textContent = mode === 'code' ? 'JSON • UTF-8' : instruction;
  $('status-right').textContent = mode === 'code' ? 'Позиции и стили сохраняются в JSON' : 'FreeStudio';
}
function renderScene() {
  if (!active()) return;
  syncBoundaryEvents(active());
  canvas.dataset.notation = active().notation;
  const gridStep = 18 * view.s;
  canvas.classList.toggle('no-grid', !grid || gridStep < 5);
  canvas.style.backgroundSize = `${gridStep}px ${gridStep}px`;
  canvas.style.backgroundPosition = `${view.x-gridStep/2}px ${view.y-gridStep/2}px`;
  scene.innerHTML = `<g transform="translate(${view.x} ${view.y}) scale(${view.s})">${renderGraph(withProcessDetails(active()),selected,linkFrom?.node?.id)}${canvasOverlay()}</g>`;
  applyValidationHighlights(scene,validationMarks.diagramId===activeId?validationMarks.issues:[]);
  if (!active().nodes.length && !active().edges.length) {
    scene.insertAdjacentHTML('beforeend','<text x="50%" y="47%" text-anchor="middle" fill="#657189" font-size="14">Добавьте фигуру из палитры</text>');
  }
  renderCounts();
  $('canvas-tools').innerHTML = ctl('out','minus','Уменьшить') +
    `<button type="button" class="tool-button zoom-value" data-action="actual" title="Масштаб 100%">${Math.round(view.s*100)}%</button>` +
    ctl('in','plus','Увеличить') + divider + ctl('fit','fit','Вписать диаграмму');
}
let lastStatistics = '';
function fitCounts() {
  const preview = $('count-types');
  if (!canvas.clientWidth || $('diagram-stats').hidden) return;
  preview.hidden = false;
  const items = [...preview.children];
  for (const item of items) item.hidden = false;
  const more = $('counts-more');
  const visibleCount = () => {
    const style = getComputedStyle(preview);
    const available = preview.clientWidth - (parseFloat(style.paddingLeft) || 0);
    const gap = parseFloat(style.columnGap) || 0;
    let used = 0, shown = 0;
    for (const item of items) {
      const next = used + (shown ? gap : 0) + item.getBoundingClientRect().width;
      if (next > available+.5) break;
      used = next;
      shown++;
    }
    return shown;
  };
  more.innerHTML = icon('chevron');
  let shown = visibleCount();
  if (shown < items.length) {
    more.innerHTML = `+${items.length}${icon('chevron')}`;
    shown = visibleCount();
    more.innerHTML = `+${items.length-shown}${icon('chevron')}`;
  }
  items.slice(shown).forEach(item => item.hidden = true);
  preview.hidden = !shown;
}
function renderCounts() {
  const stats = diagramStatistics(active()), signature = JSON.stringify(stats);
  $('diagram-stats').hidden = false;
  if (signature === lastStatistics) return;
  lastStatistics = signature;
  $('counts').textContent = `Фигуры: ${stats.nodeTotal} · Связи: ${stats.edgeTotal}`;
  $('diagram-stats').setAttribute('aria-label',`Статистика диаграммы. Фигуры: ${stats.nodeTotal}, связи: ${stats.edgeTotal}. Открыть полную статистику`);
  $('count-types').innerHTML = stats.nodes.map(({label,count}) => `<span>${esc(label)}: <b>${count}</b></span>`).join('');
  $('counts-more').innerHTML = icon('chevron');
  fitCounts();
}
$('diagram-stats').onclick = () => {
  const d = active();
  if (!d) return;
  const stats = diagramStatistics(d);
  const rows = (items,empty) => items.length ? items.map(({label,count}) =>
    `<li><span>${esc(label)}</span><strong>${count}</strong></li>`).join('') : `<li class="stats-empty">${empty}</li>`;
  modal('Статистика диаграммы',`<p class="stats-title">${esc(d.title)}</p>
    <div class="stats-totals"><div><span>Фигуры</span><strong>${stats.nodeTotal}</strong></div><div><span>Связи</span><strong>${stats.edgeTotal}</strong></div></div>
    <h3 class="stats-heading">Типы фигур (${stats.nodes.length})</h3><ul class="stats-list">${rows(stats.nodes,'Нет фигур')}</ul>
    <h3 class="stats-heading">Типы связей (${stats.edges.length})</h3><ul class="stats-list">${rows(stats.edges,'Нет связей')}</ul>`);
};
function fit() {
  if (!active() || canvas.hidden) return;
  const {x,y,w,h} = bounds(active());
  const {width,height} = canvas.getBoundingClientRect();
  const s = Math.min(1.13, (width-46)/w, (height-(active().notation === 'idef0' ? 100 : 64))/h);
  view = {s: Math.max(.02,s), x: (width-w*s)/2-x*s, y: (height-h*s)/2-y*s-10 };
  renderScene();
  fitCounts();
}
function zoom(s, x = canvas.clientWidth/2, y = canvas.clientHeight/2) {
  s = Math.max(.02,Math.min(3,s));
  const ratio = s/view.s;
  view = {s,x:x-(x-view.x)*ratio,y:y-(y-view.y)*ratio};
  renderScene();
}
const field = (name,label,value,kind='text',extra='') =>
  `<label class="field"><span>${label}</span><input data-field="${name}" type="${kind}" value="${esc(value)}" ${extra}></label>`;
const selectField=(name,label,values,current)=>`<label class="field"><span>${label}</span><select data-field="${name}">${Object.entries(values).map(([v,l])=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
const flagField=(name,label,value)=>`<label class="switch">${label}<input type="checkbox" data-field="${name}" ${value?'checked':''}></label>`;
function notationInspector(d,n){
  let html='';
  if(d.notation==='bpmn'){
    if(n.type==='task')html+=selectField('taskKind','Тип задачи',taskKinds,n.taskKind??'abstract');
    if(n.type==='subprocess')html+=selectField('subprocessKind','Тип подпроцесса',subprocessKinds,n.subprocessKind??'standard');
    if(bpmnActivities.has(n.type))html+=selectField('loopKind','Цикл',loopKinds,n.loopKind??'none')+flagField('compensation','Компенсация',n.compensation);
    if(bpmnEvents.has(n.type))html+=selectField('eventKind','Триггер события',eventKinds,n.eventKind??'none');
    if(n.type==='intermediate')html+=selectField('eventDirection','Поведение события',eventDirections,n.eventDirection??'catch');
    if(['start','boundaryEvent'].includes(n.type))html+=flagField('interrupting','Прерывающее событие',n.interrupting!==false);
    if(n.type==='boundaryEvent'){
      const options={'':'Не привязано',...Object.fromEntries(d.nodes.filter(n=>bpmnActivities.has(n.type)).map(n=>[n.id,n.label||n.id]))};
      html+=selectField('attachedTo','Привязка к операции',options,n.attachedTo??'');
      if(!n.attachedTo)html+='<p class="inspector-hint">Разместите на границе задачи или выберите операцию.</p>';
    }
    if(n.type==='data')html+=selectField('dataKind','Тип объекта данных',dataKinds,n.dataKind??'none');
  }
  if(d.notation==='epc'&&n.type==='role')html+=selectField('epcOrgKind','Вид оргединицы',epcOrgKinds,n.epcOrgKind??'position');
  return html?'<div class="property-group">Параметры нотации</div>'+html:'';
}
function renderPalette(){
  const d=active(),q=$('palette-filter').value.trim().toLocaleLowerCase('ru');
  if(!d)return;
  const items=Object.entries(types[d.notation].shapes).filter(([id,[label]])=>id.toLowerCase().includes(q)||label.toLocaleLowerCase('ru').includes(q));
  $('palette').innerHTML=items.map(([type,[label,w,h,fill]])=>`<button type="button" class="shape-button" draggable="true" data-shape="${type}" title="${esc(label)}"><svg viewBox="-4 -4 ${w+8} ${h+8}" aria-hidden="true">${shape({type,w,h,fill},false,true)}</svg>${esc(label)}</button>`).join('')||'<p class="hint">Элементы не найдены.</p>';
}
function closestBoundaryHost(d,node){
  const cx=node.x+node.w/2,cy=node.y+node.h/2,tolerance=Math.max(20,node.w/2+8);
  const hits=d.nodes.filter(n=>bpmnActivities.has(n.type)&&cx>=n.x-tolerance&&cx<=n.x+n.w+tolerance&&cy>=n.y-tolerance&&cy<=n.y+n.h+tolerance)
    .map(n=>[n,Math.min(Math.abs(cx-n.x),Math.abs(cx-n.x-n.w),Math.abs(cy-n.y),Math.abs(cy-n.y-n.h))]).filter(([,distance])=>distance<=tolerance).sort((a,b)=>a[1]-b[1]);
  return hits[0]?.[0]?.id;
}

// The fields and grip work with the visible rectangle. Convert to the minimum size
// measured from frameOrigin, since automatic content padding can extend left/up.
function setIdefFrameSize(d,w,h,frame=bounds(d)) {
  const base=d.frameOrigin??idefSheet;
  d.frameSize={
    w:clamp(w+frame.x-base.x,idefSheet.w,idefFrameSizeLimit),
    h:clamp(h+frame.y-base.y,idefSheet.h,idefFrameSizeLimit)
  };
}
function renderInspector() {
  const d = active();
  if (!d) return;
  const n = d.nodes.find(n => n.id === selected);
  const e = d.edges.find(e => e.id === selected);
  const org = d.notation === 'org', idef = d.notation === 'idef0';
  const title = n ? types[d.notation].shapes[n.type][0] : e ? 'Связь' : 'Диаграмма';
  let content = `<div class="inspector-card"><span class="tile">${icon(n ? 'box' : e ? 'link' : types[d.notation].icon)}</span>${title}</div>`;
  if (n) {
    const target = processTarget(n),linked=catalogObjects.find(o=>o.id===n.objectId),displayed=withProcessDetails(d).nodes.find(x=>x.id===n.id);
    content += `<label class="field"><span>${n.type === 'text' ? 'Текст' : 'Название'}</span><textarea data-field="label" maxlength="240" ${target||linked ? 'readonly' : ''}>${esc(displayed?.label ?? n.label)}</textarea></label>` +
      (org ? `<label class="field"><span>Тип</span><select data-field="type">${Object.entries(types.org.shapes).map(([id,[label]]) => `<option value="${id}" ${id === n.type ? 'selected' : ''}>${label}</option>`).join('')}</select></label>` :
        ['boundary','text'].includes(n.type) ? '' : field('code','Код',displayed?.code ?? n.code,'text',idef || target || linked ? 'readonly' : 'maxlength="36"')) +
      '<div class="property-group">Положение и размер</div><div class="fields-grid">' +
      field('x','X',n.x,'number','min="-100000" max="100000" step="any"') + field('y','Y',n.y,'number','min="-100000" max="100000" step="any"') +
      field('w','Ширина',n.w,'number','min="20" max="4000" step="any"') + field('h','Высота',n.h,'number','min="20" max="4000" step="any"') + '</div>';
    content += notationInspector(d,n);
    if (idef && n.type === 'activity') content += `<button type="button" class="button subtle" data-action="decompose">${icon('flow')}${childOf(d.id,n.id) ? 'Открыть декомпозицию' : 'Декомпозировать'}</button>`;
    if (isProcessNode(n.type)) {
      if (target) content += `<button type="button" class="button subtle" data-action="open-process">${icon('flow')}Открыть процесс</button>`;
      else if (n.processId) content += '<p class="inspector-hint">Связанный процесс недоступен.</p>';
      content += `<button type="button" class="button subtle" data-action="select-process">${target ? 'Сменить процесс' : 'Связать с процессом'}</button>`;
    }
  } else if (e) {
    const output = idef && (e.to === null || d.nodes.some(n => n.id === e.to && ['boundary','externalReference'].includes(n.type)));
    const epc = d.notation === 'epc', roleLink = epc && isRoleLink(d,e.from,e.to);
    const kinds = Object.entries(edgeKinds[d.notation]).filter(([id]) =>
      (!idef || (id === 'output') === output || id === e.kind) && (!epc || roleLink || !Object.hasOwn(epcRoleKinds,id)));
    content += field('label','Подпись',e.label,'text','maxlength="120"' + (idef ? ' required' : '')) +
      `<label class="field"><span>Тип связи</span><select data-field="kind">${kinds.map(([id,label]) => `<option value="${id}" ${id === e.kind ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`;
    if (idef) {
      content += flagField('fromTunnel','Тоннель у начала',e.fromTunnel)+flagField('toTunnel','Тоннель у конца',e.toTunnel);
      content += '<p class="inspector-hint">Перетащите подпись, чтобы поменять её положение. Концы стрелки можно перемещать отдельно.</p>';
      if (e.labelOffset) content += '<button type="button" class="button subtle" data-action="reset-label">Вернуть подпись</button>';
    }
    if (org || idef) {
      content += '<p class="inspector-hint">Потяните за отрезок между углами связи. Горизонтальные отрезки двигаются вверх и вниз, вертикальные — влево и вправо.</p>';
      if (e.waypoints?.length) content += '<button type="button" class="button subtle" data-action="reset-route">Автоматический маршрут</button>';
    }
  } else {
    const displayed=hydrateDiagram(d,catalogObjects),linked=catalogObjects.some(o=>o.id===d.objectId);
    content += field('title','Название',displayed.title,'text',linked?'readonly':'maxlength="160"') + field('notation','Нотация',types[d.notation].label,'text','readonly') +
      field('code','Код процесса',processCode(displayed),'text',idef||linked ? 'readonly' : 'maxlength="36"') +
      '<div class="property-group">Отображение</div>' +
      `<label class="switch">Показывать сетку<input type="checkbox" data-display="grid" ${grid ? 'checked' : ''}></label>` +
      `<label class="switch">Привязка к сетке<input type="checkbox" data-display="snap" ${snap ? 'checked' : ''}></label>` +
      `<label class="switch">Магниты к фигурам<input type="checkbox" data-display="magnets" ${magnets ? 'checked' : ''}></label>` +
      (org ? `<label class="switch">Двигать дочерние блоки<input type="checkbox" data-display="org-children" ${moveOrgChildren ? 'checked' : ''}></label>` : '');
    if (idef) {
      const frame=bounds(d);
      content+='<div class="property-group">Размер рамки IDEF0</div><div class="fields-grid">'+
        field('frameWidth','Ширина',Math.round(frame.w*1000)/1000,'number','min="814.696" max="220000" step="any"')+
        field('frameHeight','Высота',Math.round(frame.h*1000)/1000,'number','min="567.733" max="220000" step="any"')+'</div>'+
        '<p class="inspector-hint">Увеличьте лист вручную или потяните маркер в правом нижнем углу рамки. Если элементы не помещаются, лист автоматически расширяется.</p>'+
        (d.frameSize?'<button type="button" class="button subtle" data-action="reset-frame">Автоматический размер</button>':'');
    }
    if (folders.length && !d.parent) {
      content += '<div class="property-group">Размещение</div>' +
        `<label class="field"><span>Папка</span><select data-field="folderId"><option value="">Без папки</option>${folders.map(f => `<option value="${f.id}" ${d.folderId === f.id ? 'selected' : ''}>${esc(f.title)}</option>`).join('')}</select></label>`;
    }
    content += `<button type="button" class="button danger" data-action="delete-diagram">${icon('trash')}Удалить диаграмму</button>`;
  }
  if(!e&&compatibleObjectTypes(d.notation,n).length){const o=catalogObjects.find(o=>o.id===(n??d).objectId);content+=`<button type="button" class="button subtle" data-action="catalog-link">${o?'Объект справочника: '+esc(o.name):'Связать со справочником'}</button>`;if((n??d).objectId&&!o)content+='<p class="inspector-hint">Связанный объект пока отсутствует.</p>';}
  const scope = n ? 'node' : e ? 'edge' : 'diagram';
  if (reportKeys(d.notation,scope,n?.type).length) content +=
    '<button type="button" class="button subtle" data-action="report-properties">Данные для отчётов</button>';
  if (supportedSimulation(d) && (!n || operationTypes.has(n.type) || gatewayTypes.has(n.type))) content += '<button type="button" class="button subtle" data-action="simulation-properties">Параметры имитации</button>';
  if (n || e) content += `<button type="button" class="button danger" data-action="remove">${icon('trash')}Удалить</button>`;
  $('inspector').innerHTML = content;
}
function remove() {
  if (!selected || sourceDirty()) return;
  if (childOf(activeId,selected)) { toast('У блока есть диаграмма декомпозиции.'); return; }
  const id = selected; selected = null;
  mutate(d => {
    const detached = new Set(d.edges.filter(e => [e.id,e.from,e.to].includes(id)).flatMap(e => [e.from,e.to]));
    if (d.notation === 'idef0' && d.nodes.some(n => n.id === id && n.type === 'activity')) {
      for (const e of d.edges.filter(e => e.to === id || e.from === id)) {
        const geometry = idefGeometry(d,e);
        const name = e.from === id ? 'from' : 'to';
        const {xy:[x,y],side} = geometry[name];
        applyEnd(e,name,{free:{x,y,side}});
      }
    }
    d.nodes = d.nodes.filter(n => n.id !== id);
    for (const n of d.nodes) {if (n.report?.laneId === id) delete n.report.laneId; if(n.attachedTo===id){delete n.attachedTo;delete n.attachmentSide;delete n.attachmentT;}}
    d.edges = d.edges.filter(e => ![e.id,e.from,e.to].includes(id));
    if (d.notation === 'idef0') d.nodes = d.nodes.filter(n => n.type !== 'boundary' || !detached.has(n.id) ||
      d.edges.some(e => e.to === n.id || e.from === n.id));
  });
}
function action(a) {
  if (!active()) return;
  if (['select','pan','link'].includes(a)) setTool(a);
  if (['undo','redo'].includes(a)) history(a);
  if (a === 'fit') fit();
  if (a === 'in') zoom(view.s*1.2);
  if (a === 'out') zoom(view.s/1.2);
  if (a === 'actual') zoom(1);
  if (a === 'remove') remove();
  if (a === 'decompose') void decompose(selected);
  if (a === 'open-process' || a === 'select-process') {
    const node = active().nodes.find(n => n.id === selected && isProcessNode(n.type));
    if (node) openProcess(node,a === 'select-process');
  }
  if (a === 'report-properties') editReportProperties();
  if (a === 'catalog-link') void catalogDialog(true);
  if (a === 'simulation-properties') simulationProperties(selected);
  if (a === 'delete-diagram') deleteDiagram();
  if (a === 'reset-label') {
    const edge = active().edges.find(e => e.id === selected);
    if (edge?.labelOffset) mutate(() => { delete edge.labelOffset; });
  }
  if (a === 'reset-frame' && active().notation==='idef0' && active().frameSize) {
    mutate(d=>{delete d.frameSize;});fit();
  }
  if (a === 'reset-route') {
    const edge = active().edges.find(e => e.id === selected);
    if (edge?.waypoints) mutate(() => { delete edge.waypoints; });
  }
  if (a === 'grid') { grid = !grid; renderInspector(); renderToolbar(); renderScene(); }
}
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if(b?.closest('#catalog-panel,.validation-panel,.versions-panel'))return;
  if (b?.dataset.action) action(b.dataset.action);
  if (b?.dataset.library) { void libraryAction(b.dataset.library); return; }
  if (b?.dataset.diagram) {
    if (b.closest('#diagrams') && (multiSelect || e.ctrlKey || e.metaKey || e.shiftKey)) {
      selectLibraryRow(b.dataset.diagram,e);
    } else {
      rangeStart = b.dataset.diagram;
      choose(b.dataset.diagram);
    }
  }
  if (b?.dataset.toggle) {
    const key = b.dataset.toggle;
    if (collapsed.has(key)) collapsed.delete(key);
    else collapsed.add(key);
    localStorage.setItem('freestudio-collapsed',JSON.stringify([...collapsed]));
    renderList();
  }
  if (b?.dataset.shape && active() && !sourceDirty()) {
    if (mode === 'code') setMode('visual');
    setTool('place');
    placing = b.dataset.shape;
  }
});
$('inspector').addEventListener('change', e => {
  const input = e.target, key = input.dataset.field;
  if (input.dataset.display === 'grid') { grid = input.checked; renderScene(); renderToolbar(); return; }
  if (input.dataset.display === 'snap') { snap = input.checked; return; }
  if (input.dataset.display === 'magnets') { magnets = input.checked; return; }
  if (input.dataset.display === 'org-children') { moveOrgChildren = input.checked; return; }
  if (!key || input.readOnly || !active()) return;
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); renderInspector(); return; }
  if (!input.checkValidity() || (input.type === 'number' && input.value === '') ||
      ((key === 'title' || input.required) && !input.value.trim())) {
    if (input.required) toast('У стрелки IDEF0 должна быть подпись.');
    renderInspector(); return;
  }
  if (['frameWidth','frameHeight'].includes(key)&&active().notation==='idef0'){
    mutate(d=>{const frame=bounds(d);setIdefFrameSize(d,key==='frameWidth'?Number(input.value):frame.w,key==='frameHeight'?Number(input.value):frame.h,frame);});
    fit();return;
  }
  mutate(d => {
    const target = ['title','folderId'].includes(key) || (key === 'code' && !selected) ? d : [...d.nodes,...d.edges].find(item => item.id === selected);
    if (key === 'w' || key === 'h') {
      const size = {...target,[key]:Number(input.value)};
      if (squareShape(target)) size.w = size.h = size[key];
      resizeShape(target,size);
      return;
    }
    const group = target.type && ['x','y'].includes(key) ? movingGroup(d,target) : null;
    const before = target[key];
    if(key==='attachedTo'){attachBoundaryEvent(d,target,input.value);return;}
    target[key] = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.required ? input.value.trim() : input.value;
    if(target.type==='boundaryEvent'&&['x','y'].includes(key)&&target.attachedTo)attachBoundaryEvent(d,target,target.attachedTo);
    if ((key === 'folderId' || (target === d && key === 'code')) && !target[key]) delete target[key];
    if (group) translateGroup(group,key === 'x' ? target.x-before : 0,key === 'y' ? target.y-before : 0);
    if (key === 'type' && d.notation === 'org') target.fill = types.org.shapes[target.type][3];
    if (key === 'kind' && d.notation === 'idef0') {
      if (target.kind !== 'output' && d.nodes.some(n => n.id === target.to && n.type === 'activity')) {
        target.toPort = { side:idefSide[target.kind], t:.5 };
      }
    }
    if (key === 'kind' && d.notation === 'epc' && Object.hasOwn(epcObjectKinds,target.kind)) {if(!target.label.trim()||edgeKinds.epc[before]===target.label)target.label=epcObjectKinds[target.kind];}
    if (key === 'kind' && d.notation === 'epc' && Object.hasOwn(epcRoleKinds,target.kind)) {
      if (!target.label.trim() || epcRoleKinds[before] === target.label) target.label = epcRoleKinds[target.kind];
    }
  });
});

const point = e => {
  const r = canvas.getBoundingClientRect();
  return {x:e.clientX-r.left,y:e.clientY-r.top};
};
const align = n => snap ? Math.round(n/18)*18 : Math.round(n);
const world = p => ({ x:(p.x-view.x)/view.s, y:(p.y-view.y)/view.s });
const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
function alignNode(n, position, free) {
  const result = {}, found = [];
  const container = isContainer(n.type);
  const peers = active().nodes.filter(other => other.id !== n.id &&
    container === isContainer(other.type));
  for (const [axis,size,opposite,span] of [['x','w','y','h'],['y','h','x','w']]) {
    let best;
    if (magnets && !free) for (const other of peers) {
      const anchors = [[0,0],[.5,.5],[1,1],[0,1],[1,0]];
      if (axis === 'x' && n.type === 'vadFunction' && other.type === n.type &&
          n.h === other.h && vadInset(n) === vadInset(other)) {
        anchors.push([0,1-vadInset(other)/other.w],[1-vadInset(n)/n.w,0]);
      }
      for (const [own,theirs] of anchors) {
        const line = other[axis]+theirs*other[size];
        const target = line-own*n[size];
        const distance = Math.abs(position[axis]-target)*view.s;
        if (distance > 8 || (best && distance >= best.distance)) continue;
        best = { target,line,distance,other };
      }
    }
    result[axis] = clamp(best ? best.target : free ? Math.round(position[axis]) : align(position[axis]),-100000,100000);
    if (best) found.push({ axis, opposite, span, line:best.line, other:best.other });
  }
  guides = found.map(({axis,opposite,span,line,other}) => ({
    axis,line,
    start:Math.min(other[opposite],result[opposite])-12,
    end:Math.max(other[opposite]+other[span],result[opposite]+n[span])+12,
  }));
  return result;
}
function linkCandidate(p, role = null, exclude = null) {
  const d = active(), idef = d.notation === 'idef0';
  const gap = 13/view.s;
  for (const n of [...d.nodes].reverse().sort((a,b)=>Number(isContainer(a.type))-Number(isContainer(b.type)))) {
    if (n.id === exclude || ['lane','pool','text'].includes(n.type) || (idef&&n.type==='annotation') ||
        (['boundary','externalReference'].includes(n.type) && d.edges.some(e => e.to === n.id || e.from === n.id))) continue;
    if (p.x < n.x-gap || p.x > n.x+n.w+gap || p.y < n.y-gap || p.y > n.y+n.h+gap) continue;
    const ports = portSides.flatMap(side => portStops(n,side).map(t => {
      const port = {side,t};
      const xy = portPoint(n,port);
      const endRole = idef && n.type === 'activity' ? side === 'right' ? 'from' : 'to' : role;
      return {port,xy,role:endRole,distance:Math.hypot(p.x-xy[0],p.y-xy[1])*view.s};
    })).sort((a,b) => a.distance-b.distance);
    const compatible = ports.filter(port => !role || port.role === role);
    const closest = compatible[0];
    if (!closest || isContainer(n.type)&&closest.distance>13) continue;
    return {node:n,...closest,ports:compatible,ready:closest.distance <= 13};
  }
  if (idef) {
    const f = bounds(d);
    for (const side of portSides) {
      const endRole = side === 'right' ? 'to' : 'from';
      if (role && endRole !== role) continue;
      const t = clamp(side === 'left' || side === 'right' ? (p.y-f.y)/(f.h-f.footer) : (p.x-f.x)/f.w,0,1);
      const xy = framePoint(f,side,t);
      if (Math.hypot(p.x-xy[0],p.y-xy[1]) > gap) continue;
      return {xy,port:{side:oppositeSide[side]},free:{frame:side,t},role:endRole,ports:[],ready:true};
    }
  }
  return null;
}
const otherEnd = name => name === 'from' ? 'to' : 'from';
function freeCandidate(p, anchor) {
  const side = oppositeSide[anchor.port.side];
  const x = clamp(p.x,-100000,100000), y = clamp(p.y,-100000,100000);
  return {xy:[x,y],port:{side},free:{x,y,side},role:otherEnd(anchor.role),ports:[],ready:true};
}
function applyEnd(edge,name,target) {
  edge[name] = target.node?.id ?? null;
  delete edge[name+'Port'];
  delete edge[name+'Free'];
  if (target.node) edge[name+'Port'] = target.port;
  else edge[name+'Free'] = target.free;
}
function flowKind(edge) {
  if (edge.toFree?.frame === 'right') return 'output';
  return idefKind[edge.toPort?.side] ?? idefKind[edge.fromFree?.frame] ?? edge.kind ?? 'output';
}
function retarget(ended,target) {
  const d = active(), edge = d.edges.find(e => e.id === ended.edgeId);
  if (!edge || !target) return;
  const old = edge[ended.end];
  mutate(diagram => {
    applyEnd(edge,ended.end,target);
    edge.kind = flowKind(edge);
    if (old && old !== edge[ended.end] && !diagram.edges.some(e => e.from === old || e.to === old)) {
      diagram.nodes = diagram.nodes.filter(n => n.id !== old || n.type !== 'boundary');
    }
  });
}
function isRoleLink(d,from,to) {
  const a = d.nodes.find(n => n.id === from)?.type, b = d.nodes.find(n => n.id === to)?.type;
  return (a === 'role' && ['function','process','interface'].includes(b)) || (b === 'role' && ['function','process','interface'].includes(a));
}
function targetAt(p, anchor, role, exclude) {
  const target = linkCandidate(p,role,exclude);
  if (target?.ready) return target;
  const inside = active().nodes.some(n => !['lane','boundary','text'].includes(n.type) &&
    p.x >= n.x && p.x <= n.x+n.w && p.y >= n.y && p.y <= n.y+n.h);
  return active().notation === 'idef0' && !inside ? freeCandidate(p,anchor) : null;
}
function containerContents(d,node) {
  if (!isContainer(node.type)) return [];
  return d.nodes.filter(n => n.id !== node.id && n.x >= node.x && n.y >= node.y &&
    n.x+n.w <= node.x+node.w && n.y+n.h <= node.y+node.h)
    .map(n => ({node:n,x:n.x,y:n.y}));
}
function movingGroup(d,node) {
  if (d.notation !== 'org' || !moveOrgChildren || node.type==='orgGroup') return {nodes:containerContents(d,node),routes:[]};
  const ids = new Set([node.id]), children = new Map();
  for (const edge of d.edges) {
    if (edge.kind !== 'hierarchy') continue;
    const siblings = children.get(edge.from) ?? [];
    siblings.push(edge.to);
    children.set(edge.from,siblings);
  }
  for (const id of ids) for (const child of children.get(id) ?? []) ids.add(child);
  return {
    nodes:d.nodes.filter(n => n.id !== node.id && ids.has(n.id)).map(node => ({node,x:node.x,y:node.y})),
    routes:d.edges.filter(e => e.waypoints && ids.has(e.from) && ids.has(e.to)).map(edge => ({edge,points:edge.waypoints})),
  };
}
function translateGroup({nodes,routes},dx,dy) {
  translateContents(nodes,dx,dy);
  for (const {edge,points} of routes) {
    edge.waypoints = points.map(({x,y}) => ({x:clamp(x+dx,-waypointLimit,waypointLimit),y:clamp(y+dy,-waypointLimit,waypointLimit)}));
  }
}
function translateContents(items,dx,dy) {
  for (const item of items) {
    item.node.x = clamp(item.x+dx,-100000,100000);
    item.node.y = clamp(item.y+dy,-100000,100000);
  }
}
function squareShape(n) {
  return isSquareShape(n.type);
}
function resizeShape(node,{x,y,w,h}) {
  Object.assign(node,{x,y,w,h});
}
function resizeBox(gesture,p,free) {
  const {box,corner,node} = gesture;
  const west = corner.endsWith('w'), north = corner.startsWith('n');
  const dx = (p.x-gesture.p.x)/view.s, dy = (p.y-gesture.p.y)/view.s;
  const delta = n => free ? Math.round(n) : align(n);
  let w = clamp(box.w+delta(west ? -dx : dx),20,4000);
  let h = clamp(box.h+delta(north ? -dy : dy),20,4000);
  if (squareShape(node)) w = h = Math.abs(dx) >= Math.abs(dy) ? w : h;
  return {x:clamp(west ? box.x+box.w-w : box.x,-100000,100000),
    y:clamp(north ? box.y+box.h-h : box.y,-100000,100000),w,h};
}
function canvasOverlay() {
  let html = guides.map(({axis,line,start,end}) => axis === 'x' ?
    `<path d="M${line} ${start}V${end}" stroke="#d550a2" stroke-width="1" vector-effect="non-scaling-stroke"/>` :
    `<path d="M${start} ${line}H${end}" stroke="#d550a2" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('');
  const dot = ([x,y],size,fill) => `<circle cx="${x}" cy="${y}" r="${size/view.s}" fill="${fill}" stroke="#4355d4" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
  const idef = active().notation === 'idef0';
  const edge = active().edges.find(e => e.id === selected);
  const origin = drag?.end ? drag.anchor : linkFrom;
  if (origin && pointer) {
    const target = hover?.ready ? hover : freeCandidate(pointer,origin);
    const [a,b] = origin.role === 'to' ? [target,origin] : [origin,target];
    const points = orthogonal(a.xy,b.xy,a.port.side,b.port.side);
    html += `<path d="${idef ? roundedPath(points) : linePath(points)}" fill="none" stroke="#4355d4" vector-effect="non-scaling-stroke" stroke-width="2" marker-end="url(#${idef?'idef-arrow':'arrow'})"/>`;
    html += dot(origin.xy,4,'#4355d4');
  }
  if (hover && (tool === 'link' || drag?.end)) {
    html += hover.ports.map(p => dot(p.xy,3,'#fff')).join('');
    if (hover.ready) html += dot(hover.xy,5,origin ? '#4355d4' : '#fff');
  }
  let handles = '';
  if(idef&&tool==='select'&&!selected&&!drag?.sheet){
    const f=bounds(active()),r=5/view.s,x=f.x+f.w,y=f.y+f.h;
    handles+=`<g data-frame-resize="se" style="cursor:nwse-resize" aria-label="Изменить размер рамки"><title>Изменить размер рамки IDEF0</title><rect x="${x-2*r}" y="${y-2*r}" width="${4*r}" height="${4*r}" fill="transparent"/><rect x="${x-r}" y="${y-r}" width="${2*r}" height="${2*r}" fill="#fff" stroke="#4355d4" vector-effect="non-scaling-stroke" pointer-events="none"/></g>`;
  }
  const node = active().nodes.find(n => n.id === selected);
  if (node && tool === 'select' && !drag?.node && !drag?.sheet && !drag?.resize) {
    const radius = 4/view.s;
    for (const [corner,x,y] of [['nw',node.x,node.y],['ne',node.x+node.w,node.y],['sw',node.x,node.y+node.h],['se',node.x+node.w,node.y+node.h]]) {
      handles += `<g class="resize-handle" data-resize="${corner}"><rect x="${x-2*radius}" y="${y-2*radius}" width="${4*radius}" height="${4*radius}" fill="transparent"/><rect x="${x-radius}" y="${y-radius}" width="${2*radius}" height="${2*radius}" fill="#fff" stroke="#4355d4" vector-effect="non-scaling-stroke" pointer-events="none"/></g>`;
    }
  }
  if (edge && tool === 'select' && (idef || active().notation === 'org')) {
    const {points} = idef ? idefGeometry(active(),edge) : orgGeometry(active(),edge);
    handles += points.slice(1).map(([x,y],i) => {
      const [px,py] = points[i];
      if (x === px && y === py) return '';
      return `<path class="segment-handle" data-segment="${i}" data-axis="${x === px ? 'x' : 'y'}" d="M${px} ${py}L${x} ${y}" vector-effect="non-scaling-stroke"/>`;
    }).join('');
    handles += points.map(([x,y]) => `<circle class="segment-corner" cx="${x}" cy="${y}" r="${3.5/view.s}" vector-effect="non-scaling-stroke"/>`).join('');
  }
  if (edge && idef && tool === 'select' && !drag?.end) {
    const geometry = idefGeometry(active(),edge);
    handles += ['from','to'].map(end => {
      const [x,y] = geometry[end].xy;
      return `<g class="arrow-handle" data-end="${end}"><circle cx="${x}" cy="${y}" r="${10/view.s}" fill="transparent"/>${dot([x,y],5,'#fff')}</g>`;
    }).join('');
  }
  return `<g pointer-events="none">${html}</g>${handles}`;
}
function finishLink(origin,target) {
  const d = active(), id = uid(), idef = d.notation === 'idef0';
  if (!target || origin.node?.id && origin.node.id === target.node?.id) return;
  let [from,to] = origin.role === 'to' ? [target,origin] : [origin,target];
  const epcRole = d.notation === 'epc' && isRoleLink(d,from.node?.id,to.node?.id);
  if (epcRole && to.node.type === 'role') [from,to] = [to,from];
  if (idef && ['boundary','externalReference'].includes(from.node?.type) && ['boundary','externalReference'].includes(to.node?.type)) return;
  const a=from.node?.type,b=to.node?.type;
  let kind=Object.keys(edgeKinds[d.notation])[0];
  if(d.notation==='bpmn'){
    if([a,b].includes('risk'))kind='riskInfluence';
    else if([a,b].some(t=>['collapsedPool','externalPool'].includes(t)))kind='message';
    else if([a,b].some(t=>functionalShapes.has(t)||t==='annotation'))kind='association';
  }
  if(d.notation==='epc'&&!epcRole&&(!epcFlowShapes.has(a)||!epcFlowShapes.has(b)))kind=[a,b].includes('risk')?'riskInfluence':'association';
  if(d.notation==='vad'&&![a,b].every(t=>['vadFunction','vadGroup'].includes(t)))kind='association';
  if(d.notation==='org'&&b==='orgRole')kind='assignment';
  if(d.notation==='org'&&b==='orgGroup')kind='membership';
  const edge = {id,kind,label:''};
  applyEnd(edge,'from',from); applyEnd(edge,'to',to);
  if (idef) {
    delete edge.kind;
    edge.kind = flowKind(edge);
  }
  const create = label => {
    selected = id;
    setTool('select');
    mutate(diagram => diagram.edges.push({...edge,label}));
    canvas.focus();
  };
  if (epcRole) {
    modal('Связь исполнителя',`<form id="role-form"><label class="field"><span>Тип связи</span>
      <select id="role-kind" autofocus>${Object.entries(epcRoleKinds).map(([id,label]) => `<option value="${id}">${label}</option>`).join('')}</select>
      </label><div class="dialog-actions"><button class="button primary" type="submit">Создать связь</button></div></form>`);
    $('role-form').onsubmit = e => {
      e.preventDefault();
      if (active() !== d || !d.nodes.includes(from.node) || !d.nodes.includes(to.node)) { dialog.close(); return; }
      edge.kind = $('role-kind').value;
      dialog.close();
      create(epcRoleKinds[edge.kind]);
    };
    return;
  }
  if (!idef) { create(''); return; }
  const boundary = [from.node,to.node].find(n => n?.type === 'boundary');
  const initialLabel = boundary?.label === types.idef0.shapes.boundary[0] ? '' : boundary?.label ?? '';
  modal('Стрелка IDEF0',`<form id="flow-form"><p>${edgeKinds.idef0[edge.kind]}</p>${field('flow-label','Подпись',initialLabel,
    'text','id="flow-label" maxlength="120" required autofocus')}<div class="dialog-actions"><button class="button primary" type="submit">Создать стрелку</button></div></form>`);
  const input = $('flow-label');
  input.select();
  input.oninput = () => input.setCustomValidity('');
  $('flow-form').onsubmit = e => {
    e.preventDefault();
    const label = input.value.trim();
    if (!label) {
      input.setCustomValidity('Введите подпись стрелки.');
      input.reportValidity();
      return;
    }
    if (active() !== d || (from.node && !d.nodes.includes(from.node)) ||
        (to.node && !d.nodes.includes(to.node))) { dialog.close(); return; }
    dialog.close();
    create(label);
  };
}
function add(type, p) {
  const d = active();
  if (!Object.hasOwn(types[d.notation].shapes,type)) return;
  if (type === 'activity' && idefPage(d) === 'A-0' && d.nodes.some(n => n.type === 'activity')) {
    toast('На листе A-0 один блок. Откройте его декомпозицию для добавления операций.');
    return;
  }
  const code = type === 'activity' ? nextIdefCode(d) : '';
  const n = makeNode(d.notation,type,type === 'text' ? 'Комментарий' : types[d.notation].shapes[type][0],0,0,uid(),code);
  const position = world(p);
  if (type === 'lane') {
    const lane = d.nodes.filter(n => n.type === 'lane').sort((a,b) =>
      Math.abs(position.y-a.y-a.h/2)-Math.abs(position.y-b.y-b.h/2))[0];
    if (lane) { n.w = lane.w; n.h = lane.h; }
  }
  Object.assign(n,alignNode(n,{x:position.x-n.w/2,y:position.y-n.h/2}));
  guides = [];
  setTool('select');
  if (isProcessNode(type) && !['subprocess','externalPool','collapsedPool'].includes(type)) { selectProcess(n,true); return; }
  selected = n.id;
  mutate(d => {d.nodes.push(n);if(type==='boundaryEvent'){const host=closestBoundaryHost(d,n);if(host)attachBoundaryEvent(d,n,host);}});
}
$('palette').addEventListener('dragstart', e => {
  if (active() && mode === 'visual' && e.target.dataset.shape) {
    e.dataTransfer.setData('application/freestudio-shape',e.target.dataset.shape);
    e.dataTransfer.effectAllowed = 'copy';
  } else e.preventDefault();
});
canvas.addEventListener('dragover', e => {
  if (e.dataTransfer.types.includes('application/freestudio-shape')) e.preventDefault();
});
canvas.addEventListener('drop', e => {
  e.preventDefault();
  const type = e.dataTransfer.getData('application/freestudio-shape');
  if (active() && type) add(type,point(e));
});
canvas.addEventListener('pointerdown', e => {
  if (!active() || e.target.closest('button') || ![0,1].includes(e.button)) return;
  e.preventDefault(); canvas.focus();
  const p = point(e), n = e.target.closest('[data-node]')?.dataset.node;
  const edge = e.target.closest('[data-edge]')?.dataset.edge;
  const end = e.target.closest('[data-end]')?.dataset.end;
  const corner = e.target.closest('[data-resize]')?.dataset.resize;
  const frameResize = e.target.closest('[data-frame-resize]');
  const edgeLabel = e.target.closest('[data-edge-label]');
  const segment = e.target.closest('[data-segment]');
  if (tool === 'pan' || spacePan || e.button === 1) {
    drag = { p, x:view.x, y:view.y };
  } else if (tool === 'place') {
    add(placing,p); return;
  } else if (tool === 'link') {
    pointer = world(p);
    if (linkFrom) {
      const from = linkFrom;
      const target = targetAt(pointer,from,from.role ? otherEnd(from.role) : null,from.node?.id);
      setTool('link');
      if (target) finishLink(from,target);
      return;
    }
    const candidate = linkCandidate(pointer);
    linkFrom = candidate?.ready ? candidate : null;
    hover = null;
    if (!linkFrom) { renderToolbar(); renderScene(); return; }
    drag = { p, link:true };
  } else if (segment) {
    const connection = active().edges.find(e => e.id === selected);
    const geometry = active().notation === 'idef0' ? idefGeometry(active(),connection) : orgGeometry(active(),connection);
    drag = {p,segment:Number(segment.dataset.segment),axis:segment.dataset.axis,geometry,connection,
      originalWaypoints:connection.waypoints,previous:clone(active())};
  } else if (frameResize && active().notation==='idef0') {
    selected=null;
    drag={p,frameResize:true,frame:bounds(active()),previous:clone(active())};
  } else if (corner) {
    const node = active().nodes.find(n => n.id === selected);
    drag = {p,resize:true,node,corner,box:{x:node.x,y:node.y,w:node.w,h:node.h},previous:clone(active())};
  } else if (edgeLabel) {
    const connection = active().edges.find(item => item.id === edge);
    selected = edge;
    drag = {p,label:connection,offset:connection.labelOffset ?? {x:0,y:0},previous:clone(active())};
    renderInspector();
  } else if (end) {
    const connection = active().edges.find(e => e.id === selected);
    const fixed = otherEnd(end);
    const anchor = idefGeometry(active(),connection)[fixed];
    drag = {p,end,edgeId:connection.id,exclude:connection[fixed],anchor:{xy:anchor.xy,port:{side:anchor.side},role:fixed}};
  } else if (e.target.closest('[data-frame-handle]')) {
    const d = active(), previous = clone(d);
    drag = {p,previous,sheet:true,origin:d.frameOrigin ?? idefSheet,
      group:{nodes:d.nodes.map(node => ({node,x:node.x,y:node.y})),
        routes:d.edges.filter(e => e.waypoints).map(edge => ({edge,points:edge.waypoints}))},
      loose:d.edges.flatMap(edge => [edge.fromFree,edge.toFree]).filter(free => free && !free.frame)
        .map(free => ({node:free,x:free.x,y:free.y})),
    };
  } else {
    selected = n || edge || null;
    renderInspector(); renderScene();
    if (!n) return;
    const node = active().nodes.find(item => item.id === n);
    drag = { p, x:node.x, y:node.y, node, group:movingGroup(active(),node), previous:clone(active()) };
  }
  renderToolbar(); renderScene();
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (!active()) return;
  const p = point(e);
  if ((tool === 'link' && (!drag || drag.link)) || drag?.end) {
    pointer = world(p);
    hover = linkCandidate(pointer,drag?.end ?? (linkFrom?.role ? otherEnd(linkFrom.role) : null),drag?.exclude ?? linkFrom?.node?.id);
    if (drag && Math.hypot(p.x-drag.p.x,p.y-drag.p.y) >= 3) drag.moved = true;
    renderScene();
    return;
  }
  if (!drag) return;
  const dx = p.x-drag.p.x, dy = p.y-drag.p.y;
  if (!drag.moved && Math.hypot(dx,dy) < 3) return;
  drag.moved = true;
  if (drag.connection) {
    const {axis,geometry,segment,connection,originalWaypoints} = drag;
    const dimension = axis === 'x' ? 0 : 1;
    const initial = geometry.points[segment][dimension];
    const delta = (axis === 'x' ? dx : dy)/view.s;
    const shift = e.altKey ? Math.round(delta) : align(delta);
    const coordinate = clamp(initial+shift,-waypointLimit,waypointLimit);
    if (coordinate === initial) {
      if (originalWaypoints) connection.waypoints = originalWaypoints;
      else delete connection.waypoints;
    } else {
      const points = moveOrgSegment(geometry.points,segment,coordinate);
      if (points.length-2 <= maxWaypoints) {
        connection.waypoints = points.slice(1,-1).map(([x,y]) => ({x,y}));
      }
    }
  } else if (drag.frameResize) {
    const f=drag.frame,delta=v=>e.altKey?Math.round(v):align(v);
    setIdefFrameSize(active(),f.w+delta(dx/view.s),f.h+delta(dy/view.s),f);
  } else if (drag.resize) {
    resizeShape(drag.node,resizeBox(drag,p,e.altKey));
  } else if (drag.label) {
    drag.label.labelOffset = {
      x:clamp(Math.round(drag.offset.x+dx/view.s),-100000,100000),
      y:clamp(Math.round(drag.offset.y+dy/view.s),-100000,100000),
    };
  } else if (drag.node) {
    Object.assign(drag.node,alignNode(drag.node,{ x:drag.x+dx/view.s, y:drag.y+dy/view.s },e.altKey));
    translateGroup(drag.group,drag.node.x-drag.x,drag.node.y-drag.y);
    if(drag.node.type==='boundaryEvent'&&drag.node.attachedTo)attachBoundaryEvent(active(),drag.node,drag.node.attachedTo);
  } else if (drag.sheet) {
    const x = clamp(drag.origin.x+dx/view.s,-100000,100000), y = clamp(drag.origin.y+dy/view.s,-100000,100000);
    active().frameOrigin = {x,y};
    translateGroup(drag.group,x-drag.origin.x,y-drag.origin.y);
    translateContents(drag.loose,x-drag.origin.x,y-drag.origin.y);
  } else { view.x = drag.x+dx; view.y = drag.y+dy; }
  renderScene();
});
canvas.addEventListener('pointerup', e => {
  const ended = drag;
  drag = null;
  guides = [];
  if (ended?.link && ended.moved && linkFrom) {
    const from = linkFrom;
    const target = targetAt(world(point(e)),from,from.role ? otherEnd(from.role) : null,from.node?.id);
    setTool('link');
    if (target) finishLink(from,target);
  } else if (ended?.end) {
    const target = ended.moved && targetAt(world(point(e)),ended.anchor,ended.end,ended.exclude);
    hover = pointer = null;
    if (target) retarget(ended,target);
    renderScene();
  } else if ((ended?.node || ended?.sheet || ended?.label || ended?.connection || ended?.frameResize) && ended.moved) {
    if(ended.node?.type==='boundaryEvent'&&!ended.node.attachedTo){const host=closestBoundaryHost(active(),ended.node);if(host)attachBoundaryEvent(active(),ended.node,host);}
    if (active().notation === 'org' && ended.connection?.waypoints && ended.connection.waypoints !== ended.originalWaypoints) {
      ended.connection.fromPort ??= ended.geometry.from;
      ended.connection.toPort ??= ended.geometry.to;
    }
    previousTap = null;
    commit(ended.previous);
    renderScene();
  } else if (ended?.node && !ended.resize) {
    const now = performance.now(), id = ended.node.id;
    renderScene();
    if (previousTap?.id === id && now-previousTap.time < 450) {
      previousTap = null;
      if (active().notation === 'idef0' && ended.node.type === 'activity') void decompose(id);
      else if (isProcessNode(ended.node.type) && (ended.node.type !== 'subprocess' || ended.node.processId)) openProcess(ended.node);
      else document.querySelector('#inspector textarea')?.focus();
    } else previousTap = { id,time:now };
  } else if (ended?.resize) renderScene();
});
canvas.addEventListener('pointercancel', () => {
  if (drag?.previous) documents.get(activeId).diagram = drag.previous;
  drag = null;
  guides = [];
  linkFrom = hover = pointer = null;
  render();
});
canvas.addEventListener('pointerleave', () => {
  if (tool === 'link' && !drag) { hover = pointer = null; renderScene(); }
});
canvas.addEventListener('wheel', e => {
  if (!active()) return;
  e.preventDefault(); const p = point(e);
  zoom(view.s * Math.exp(-e.deltaY*.0018),p.x,p.y);
}, { passive:false });
document.addEventListener('keydown', e => {
  if (dialog.open || e.target.matches('input,textarea,select') || drag) return;
  if (e.target.closest('#library')) {
    const mod = e.ctrlKey || e.metaKey;
    const actions = {KeyC:'copy',KeyX:'cut',KeyV:'paste',KeyD:'duplicate',KeyA:'all'};
    const action = mod ? actions[e.code] : {Delete:'delete',Escape:'clear'}[e.code];
    if (action) { e.preventDefault(); void libraryAction(action); return; }
  }
  if (!active() || mode === 'code') return;
  const key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && ['KeyZ','KeyY'].includes(e.code)) {
    e.preventDefault(); history(e.code === 'KeyY' || e.shiftKey ? 'redo' : 'undo'); return;
  }
  if (mod || e.altKey) return;
  const shortcuts = {KeyV:'select',KeyH:'pan',KeyL:'link',KeyF:'fit',KeyG:'grid',Escape:'select',Delete:'remove'};
  if (shortcuts[e.code]) { e.preventDefault(); action(shortcuts[e.code]); return; }
  if (key === ' ' && !e.target.closest('button')) {
    e.preventDefault(); spacePan = true; canvas.classList.add('space-pan'); return;
  }
  if (key === '+' || key === '=') { e.preventDefault(); action('in'); return; }
  if (key === '-') { e.preventDefault(); action('out'); return; }
  if (key === '0') { e.preventDefault(); action('actual'); return; }
  const shifts = {arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]};
  if (Object.hasOwn(shifts,key)) {
    const n = active().nodes.find(n => n.id === selected);
    if (!n) return;
    e.preventDefault();
    const [dx,dy] = shifts[key], step = e.shiftKey ? 10 : 1;
    mutate(() => {
      const group = movingGroup(active(),n), x = n.x, y = n.y;
      n.x = clamp(n.x+dx*step,-100000,100000);
      n.y = clamp(n.y+dy*step,-100000,100000);
      translateGroup(group,n.x-x,n.y-y);
    });
  }
});
function releaseSpace() {
  spacePan = false; canvas.classList.remove('space-pan');
}
document.addEventListener('keyup', e => { if (e.code === 'Space') releaseSpace(); });
window.addEventListener('blur',releaseSpace);
$('visual-tab').onclick = () => setMode('visual');
$('code-tab').onclick = () => { if (mode !== 'code' && active()) setMode('code'); };
const sourceInput = $('source'), sourceStatus = $('source-status'), gutter = $('source-gutter');
const sourceLineHeight = 22, sourcePadding = 12;
let sourceIssue, sourceLineCount = 1, sourceTimer;
function renderSourceGutter() {
  const first = Math.max(0,Math.floor((sourceInput.scrollTop-sourcePadding)/sourceLineHeight));
  const last = Math.min(sourceLineCount,first+Math.ceil(sourceInput.clientHeight/sourceLineHeight)+2);
  const numbers = [];
  for (let i=first;i<last;i++) numbers.push(`<span class="${sourceIssue?.line === i+1 ? 'error-line' : ''}"
    style="top:${sourcePadding+i*sourceLineHeight-sourceInput.scrollTop}px">${i+1}</span>`);
  gutter.innerHTML = numbers.join('');
  const y = sourcePadding+((sourceIssue?.line ?? 1)-1)*sourceLineHeight-sourceInput.scrollTop;
  sourceInput.style.setProperty('--error-top',y+'px');
  sourceInput.classList.toggle('source-error-line',!!sourceIssue && y+sourceLineHeight > 0 && y < sourceInput.clientHeight);
}
function showSourceIssue(issue,message = '') {
  sourceIssue = issue;
  sourceInput.setAttribute('aria-invalid',String(!!issue));
  sourceStatus.classList.toggle('source-error',!!issue);
  sourceStatus.replaceChildren();
  if (issue) {
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.textContent = describeDiagnostic(issue);
    jump.title = 'Перейти к ошибке';
    jump.onclick = focusSourceIssue;
    sourceStatus.append(jump);
  } else sourceStatus.textContent = message;
  renderSourceGutter();
}
function focusSourceIssue() {
  if (!sourceIssue) return;
  sourceInput.focus({preventScroll:true});
  sourceInput.setSelectionRange(sourceIssue.start,sourceIssue.end);
  const y = sourcePadding+(sourceIssue.line-1)*sourceLineHeight;
  if (y < sourceInput.scrollTop || y+sourceLineHeight > sourceInput.scrollTop+sourceInput.clientHeight) {
    sourceInput.scrollTop = Math.max(0,y-sourceInput.clientHeight/3);
  }
  renderSourceGutter();
}
function analyseSource() {
  const result = inspectSource(sourceInput.value,activeId);
  if (result.error) return result;
  const d = result.diagram;
  if (JSON.stringify(d.parent) !== JSON.stringify(active().parent)) return {error:sourceDiagnostic(sourceInput.value,'parent',
    'Ссылка на родительский блок задаётся при декомпозиции.')};
  if (d.folderId && !folders.some(f => f.id === d.folderId)) return {error:sourceDiagnostic(sourceInput.value,'folderId',
    'Папка не найдена. Выберите существующую папку в свойствах диаграммы.')};
  return result;
}
function resetSource() {
  clearTimeout(sourceTimer);
  sourceInput.value = sourceText();
  sourceInput.scrollTop = sourceInput.scrollLeft = 0;
  sourceLineCount = sourceInput.value.split('\n').length;
  showSourceIssue(null);
}
sourceInput.addEventListener('scroll',renderSourceGutter);
new ResizeObserver(renderSourceGutter).observe(sourceInput);
sourceInput.addEventListener('input',() => {
  sourceLineCount = sourceInput.value.split('\n').length;
  renderSourceGutter();
  clearTimeout(sourceTimer);
  sourceTimer = setTimeout(() => {
    if (mode === 'code' && active()) showSourceIssue(analyseSource().error);
  },150);
});
$('apply').onclick = () => {
  clearTimeout(sourceTimer);
  const {diagram:d,error} = analyseSource();
  if (error) { showSourceIssue(error); focusSourceIssue(); return; }
  if (!preservesChildren(d)) {
    showSourceIssue(sourceDiagnostic(sourceInput.value,'nodes','Схема содержит дочерние листы. Сохраните их родительские блоки и коды.'));
    focusSourceIssue();
    return;
  }
  const before = clone(active());
  documents.get(activeId).diagram = d;
  selected = null;
  commit(before);
  resetSource();
  showSourceIssue(null,'Изменения применены.');
};
$('apply').insertAdjacentHTML('beforebegin','<button type="button" class="button" id="reset-source">Сбросить</button>');
$('reset-source').onclick = resetSource;

function modal(title, content) {
  $('dialog-body').innerHTML = `<div class="dialog-head"><h2>${title}</h2><button class="icon-button" id="close-modal" type="button" aria-label="Закрыть">${icon('close')}</button></div>${content}`;
  $('close-modal').onclick = () => dialog.close();
  dialog.showModal();
}
function openProcess(node, edit = false) {
  const target = processTarget(node);
  if (target && !edit) choose(target.id);
  else selectProcess(node);
}
function selectProcess(node, placingNode = false, onLinked) {
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  const sourceId = activeId;
  const sourceNotation = active().notation;
  const choices = workspaceDiagrams().filter(d => d.id !== sourceId);
  const options = choices.map(d => `<option value="${d.id}" ${d.id === node.processId ? 'selected' : ''}>
    ${esc(processCaption(d.title,processCode(d)))} · ${types[d.notation].label}</option>`).join('');
  modal(types[sourceNotation].shapes[node.type][0],`<form id="process-form">
    <label class="field"><span>Бизнес-процесс</span><select id="process-target" required autofocus>
      <option value="">Выберите процесс</option>${options}<option value="+">Создать новый процесс</option>
    </select></label>
    <div id="process-fields" hidden>
      ${field('process-title','Название',placingNode ? '' : node.label.trim().slice(0,160),'text','id="process-title" required maxlength="160"')}
      <label class="field"><span>Нотация</span><select id="process-notation">
        ${Object.entries(types).map(([id,t]) => `<option value="${id}" ${id === 'epc' ? 'selected' : ''}>${t.label}</option>`).join('')}
      </select></label>
      ${field('process-code','Код',node.code,'text','id="process-code" maxlength="36"')}
    </div>
    <p id="process-error" class="source-error" role="alert" hidden></p>
    <div class="dialog-actions"><button type="submit" class="button primary" id="link-process"></button></div>
  </form>`);
  const picker = $('process-target'), notation = $('process-notation'), code = $('process-code');
  const form = $('process-form'), submit = $('link-process'), error = $('process-error');
  let busy = false;
  let enteredCode = code.value;
  code.oninput = () => { enteredCode = code.value; };
  const updateForm = () => {
    const creating = picker.value === '+', idef = notation.value === 'idef0';
    $('process-fields').hidden = !creating;
    for (const input of $('process-fields').querySelectorAll('input,select')) input.disabled = !creating;
    code.readOnly = idef;
    code.value = idef ? 'A0' : enteredCode;
    submit.disabled = !picker.value;
    submit.textContent = creating ? 'Создать и связать' : placingNode ? 'Добавить на схему' : 'Связать';
    error.hidden = true;
  };
  picker.onchange = notation.onchange = updateForm;
  updateForm();
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const source = active();
    if (source?.id !== sourceId || source.notation !== sourceNotation ||
        (!placingNode && !source.nodes.some(n => n.id === node.id && n.type === node.type))) {
      dialog.close(); return;
    }
    const creating = picker.value === '+';
    let target = documents.get(picker.value)?.diagram;
    const update = diagram => {
      const current = placingNode ? {...node} : diagram.nodes.find(n => n.id === node.id);
      Object.assign(current,processDetails(target));
      if (placingNode) diagram.nodes.push(current);
    };
    try {
      if (!creating) {
        if (!target) throw new Error('Процесс больше недоступен. Выберите другой процесс.');
        selected = node.id;
        mutate(update);
      } else {
        const title = $('process-title').value.trim();
        if (!title) throw new Error('Введите название процесса.');
        const newNotation = notation.value;
        target = validateDiagram({id:uid(),notation:newNotation,title,code:code.value.trim(),folderId:source.folderId,
          nodes:newNotation === 'idef0' ? [makeNode('idef0','activity',title,330,230,uid(),'0')] : [],edges:[]});
        busy = submit.disabled = $('close-modal').disabled = true;
        const preventCancel = event => event.preventDefault();
        dialog.addEventListener('cancel',preventCancel);
        const before = clone(source);
        try {
          await flush(sourceId);
          if (pending.has(sourceId)) throw new Error('Сначала сохраните изменения диаграммы.');
          if (active() !== source || JSON.stringify(source) !== JSON.stringify(before)) {
            throw new Error('Диаграмма изменилась. Выберите фигуру заново.');
          }
          const diagram = clone(before);
          update(diagram);
          const {createdProcess,...saved} = await request('/api/diagrams/'+sourceId,{
            method:'PUT',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({diagram,revision:documents.get(sourceId).revision,newProcess:target}),
          });
          refreshVersion++;
          documents.set(sourceId,saved);
          documents.set(createdProcess.diagram.id,createdProcess);
          undo.push(before);
          if (undo.length > 80) undo.shift();
          redo = [];
          selected = node.id;
          render();
        } finally {
          dialog.removeEventListener('cancel',preventCancel);
          busy = submit.disabled = $('close-modal').disabled = false;
        }
      }
      dialog.close();
      onLinked?.();
    } catch (issue) {
      error.textContent = issue.message;
      error.hidden = false;
    }
  };
}
function resolveImportedProcesses(id) {
  if (activeId !== id) return;
  const node = active().nodes.find(n => isProcessNode(n.type) && !processTarget(n));
  if (!node) return;
  selected = node.id;
  renderInspector();
  renderScene();
  selectProcess(node,false,() => resolveImportedProcesses(id));
}
function selectTargetFolder(id) {
  const visited = new Set();
  let d = documents.get(id)?.diagram;
  while (d?.parent && !visited.has(d.id)) {
    visited.add(d.id);
    d = documents.get(d.parent.diagramId)?.diagram;
  }
  return d?.folderId ?? '';
}
function libraryBatch(body) {
  return request('/api/diagrams/batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
}
const libraryIds = () => multiSelect ? [...librarySelection] :
  [document.activeElement?.dataset.diagram ?? activeId].filter(id => documents.has(id));
async function settledBranches(ids) {
  const branch = collectBranches(workspaceDiagrams(),ids);
  if (!branch.length) throw new Error('В списке нет выбранных диаграмм.');
  await Promise.all(branch.map(d => flush(d.id)));
  if (branch.some(d => pending.has(d.id))) throw new Error('Сначала сохраните изменения в выбранных диаграммах.');
  return branch;
}
const revisionsOf = diagrams => Object.fromEntries(diagrams.map(d => [d.id,documents.get(d.id)?.revision]));
function clearLibrarySelection() {
  multiSelect = false;
  librarySelection.clear();
  rangeStart = null;
}
async function libraryAction(action) {
  if (libraryBusy) return;
  if (action === 'toggle' || action === 'clear') {
    if (multiSelect || action === 'clear') clearLibrarySelection();
    else multiSelect = true;
    renderList();
    $('library-tools').querySelector('[data-library=toggle]')?.focus({preventScroll:true});
    return;
  }
  if (action === 'all') {
    multiSelect = true;
    for (const btn of $('diagrams').querySelectorAll('[data-diagram]')) librarySelection.add(btn.dataset.diagram);
    renderList();
    $('library-tools').querySelector('[data-library=toggle]')?.focus({preventScroll:true});
    return;
  }
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  const ids = libraryIds();
  if (action === 'delete') { deleteDiagram(ids); return; }
  if (action !== 'paste' && !ids.length) return;
  if (action === 'paste' && !diagramClipboard) return;
  libraryBusy = true;
  renderLibraryTools();
  try {
    if (action === 'copy' || action === 'cut') {
      const branch = collectBranches(workspaceDiagrams(),ids);
      if (!branch.length) return;
      pasteFolder = selectTargetFolder(ids[0]);
      diagramClipboard = action === 'copy' ? {mode:'copy',diagrams:clone(branch)} : {mode:'cut',ids};
      toast(action === 'copy' ? `Скопировано диаграмм: ${branch.length}` : 'Диаграммы переместятся при вставке.');
    } else {
      let payload;
      if (action === 'duplicate') {
        await settledBranches(ids);
        payload = {action,ids};
      } else if (diagramClipboard.mode === 'copy') {
        payload = {action:'paste-copy',diagrams:diagramClipboard.diagrams,folderId:pasteFolder || null};
      } else {
        const cut = diagramClipboard.ids;
        const branch = await settledBranches(cut);
        payload = {action:'paste-cut',ids:cut,revisions:revisionsOf(branch),folderId:pasteFolder || null};
      }
      const {rows} = await libraryBatch(payload);
      refreshVersion++;
      for (const row of rows) {
        documents.set(row.diagram.id,row);
        if (row.diagram.folderId) collapsed.delete('folder-'+row.diagram.folderId);
      }
      if (payload.action === 'paste-cut') diagramClipboard = null;
      clearLibrarySelection();
      const first = rows.find(row => !row.diagram.parent)?.diagram.id ?? rows[0]?.diagram.id;
      if (first && first !== activeId) choose(first);
      else render();
      toast(payload.action === 'paste-cut' ? 'Диаграммы перемещены.' : `Создано копий: ${rows.length}`);
    }
  } catch (error) {
    toast(error.message);
    void refresh().catch(() => {});
  } finally {
    libraryBusy = false;
    renderList();
    $('library-tools').querySelector('[data-library=toggle]')?.focus({preventScroll:true});
  }
}
$('library-tools').addEventListener('change',e => {
  if (e.target.id === 'paste-folder') pasteFolder = e.target.value;
});
function deleteDiagram(ids = [activeId]) {
  if (!ids.length || libraryBusy) return;
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  const branch = collectBranches(workspaceDiagrams(),ids);
  if (!branch.length) return;
  const chosen = branch.filter(d => ids.includes(d.id));
  const descendants = branch.length-chosen.length;
  const summary = chosen.length === 1 ? `«${esc(chosen[0].title)}» будет удалена из хранилища.` :
    `Из хранилища будут удалены выбранные диаграммы (${chosen.length}).`;
  modal(chosen.length === 1 ? 'Удалить диаграмму?' : 'Удалить диаграммы?',`<p>${summary}${descendants ? ` Дочерние диаграммы тоже будут удалены (${descendants}).` : ''}</p>
    <div class="dialog-actions"><button type="button" class="button" id="cancel-diagram-delete">Отмена</button>
    <button type="button" class="button danger" id="confirm-diagram-delete">Удалить</button></div>`);
  $('cancel-diagram-delete').onclick = () => dialog.close();
  $('confirm-diagram-delete').onclick = async e => {
    e.currentTarget.disabled = true;
    libraryBusy = true;
    try {
      const confirmed = await settledBranches(ids);
      if (confirmed.length !== branch.length || confirmed.some(d => !branch.some(old => old.id === d.id))) throw new Error('Состав ветки изменился. Проверьте выбор перед удалением.');
      const current = active();
      const result = await libraryBatch({action:'delete',ids,revisions:revisionsOf(confirmed)});
      refreshVersion++;
      for (const id of result.ids) documents.delete(id);
      if (diagramClipboard?.mode === 'cut' && diagramClipboard.ids.some(id => result.ids.includes(id))) diagramClipboard = null;
      dialog.close();
      clearLibrarySelection();
      if (!active()) {
        activeId = null; mode = 'visual';
        const next = documents.get(current?.parent?.diagramId)?.diagram.id ?? documents.keys().next().value;
        if (next) choose(next);
        else render();
      } else render();
    } catch (error) {
      dialog.close(); toast(error.message);
      void refresh().catch(() => {});
    } finally {
      libraryBusy = false;
      renderList();
    }
  };
}
$('new-folder').onclick = () => {
  modal('Новая папка',`<form id="folder-form">${field('folder-title','Название','','text','id="folder-title" required maxlength="100" autofocus')}
    <div class="dialog-actions"><button type="submit" class="button primary">Создать</button></div></form>`);
  $('folder-form').onsubmit = async e => {
    e.preventDefault();
    const title = $('folder-title').value.trim();
    if (!title) return;
    const submit = e.submitter ?? e.currentTarget.querySelector('button');
    submit.disabled = true;
    try {
      const folder = await request('/api/folders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title})});
      refreshVersion++;
      if (!folders.some(item => item.id === folder.id)) folders.push(folder);
      selectedImportFolder = folder.id;
      dialog.close(); renderList(); renderInspector();
    } catch (error) { toast(error.message); submit.disabled = false; }
  };
};
const diagramNav = $('diagrams');
const diagramMime = 'application/freestudio-diagram';
const hasFiles = e => Array.from(e.dataTransfer?.types ?? []).includes('Files');
function importDestination() {
  const folderId = selectedImportFolder ?? selectTargetFolder(activeId);
  return folders.some(f => f.id === folderId) ? folderId : '';
}
function setImportDestination(folderId) {
  selectedImportFolder = folderId;
  for (const row of diagramNav.querySelectorAll('[data-folder]')) {
    const current = row.dataset.folder === folderId;
    row.classList.toggle('folder-selected',current);
    row.setAttribute('aria-current',String(current));
  }
}
function expandDestination(folderId) {
  if (folderId) collapsed.delete('folder-'+folderId);
  localStorage.setItem('freestudio-collapsed',JSON.stringify([...collapsed]));
}
diagramNav.addEventListener('click', e => {
  const folder = e.target.closest('[data-folder]'), row = e.target.closest('[data-diagram]');
  if (folder) setImportDestination(folder.dataset.folder);
  else if (row && !multiSelect && !e.ctrlKey && !e.metaKey && !e.shiftKey && !sourceDirty()) setImportDestination(selectTargetFolder(row.dataset.diagram));
});
diagramNav.addEventListener('dragstart', e => {
  const row = e.target.closest('[data-diagram]');
  if (!row?.draggable || sourceDirty() || libraryBusy || importBusy) { e.preventDefault(); return; }
  e.dataTransfer.setData(diagramMime,row.dataset.diagram);
  e.dataTransfer.effectAllowed = 'move';
});
diagramNav.addEventListener('dragover', e => {
  const target = e.target.closest('[data-folder]');
  const files = hasFiles(e), diagram = Array.from(e.dataTransfer.types).includes(diagramMime);
  if (!target || (!files && !diagram)) return;
  e.preventDefault(); e.dataTransfer.dropEffect = files ? 'copy' : 'move';
  diagramNav.querySelector('.drop-hover')?.classList.remove('drop-hover');
  target.classList.add('drop-hover');
});
diagramNav.addEventListener('dragleave', e => {
  const target = e.target.closest('[data-folder]');
  if (target && !target.contains(e.relatedTarget)) target.classList.remove('drop-hover');
});
diagramNav.addEventListener('dragend', () => diagramNav.querySelector('.drop-hover')?.classList.remove('drop-hover'));
diagramNav.addEventListener('drop', e => {
  diagramNav.querySelector('.drop-hover')?.classList.remove('drop-hover');
  const target = e.target.closest('[data-folder]');
  if (!target) return;
  const folderId = target.dataset.folder;
  if (hasFiles(e)) {
    e.preventDefault(); e.stopPropagation();
    void importFiles([...e.dataTransfer.files],folderId);
    return;
  }
  const d = documents.get(e.dataTransfer.getData(diagramMime))?.diagram;
  if (!d || d.parent) return;
  e.preventDefault(); e.stopPropagation();
  void moveDiagramToFolder(d.id,folderId);
});
async function moveDiagramToFolder(id,folderId) {
  const d = documents.get(id)?.diagram;
  if (!d || d.parent || libraryBusy || importBusy) return;
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  if ((d.folderId ?? '') === folderId) { setImportDestination(folderId); return; }
  libraryBusy = true; renderLibraryTools();
  try {
    const branch = await settledBranches([id]);
    if (branch.some(x => pending.has(x.id) || writing.has(x.id) || failures.has(x.id))) throw Error('Сначала сохраните диаграмму.');
    const {rows} = await libraryBatch({action:'paste-cut',ids:[id],revisions:revisionsOf(branch),folderId:folderId || null});
    refreshVersion++;
    for (const row of rows) documents.set(row.diagram.id,row);
    selectedImportFolder = folderId; expandDestination(folderId);
    if (activeId === id) { undo = []; redo = []; render(); } else renderList();
    toast('Диаграмма перемещена.');
  } catch (error) { toast(error.message); void refresh().catch(()=>{}); }
  finally { libraryBusy = false; renderLibraryTools(); }
}
function download(body, name, mime) {
  const url = URL.createObjectURL(body instanceof Blob ? body : new Blob([body], {type:mime}));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  a.click(); setTimeout(() => URL.revokeObjectURL(url),2000);
}
const imageFormats = {png:'image/png',svg:'image/svg+xml',jpeg:'image/jpeg',webp:'image/webp'};
async function rasterize(svg,width,height,mime,background) {
  const url = URL.createObjectURL(new Blob([svg],{type:imageFormats.svg}));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const output = document.createElement('canvas');
    output.width = width; output.height = height;
    const context = output.getContext('2d');
    if (!context) throw new Error('Не удалось создать изображение такого размера.');
    if (background === 'white') {
      context.fillStyle = '#fff';
      context.fillRect(0,0,width,height);
    }
    context.drawImage(image,0,0,width,height);
    const blob = await new Promise(resolve => output.toBlob(resolve,mime,.92));
    if (!blob || blob.type !== mime) throw new Error('Браузер не поддерживает экспорт в выбранный формат. Попробуйте PNG или SVG.');
    return blob;
  } finally { URL.revokeObjectURL(url); }
}
function editReportProperties() {
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  const d = active(), n = d.nodes.find(n => n.id === selected), e = d.edges.find(e => e.id === selected);
  const scope = n ? 'node' : e ? 'edge' : 'diagram', item = n ?? e ?? d;
  const keys = reportKeys(d.notation,scope,n?.type), report = item.report ?? {};
  const referenceTypes = {
    subject:['department','position','orgRole','externalUnit','orgGroup','role','lane','pool','externalPool','collapsedPool','system','systemModule','systemFunction'],
    manager:['position'], document:['data','document','database','datastore','externalReference','boundary'],
  };
  const select = (name,label,options,value,empty = true) => `<label class="field"><span>${label}</span>
    <select name="${name}">${empty ? '<option value="">Не задано</option>' : ''}${options.map(([id,text]) =>
    `<option value="${esc(id)}" ${id === value ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
  const refValue = ref => ref ? (ref.diagramId ?? d.id)+'/'+ref.nodeId : '';
  const decode = value => {
    const [diagramId,nodeId] = value.split('/');
    return diagramId === d.id ? {nodeId} : {diagramId,nodeId};
  };
  function refSelect(name,kind,value,label = reportFields[kind]) {
    const id = refValue(value);
    const entries = workspaceDiagrams().map(withProcessDetails).flatMap(diagram => diagram.nodes.filter(other =>
      referenceTypes[kind].includes(other.type) && !(diagram.id === d.id && other.id === item.id))
      .map(other => [diagram.id+'/'+other.id,other.label+' · '+diagram.title]));
    if (id && !entries.some(([key]) => key === id)) entries.push([id,'Недоступный объект ('+id+')']);
    return select(name,label,entries,id);
  }
  const assignment = (a = {}) => `<div class="report-assignment">
    ${refSelect('assignee','subject',a.subject)}
    ${refSelect('assignment-object','document',a.object,'Объект деятельности (при наличии)')}
    ${select('kind','Отношение',Object.entries(responsibilityLabels),a.kind ?? 'performs',false)}
    <label class="field"><span>Сокращение (при наличии)</span><input name="abbreviation" maxlength="20" value="${esc(a.code ?? '')}"></label>
    <button class="button subtle" type="button" data-remove-assignment>Удалить назначение</button></div>`;
  const controls = keys.filter(key => key !== 'assignments').map(key => {
    if (referenceTypes[key]) return refSelect(key,key,report[key]);
    if (key === 'laneId') return select(key,reportFields[key],d.nodes.filter(n => n.type === 'lane').map(n => [n.id,n.label]),report[key]);
    if (key === 'operation') return select(key,reportFields[key],documentOperations.map(v => [v,v]),report[key]);
    return `<label class="field"><span>${reportFields[key]}</span><textarea name="${key}" maxlength="4000" rows="2">${esc(report[key] ?? '')}</textarea></label>`;
  }).join('');
  modal('Данные для отчётов',`<form id="report-properties">${controls}
    ${keys.includes('assignments') ? `<fieldset class="report-assignments"><legend>Отношения ответственности</legend>
      <div id="report-assignment-list">${(report.assignments ?? []).map(assignment).join('')}</div>
      <button class="button subtle" id="add-assignment" type="button">Добавить назначение</button></fieldset>` : ''}
    <div class="dialog-actions"><button class="button primary">Сохранить</button></div></form>`);
  const form = $('report-properties');
  const list = $('report-assignment-list');
  if (list) {
    $('add-assignment').onclick = () => {
      if (list.children.length < 100) list.insertAdjacentHTML('beforeend',assignment());
    };
    list.onclick = event => event.target.closest('[data-remove-assignment]')?.closest('.report-assignment').remove();
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (active() !== d) { dialog.close(); toast('Диаграмма обновилась. Откройте свойства заново.'); return; }
    const data = new FormData(form), next = {};
    for (const key of keys.filter(key => key !== 'assignments')) {
      const value = data.get(key)?.trim();
      if (value) next[key] = referenceTypes[key] ? decode(value) : value;
    }
    const assignments = [...(list?.children ?? [])].flatMap(row => {
      const subject = row.querySelector('[name=assignee]').value;
      const code = row.querySelector('[name=abbreviation]').value.trim();
      const object = row.querySelector('[name=assignment-object]').value;
      return subject ? [{subject:decode(subject),kind:row.querySelector('[name=kind]').value,...(object ? {object:decode(object)} : {}),...(code ? {code} : {})}] : [];
    });
    if (assignments.length) next.assignments = assignments;
    mutate(() => {
      if (Object.keys(next).length) item.report = next;
      else delete item.report;
    });
    dialog.close();
  };
}

$('reports').onclick = () => {
  const d = active();
  if (!d) return;
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  const types = availableReports(d);
  modal('Отчёты',`<form id="report-export">
    <label class="field"><span>Отчёт</span><select id="report-type">${types.map(id =>
      `<option value="${id}">${reportTitle(id,d.notation)}</option>`).join('')}</select></label>
    <label class="field" id="report-target-field"><span>Оргединица</span><select id="report-target"></select></label>
    <label class="field" id="report-depth-field"><span>Глубина дочерних единиц</span><input id="report-depth" type="number" min="0" max="20" value="1" required></label>
    <label class="field"><span>Формат</span><select id="report-format"></select></label>
    <p id="report-error" role="status" hidden></p>
    <div class="dialog-actions"><button class="button primary" id="report-download">Скачать</button></div></form>`);
  const type = $('report-type'), target = $('report-target'), format = $('report-format');
  const form = $('report-export'), submit = $('report-download'), error = $('report-error');
  function options() {
    const candidates = reportTargets(d,type.value);
    $('report-target-field').hidden = d.notation !== 'org';
    $('report-depth-field').hidden = d.notation === 'org' && type.value !== 'subject';
    target.innerHTML = candidates.map(n => `<option value="${n.id}" ${n.id === selected ? 'selected' : ''}>${esc(n.label)}</option>`).join('');
    const extension = reportTypes[type.value].format;
    format.innerHTML = `<option value="${extension}">${extension.toUpperCase()}</option>`;
  }
  type.onchange = options;
  options();
  form.onsubmit = async event => {
    event.preventDefault();
    submit.disabled = true;
    submit.textContent = 'Формирование…';
    error.hidden = true;
    try {
      const settings = {diagramId:d.id,type:type.value,targetId:target.value,depth:Number($('report-depth').value)};
      await refresh();
      if (!dialog.open || $('report-export') !== form) return;
      const diagrams = clone(workspaceDiagrams().map(withProcessDetails));
      const report = buildReport(diagrams,settings);
      const output = await makeOfficeReport(report,{renderPNG:async (svg,w,h) =>
        new Uint8Array(await (await rasterize(svg,w,h,imageFormats.png,'white')).arrayBuffer())});
      if (dialog.open && $('report-export') === form) {
        download(output.bytes,output.name,output.mime);
        dialog.close();
      }
    } catch (problem) {
      error.textContent = problem.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Скачать';
    }
  };
};
$('export').onclick = () => {
  if (!active()) return;
  const d = clone(withProcessDetails(active())), name = d.title.replace(/[<>:"/\\|?*\x00-\x1f]/g,'-');
  const natural = exportBounds(d), ratio = natural.w/natural.h;
  modal('Экспорт диаграммы',`<form id="export-form">
    <div class="export-preview" id="export-preview"><img id="export-thumbnail" alt="Предпросмотр диаграммы"></div>
    <div class="fields-grid">
      <label class="field"><span>Формат изображения</span><select id="export-format"><option value="png">PNG</option><option value="svg">SVG (векторный)</option><option value="jpeg">JPEG</option><option value="webp">WebP</option></select></label>
      <label class="field"><span>Фон</span><select id="export-background"><option value="white">Белый</option><option value="transparent">Прозрачный</option></select></label>
    </div>
    <label class="field"><span>Размер</span><select id="export-scale"><option value="1">Исходный (1×)</option><option value="2">2×</option><option value="3">3×</option><option value="4">4×</option><option value="custom">Свой размер</option></select></label>
    <div class="fields-grid">
      <label class="field"><span>Ширина, px</span><input id="export-width" type="number" min="1" max="1000000" step="1" required></label>
      <label class="field"><span>Высота, px</span><input id="export-height" type="number" min="1" max="1000000" step="1" required></label>
    </div>
    <p class="export-hint" id="export-hint">Пропорции диаграммы сохраняются автоматически.</p>
    <p class="export-error" id="export-error" role="status" hidden></p>
    <div class="dialog-actions"><button type="button" class="button" id="json-download">Скачать JSON</button><button type="submit" class="button primary" id="image-download">Скачать PNG</button></div>
    </form>`);
  const form = $('export-form'), format = $('export-format'), background = $('export-background');
  const scale = $('export-scale'), width = $('export-width'), height = $('export-height');
  const submit = $('image-download'), error = $('export-error'), thumbnail = $('export-thumbnail');
  let preferredBackground = background.value, previewUrl, busy = false;
  function preview() {
    const old = previewUrl;
    const factor = Math.min(1,420/natural.w,150/natural.h);
    previewUrl = URL.createObjectURL(new Blob([toSVG(d,{background:background.value,width:Math.max(1,Math.round(natural.w*factor)),height:Math.max(1,Math.round(natural.h*factor))})],{type:imageFormats.svg}));
    thumbnail.src = previewUrl;
    $('export-preview').classList.toggle('transparent',background.value === 'transparent');
    if (old) URL.revokeObjectURL(old);
  }
  function validateSize() {
    const w = width.valueAsNumber, h = height.valueAsNumber;
    const valid = [w,h].every(n => Number.isInteger(n) && n >= 1 && n <= 1000000);
    const message = !valid ? 'Укажите целое число от 1 до 1 000 000 для каждой стороны.' :
      format.value !== 'svg' && (w > 8192 || h > 8192 || w*h > 32000000) ?
        'Для растрового изображения выберите не более 8192 px по каждой стороне и 32 Мп в сумме либо используйте SVG.' : '';
    error.textContent = message;
    error.hidden = !message;
    submit.disabled = !!message || busy;
    return !message;
  }
  function setScale() {
    if (scale.value !== 'custom') {
      width.value = Math.max(1,Math.ceil(natural.w*Number(scale.value)));
      height.value = Math.max(1,Math.ceil(natural.h*Number(scale.value)));
    }
    validateSize();
  }
  function resizeDimension(source,target,multiplier) {
    scale.value = 'custom';
    const value = source.valueAsNumber;
    if (Number.isFinite(value) && value > 0) target.value = Math.max(1,Math.round(value*multiplier));
    validateSize();
  }
  scale.onchange = setScale;
  width.oninput = () => resizeDimension(width,height,1/ratio);
  height.oninput = () => resizeDimension(height,width,ratio);
  format.onchange = () => {
    const opaque = format.value === 'jpeg';
    background.disabled = opaque;
    background.value = opaque ? 'white' : preferredBackground;
    $('export-hint').textContent = opaque ? 'JPEG не поддерживает прозрачность. Пропорции сохраняются автоматически.' : 'Пропорции диаграммы сохраняются автоматически.';
    submit.textContent = 'Скачать '+format.value.toUpperCase();
    preview(); validateSize();
  };
  background.onchange = () => { preferredBackground = background.value; preview(); };
  dialog.addEventListener('close',() => { if (previewUrl) URL.revokeObjectURL(previewUrl); },{once:true});
  setScale(); preview();
  $('json-download').onclick = () => { download(JSON.stringify(diagramDocument(d),null,2),name+'.json','application/json'); dialog.close(); };
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy || !validateSize()) return;
    const kind = format.value, w = width.valueAsNumber, h = height.valueAsNumber, fill = background.value;
    const mime = imageFormats[kind];
    busy = true; submit.disabled = true; submit.textContent = 'Подготовка…';
    try {
      const svg = toSVG(d,{background:fill,width:w,height:h});
      const body = kind === 'svg' ? svg : await rasterize(svg,w,h,mime,fill);
      if (!dialog.open || $('export-form') !== form) return;
      download(body,name+'.'+(kind === 'jpeg' ? 'jpg' : kind),mime);
      dialog.close();
    } catch (issue) {
      error.textContent = issue.message; error.hidden = false;
    } finally {
      busy = false; submit.disabled = false;
      submit.textContent = 'Скачать '+format.value.toUpperCase();
    }
  };
};
$('new').onclick = () => {
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  modal('Новая диаграмма',`<form id="create-form">${field('new-title','Название','','text','id="new-title" required maxlength="160" placeholder="Например, схема отдела"')}
    <label class="field"><span>Нотация</span><select id="new-type">${Object.entries(types).map(([id,t]) => `<option value="${id}">${t.label}</option>`).join('')}</select></label>
    <label class="switch">Заполнить примером<input type="checkbox" id="with-example"></label>
    <div class="dialog-actions"><button class="button primary" type="submit">Создать</button></div></form>`);
  $('create-form').onsubmit = e => {
    e.preventDefault();
    const title = $('new-title').value.trim();
    if (!title) return;
    const d = example($('new-type').value);
    d.title = title;
    if (!$('with-example').checked) { d.nodes = []; d.edges = []; }
    documents.set(d.id,{diagram:d,revision:0});
    persist(d); dialog.close(); choose(d.id);
  };
};
$('mcp-open').onclick = async () => {
  modal('Подключение MCP','<p>Сервер MCP позволяет читать, создавать и обновлять схемы в локальном хранилище. Оставьте веб-сервер запущенным и добавьте конфигурацию в MCP-клиент.</p><pre id="mcp-config">Загрузка…</pre><div class="dialog-actions"><button type="button" class="button primary" id="mcp-copy" disabled>Скопировать конфигурацию</button></div>');
  const output = $('mcp-config'), copy = $('mcp-copy');
  try {
    const config = await request('/api/mcp');
    output.textContent = JSON.stringify(config,null,2);
    copy.disabled = false;
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(output.textContent); toast('Конфигурация скопирована'); }
      catch { toast('Выделите конфигурацию и скопируйте её вручную.'); }
    };
  } catch (error) { output.textContent = error.message; }
};
$('help').onclick = () => {
  modal('Работа со схемами',
    '<ul><li>Перетащите фигуру из палитры. Розовые линии показывают выравнивание. Alt отключает привязки при переносе.</li><li>Нажмите L и протяните связь между фиксированными точками контура.</li><li>В оргструктуре и IDEF0 выделите связь и перетащите отрезок между углами. Концы останутся на блоках или на рамке.</li><li>В IDEF0 тяните стрелку от любой стороны блока или от края рамки. Правая сторона блока — выход, левая — вход, верхняя — управление, нижняя — механизм. Введите подпись.</li><li>Выберите стрелку IDEF0 и перетащите любой конец. Двойной щелчок по блоку открывает декомпозицию со свободными стрелками у рамки.</li><li>V — выбор, H или пробел — рука, F — вписать, G — сетка, +/− — масштаб, 0 — 100%, Delete — удалить.</li><li>Стрелки сдвигают фигуру на 1, с Shift — на 10. Ctrl+Z — отменить, Ctrl+Shift+Z — повторить.</li></ul><div class="dialog-actions"><button type="button" class="button" id="import-json">Импорт JSON</button></div>');
  $('import-json').onclick = openImportDialog;
};
$('import-global').onclick = openImportDialog;
function openImportDialog() {
  if (importBusy || libraryBusy) return;
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  const destination = importDestination();
  modal('Импорт JSON',`<label class="field"><span>Импортировать в папку</span><select id="import-folder">
    <option value="">Без папки</option>${folders.map(f=>`<option value="${f.id}" ${f.id===destination?'selected':''}>${esc(f.title)}</option>`).join('')}</select></label>
    <p>Выберите один или несколько файлов JSON. Они будут добавлены как новые диаграммы. Для замены открытой диаграммы перетащите один JSON на редактор.</p>
    <div id="import-error" class="source-error" role="status" hidden></div>
    <div class="dialog-actions"><button type="button" class="button" id="cancel-import">Отмена</button><button type="button" class="button primary" id="choose-import-files">Выбрать файлы</button></div>`);
  $('cancel-import').onclick = () => dialog.close();
  $('choose-import-files').onclick = () => $('import-file').click();
}
function lockImportDialog(locked) {
  const ids = ['choose-import-files','cancel-import','import-folder','confirm-replace','cancel-replace','close-modal'];
  for (const id of ids) if ($(id)) $(id).disabled = locked;
  if (locked) dialog.addEventListener('cancel',preventImportCancel);
  else dialog.removeEventListener('cancel',preventImportCancel);
}
function preventImportCancel(e) { e.preventDefault(); }
async function readImport(file,id) {
  if (!/\.json$/i.test(file.name)) throw Error(file.name+': выберите файл JSON.');
  if (file.size > 2000000) throw Error(file.name+': файл слишком большой.');
  const {diagram,error} = inspectSource((await file.text()).replace(/^\uFEFF/,''),id,{importing:true});
  if (error) throw Error(file.name+': '+describeDiagnostic(error));
  return diagram;
}
$('import-file').onchange = e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) void importFiles(files,$('import-folder')?.value ?? importDestination());
};
async function importFiles(files,folderId) {
  if (!files.length || importBusy || libraryBusy) return;
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  const inDialog = dialog.open && !!$('import-folder');
  if (dialog.open && !inDialog) return;
  importBusy = true;
  if (inDialog) lockImportDialog(true);
  try {
    if (files.length > 1000) throw Error('Можно импортировать не более 1000 файлов за один раз.');
    const diagrams = [];
    // Validate every file before starting the atomic batch request.
    for (const file of files) diagrams.push(await readImport(file,uid()));
    if (sourceDirty()) throw Error('Сначала примените изменения JSON.');
    const payload = {action:'import',diagrams,folderId:folderId || null};
    if (new TextEncoder().encode(JSON.stringify(payload)).length > 2000000) throw Error('Общий размер файлов превышает лимит 2 МБ. Разделите импорт на несколько групп.');
    const {rows} = await libraryBatch(payload);
    refreshVersion++;
    for (const row of rows) documents.set(row.diagram.id,row);
    selectedImportFolder = folderId; expandDestination(folderId);
    if (inDialog && dialog.open) dialog.close();
    clearLibrarySelection();
    choose(rows[0].diagram.id);
    toast('Импортировано диаграмм: '+rows.length);
    if (rows.length === 1 && activeId === rows[0].diagram.id) resolveImportedProcesses(activeId);
  } catch (error) {
    if (inDialog && $('import-error')) { $('import-error').textContent=error.message; $('import-error').hidden=false; }
    else toast(error.message);
  } finally { importBusy=false; if (inDialog) lockImportDialog(false); }
}
async function replaceFromFile(file) {
  if (dialog.open || importBusy || libraryBusy) return;
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  const original = active(), id = activeId;
  if (!original) { await importFiles([file],importDestination()); return; }
  importBusy=true;
  let candidate;
  try {
    candidate=await readImport(file,id);
    if (original.parent) {
      if (candidate.notation !== 'idef0') throw Error('Дочерний лист IDEF0 можно заменить только диаграммой IDEF0.');
      candidate.parent=clone(original.parent);
      delete candidate.rootCode;
    } else if (original.folderId) candidate.folderId=original.folderId;
    candidate=validateDiagram(candidate);
    if (active() !== original || sourceDirty()) throw Error('Диаграмма изменилась. Перетащите файл снова.');
  } catch (error) { toast(error.message); return; }
  finally { importBusy=false; }
  modal('Заменить открытую диаграмму?',`<p>«${esc(original.title)}» будет заменена диаграммой «${esc(candidate.title)}» из файла ${esc(file.name)}. ID и папка сохранятся; текущие данные останутся в истории версий.</p>
    <p id="replace-error" class="source-error" role="status" hidden></p>
    <div class="dialog-actions"><button class="button" type="button" id="cancel-replace">Отмена</button><button class="button danger" type="button" id="confirm-replace">Заменить</button></div>`);
  $('cancel-replace').onclick=()=>dialog.close();
  $('confirm-replace').onclick=async()=>{
    if(importBusy)return;
    importBusy=true;lockImportDialog(true);
    try {
      if (active()!==original || sourceDirty()) throw Error('Диаграмма изменилась. Закройте окно и перетащите файл снова.');
      await flush(id);
      if (pending.has(id) || writing.has(id) || failures.has(id) || active()!==original) throw Error('Текущая диаграмма не сохранена или изменилась. Повторите операцию.');
      const saved=await request('/api/diagrams/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({diagram:candidate,revision:documents.get(id).revision})});
      refreshVersion++;documents.set(id,saved);
      selected=linkFrom=placing=hover=pointer=null;guides=[];previousTap=null;undo=[];redo=[];mode='visual';tool='select';
      validationMarks={diagramId:null,issues:[]};dialog.close();render();fit();toast('Диаграмма заменена. Предыдущая версия сохранена.');
    }catch(error){$('replace-error').textContent=error.message;$('replace-error').hidden=false;}
    finally{importBusy=false;lockImportDialog(false);}
  };
}
const editorDrop=$('canvas').closest('.editor');
editorDrop.addEventListener('dragover',e=>{
  if(!hasFiles(e))return;
  e.preventDefault();e.dataTransfer.dropEffect='copy';editorDrop.classList.add('file-drop-hover');
});
editorDrop.addEventListener('dragleave',e=>{if(!editorDrop.contains(e.relatedTarget))editorDrop.classList.remove('file-drop-hover');});
editorDrop.addEventListener('drop',e=>{
  editorDrop.classList.remove('file-drop-hover');
  if(!hasFiles(e))return;
  e.preventDefault();e.stopPropagation();
  const files=[...e.dataTransfer.files];
  if(!active()) {void importFiles(files,importDestination());return;}
  if(files.length!==1){toast('Для замены открытой диаграммы перетащите один JSON. Несколько файлов импортируйте в папку.');return;}
  void replaceFromFile(files[0]);
});
// Files outside the supported drop zones must not navigate away from FreeStudio.
document.addEventListener('dragover',e=>{if(hasFiles(e))e.preventDefault();});
document.addEventListener('drop',e=>{if(hasFiles(e))e.preventDefault();});
try {
  await loadBpmnMarkerMode();
  await refresh();
  saveStatus();
} catch (error) {
  toast('Не удалось загрузить диаграммы. ' + error.message);
  render();
}
setInterval(() => { void refresh().catch(() => {}); }, 2500);
$('save-state').onclick = () => {
  for (const id of failures.keys()) void flush(id);
};
let previousCanvasWidth = canvas.clientWidth;
new ResizeObserver(() => {
  if (canvas.clientWidth > 0 && canvas.clientWidth !== previousCanvasWidth) {
    previousCanvasWidth = canvas.clientWidth;
    fit();
  }
}).observe(canvas);

function simulationProperties(focusId) {
  const d = active();
  if (!supportedSimulation(d)) return;
  if (sourceDirty()) { toast('Сначала примените изменения JSON.'); return; }
  openSimulation(withProcessDetails(d),{modal,download,esc,request,focusId,catalogObjects,save:config=>{
    if(active()!==d) throw new Error('Диаграмма обновилась. Откройте имитацию заново.');
    mutate(diagram=>{diagram.simulation=config;});
  }});
};

$('simulation').onclick = () => simulationProperties();

$('palette-filter').addEventListener('input',renderPalette);

function catalogChanged(list){
  catalogObjects=list;
  renderList();
  if(active()&&mode==='visual'){renderInspector();renderScene();$('diagram-title').textContent=hydrateDiagram(active(),catalogObjects).title;$('crumb').textContent=hydrateDiagram(active(),catalogObjects).title;}
}
async function catalogDialog(link=false){
  if(sourceDirty()){toast('Сначала примените изменения JSON.');return;}
  const d=active(),node=d?.nodes.find(n=>n.id===selected),item=node??d;
  if(link&&(!d||!compatibleObjectTypes(d.notation,node).length))return;
  try {
    catalogObjects=await request('/api/catalog');
    openCatalog({objects:catalogObjects,diagrams:workspaceDiagrams().map(withProcessDetails),modal,request,onChange:catalogChanged,toast,
      focusUsage:usage=>{dialog.close();choose(usage.diagramId);selected=usage.nodeId??null;renderInspector();renderScene();fit();if(usage.kind==='resource')simulationProperties();},
      ...(link?{linkContext:{notation:d.notation,node,objectId:item.objectId,title:d.title},attach:object=>{
        if(active()!==d||node&&!d.nodes.includes(node)){toast('Диаграмма изменилась. Откройте справочник снова.');dialog.close();return;}
        const displayed=hydrateDiagram(d,catalogObjects),shown=node?displayed.nodes.find(x=>x.id===node.id):displayed;
        mutate(()=>{
          const label=node?'label':'title';
          item[label]=object?.name??shown[label];
          if(object){item.objectId=object.id;if(object.type==='process'&&d.notation!=='idef0')item.code=object.code??'';}
          else {delete item.objectId;if(shown.code!==undefined&&d.notation!=='idef0')item.code=shown.code;}
        });dialog.close();toast(object?'Связь с объектом сохранена':'Объект отсоединен');
      }}:{})
    });
  }catch(e){toast(e.message);}
}
function checkDiagram(){
  const d=active();if(!d)return;
  if(sourceDirty()){toast('Сначала примените изменения JSON.');return;}
  openValidation(withProcessDetails(d),{diagrams:workspaceDiagrams().map(withProcessDetails),modal,esc,
    highlightIssues:issues=>{validationMarks={diagramId:d.id,issues};renderScene();if(issues.length)dialog.close();},
    focusIssue:issue=>{
      validationMarks={diagramId:d.id,issues:[issue]};
      selected=issue.nodeIds.find(id=>d.nodes.some(n=>n.id===id))??issue.edgeIds.find(id=>d.edges.some(e=>e.id===id))??null;
      dialog.close();renderInspector();renderScene();
      const n=d.nodes.find(node=>node.id===selected);
      if(n){view.x=canvas.clientWidth/2-(n.x+n.w/2)*view.s;view.y=canvas.clientHeight/2-(n.y+n.h/2)*view.s;renderScene();}
    }});
}
async function versionHistory(){
  const d=active();if(!d)return;
  if(sourceDirty()){toast('Сначала примените изменения JSON.');return;}
  await flush(d.id);
  if(pending.has(d.id)||writing.has(d.id)||failures.has(d.id)){toast('Сначала сохраните текущую диаграмму.');return;}
  if(active()!==d)return;
  try{await openVersionHistory(d,{revision:documents.get(d.id).revision,modal,request,toast,restore:async(snapshot,expectedRevision)=>{
    if(active()?.id!==d.id||sourceDirty()||pending.has(d.id)||writing.has(d.id))throw Error('Диаграмма изменилась. Откройте историю повторно.');
    const saved=await request('/api/diagrams/'+d.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({diagram:snapshot,revision:expectedRevision})});
    documents.set(d.id,saved);selected=null;undo=[];redo=[];validationMarks={diagramId:null,issues:[]};dialog.close();render();fit();toast('Версия восстановлена как новая ревизия.');
  }});}catch(e){toast(e.message);}
}
$('catalog-open').onclick=()=>catalogDialog(false);
$('validate-model').onclick=checkDiagram;
$('versions').onclick=versionHistory;
