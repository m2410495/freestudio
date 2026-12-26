import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { diagramDocument, validateDiagram, validateDocument } from '../model.mjs';
import { availableReports, buildReport } from '../reports.mjs';
import { toSVG } from '../graphics.mjs';
import { makeOfficeReport } from '../office-reports.mjs';

const directory = new URL('./fixtures/',import.meta.url);
const diagrams = readdirSync(directory).map(name => JSON.parse(readFileSync(new URL(name,directory),'utf8')));
const get = (notation,type,options) => buildReport(diagrams,{diagramId:'fixture-'+notation,type,...options});
test('report metadata survives public JSON round trip and validates local lane references',() => {
  for (const d of diagrams) assert.deepEqual(validateDocument(diagramDocument(d),d.id),d);
  const invalid = structuredClone(diagrams.find(d => d.notation === 'bpmn'));
  invalid.nodes.find(n => n.id === 'draft').report.laneId = 'unknown';
  assert.throws(() => validateDiagram(invalid),{path:'nodes.3.report.laneId'});
});
test('process order survives flow and linked process cycles; roles are identified by reference',() => {
  const bpmn = get('bpmn','description',{depth:20});
  const summary = bpmn.sections.find(s => s.heading === 'Описание подпроцессов');
  assert.equal(summary.rows[0][1],'Создать заявку');
  assert.equal(summary.rows.filter(r => r[1].startsWith('Проверить комплектность')).length,1);
  assert.equal(bpmn.sections.filter(s => s.diagram).length,2);
  const epc = get('epc','matrix',{depth:20});
  assert.equal(epc.headers.filter(s => s === 'Менеджер по продажам').length,1);
  assert.ok(epc.rows.some(r => r[1].includes('В') && r[1].includes('И')));
  const bpmnMatrix = get('bpmn','matrix');
  assert.ok(bpmnMatrix.legend.some(([code]) => code === 'УР'));
  assert.ok(bpmnMatrix.legend.some(([code]) => code === 'консультирует'));
});
test('document headings preserve distinct IDs and separate routes',() => {
  const docs = get('bpmn','documents');
  assert.equal(docs.sections.length,2);
  assert.ok(docs.sections.every(s => s.heading.endsWith('Карточка заявки')));
  assert.deepEqual(docs.sections[0].rows.map(r => [r[5],r[6]]),[['Создание','Черновик'],['Вход','На проверке']]);
});
test('IDEF0 includes parent, child, typed flows and no ICOM mechanisms in document traffic',() => {
  const description = get('idef0','description');
  assert.equal(description.sections.filter(s => s.diagram).length,2);
  assert.ok(description.sections.find(s => s.heading === 'Управление функции'));
  const docs = get('idef0','documents');
  assert.equal(docs.sections.length,1);
  assert.equal(docs.sections[0].rows.length,2);
  const descendant = get('idef0-a0','description');
  assert.equal(descendant.sections.filter(s => s.diagram).length,2);
  assert.ok(toSVG(descendant.sections[0].diagram).includes('A-0'));
});
test('org reports distinguish subordination and link real activity',() => {
  const position = get('org','position',{targetId:'sales'});
  assert.equal(position.sections.find(s => s.heading === '1.2. Руководство').text,'Коммерческий отдел');
  assert.equal(position.sections.find(s => s.heading === '1.3. Функциональное руководство').text,'Финансовый отдел');
  const matrix = get('org','subject',{targetId:'sales'});
  assert.equal(matrix.rows[0][matrix.headers.indexOf('Создать заявку')],'И');
  assert.ok(matrix.rows[0].slice(1).every(Boolean));
});
test('empty diagrams and maximum node count produce office files',async () => {
  for (const notation of ['bpmn','epc','idef0','org','vad']) {
    const d = validateDiagram({id:'empty',notation,title:'Пустая диаграмма',nodes:[],edges:[]});
    for (const type of availableReports(d)) assert.ok(buildReport([d],{diagramId:d.id,type}));
  }
  const bpmn = diagrams.find(d => d.notation === 'bpmn');
  const nodes = Array.from({length:1000},(_,i) => ({...bpmn.nodes[3],report:undefined,id:'task-'+i}));
  const d = validateDiagram({...bpmn,nodes,edges:[]});
  const report = buildReport([d],{diagramId:d.id,type:'matrix'});
  assert.equal(report.rows.length,1001);
  const output = await makeOfficeReport(report);
  assert.ok(output.bytes.length > 100000);
  assert.deepEqual([...output.bytes.slice(0,4)],[0x50,0x4b,3,4]);
  const blank = validateDiagram({id:'empty',notation:'idef0',title:'Пустая диаграмма',nodes:[],edges:[]});
  const empty = await makeOfficeReport(buildReport([blank],{diagramId:blank.id,type:'documents'}));
  assert.ok(empty.name.endsWith('.docx'));
});

test('regulations have a separate template and model-driven sections',() => {
  for (const notation of ['bpmn','epc','idef0']) {
    const report = get(notation,'regulation');
    assert.match(report.title,/Регламент/);
    assert.ok(report.sections.some(s => s.heading === '1. Общие положения'));
    assert.ok(report.sections.some(s => s.heading === '2. Диаграмма процесса' && s.diagram));
  }
});

test('additional BS6 forms use independent data and verified role categories',() => {
  const segments = get('idef0','children');
  assert.equal(segments.sections[0].headerGroups[2][1],2);
  assert.ok(segments.sections[0].rows.some(r => r[1] === 'Проверить заказ' && r[2] === 'Вход'));
  const descendants = get('idef0','descendants');
  assert.ok(descendants.sections.some(s => s.heading === 'Дочерние единицы деятельности' && s.headers.length === 9));
  assert.ok(get('idef0','sadt').sections[0].rows.some(r => r[1] === 'Регламент обработки'));
  const check = get('idef0','check');
  assert.equal(check.sections.length,12);
  assert.ok(check.sections[1].issue);
  assert.match(check.sections[11].result,/Топология/);
  const roles = get('bpmn','roleMatrix');
  assert.ok(roles.legend.some(([code,name]) => code === 'ПУ' && name === 'Прочий участник'));
});
