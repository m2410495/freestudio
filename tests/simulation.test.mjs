import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSimulation,runSimulation,normalizeSimulation} from '../simulation.mjs';
import {simulationReport,simulationReportNames} from '../simulation-reports.mjs';
import {validateDiagram,validateDocument,diagramDocument,makeNode} from '../model.mjs';
import {makeOfficeReport} from '../office-reports.mjs';
const d=(list,links,notation='bpmn')=>({id:'sim-test',notation,title:'Тест',nodes:list.map(([id,type],i)=>makeNode(notation,type,id,i*160,50,id,notation==='idef0'?String(i+1):'')),edges:links.map(([from,to],i)=>({id:'e'+i,from,to,kind:notation==='idef0'?'input':'sequence',label:notation==='idef0'?'Поток '+i:''}))});
const simple=()=>d([['s','start'],['a','task'],['e','end']],[['s','a'],['a','e']]);
const op=(value,cost=0,resources={})=>({duration:{type:'constant',value},delay:{type:'constant',value:0},cost,priority:0,resources});
function cfg(overrides={}){return {...defaultSimulation(),step:1,instances:3,arrival:{type:'constant',value:5},horizon:60,...overrides};}
test('queue, hourly rate, direct cost, and completed time',()=>{
 const r=runSimulation(simple(),cfg({resources:[{id:'r',type:'work',name:'Оператор',capacity:1,cost:60}],operations:{a:op(10,5,{r:1})}}));
 assert.equal(r.started,3);assert.equal(r.completed,3);assert.deepEqual(r.instances.map(x=>x.finished),[10,20,30]);
 assert.equal(r.cycle.mean,15);assert.equal(r.operations[0].waiting.mean,5);assert.equal(r.cost.mean,15);assert.equal(r.totalCost,45);
 assert.equal(r.resources[0].utilization,50);
});
test('material and fixed cost: stock shortage is pending not completed',()=>{
 const r=runSimulation(simple(),cfg({resources:[{id:'m',type:'material',name:'Материал',stock:4,cost:3,unit:'шт.'},{id:'f',type:'fixed',name:'Сбор',cost:2}],operations:{a:op(2,0,{m:2,f:1})}}));
 assert.equal(r.completed,2);assert.equal(r.blocked,1);assert.equal(r.totalCost,16);assert.equal(r.resources[0].remaining,0);
});
test('parallel split waits for both branches; XOR follows probabilities',()=>{
 const graph=d([['s','start'],['split','parallel'],['a','task'],['b','task'],['join','parallel'],['e','end']],[['s','split'],['split','a'],['split','b'],['a','join'],['b','join'],['join','e']]);
 let r=runSimulation(graph,cfg({instances:1,operations:{a:op(10),b:op(20)}}));assert.equal(r.cycle.mean,20);
 graph.nodes.filter(n=>['split','join'].includes(n.id)).forEach(n=>n.type='exclusive');
 r=runSimulation(graph,cfg({instances:1,operations:{a:op(10),b:op(20)},probabilities:{e1:100,e2:0}}));assert.equal(r.cycle.mean,10);
 assert.throws(()=>runSimulation(graph,cfg({probabilities:{e1:80,e2:0}})),/100%/);
});
test('OR join handles chosen branches and seed is reproducible',()=>{
 const graph=d([['s','event'],['split','or'],['a','function'],['b','function'],['join','or'],['e','event']],[['s','split'],['split','a'],['split','b'],['a','join'],['b','join'],['join','e']],'epc');
 const v=cfg({instances:5,operations:{a:op(10),b:op(20)},probabilities:{e1:100,e2:0}});
 const r=runSimulation(graph,v);assert.equal(r.completed,5);assert.equal(r.cycle.mean,10);assert.deepEqual(runSimulation(graph,v),r);
});
test('calendar, stepped rounding and horizon truncation',()=>{
 const calendar={start:540,end:600,days:[0,1,2,3,4]};
 const r=runSimulation(simple(),cfg({step:10,instances:1,horizon:1500,startDate:'2026-01-05T09:50',calendar,operations:{a:op(17)}}));
 assert.equal(r.instances[0].finished,1400);assert.equal(r.operations[0].duration.mean,20);
 const cut=runSimulation(simple(),cfg({instances:1,horizon:5,operations:{a:op(20)}}));assert.equal(cut.completed,0);assert.equal(cut.cycle.mean,null);
});
test('IDEF0 joins incoming dependencies from multiple starting blocks',()=>{
 const graph=d([['a','activity'],['b','activity'],['c','activity']],[['a','c'],['b','c']],'idef0');
 const r=runSimulation(graph,cfg({instances:1,operations:{a:op(5),b:op(20),c:op(3)}}));assert.equal(r.completed,1);assert.equal(r.cycle.mean,23);
});
test('all supported distributions, schema round trip and four docx outputs',async()=>{
 const distributions=[{type:'constant',value:3},{type:'uniform',min:2,max:4},{type:'triangular',min:2,max:5,mode:3},{type:'normal',mean:3,sd:0},{type:'lognormal',mean:3,sd:0},{type:'exponential',mean:3},{type:'gamma',mean:3,shape:2.5},{type:'erlang',mean:3,shape:2},{type:'discrete',values:[{value:3,probability:100}]}];
 for(const duration of distributions){const graph=simple();graph.simulation=cfg({operations:{a:{...op(0),duration}}});const normalized=validateDiagram(graph);assert.deepEqual(validateDocument(diagramDocument(normalized),graph.id),normalized);const r=runSimulation(normalized);assert.equal(r.started,3);assert.ok(r.operations[0].duration.mean>=0);}
 const graph=simple(),r=runSimulation(graph,cfg({operations:{a:op(5)}}));
 for(const k of Object.keys(simulationReportNames)){const report=await makeOfficeReport(simulationReport(graph,r,k));assert.equal(report.bytes[0],80);assert.ok(report.bytes.length>1000);assert.match(report.name,/\.docx$/);}
});
test('invalid resource quantity, disconnected graph and bad distributions rejected',()=>{
 const graph=simple();assert.throws(()=>normalizeSimulation(cfg({resources:[{id:'r',name:'Ресурс',type:'work',capacity:1,cost:0}],operations:{a:op(1,0,{r:2})}}),graph));
 assert.throws(()=>runSimulation({...graph,edges:graph.edges.slice(0,1)}),/Недостижимые/);
 assert.throws(()=>runSimulation(graph,cfg({arrival:{type:'discrete',values:[{value:1,probability:50}]}})),/100%/);
});


test('individual work shifts and material replenishment at operation completion',()=>{
 const graph=d([['s','start'],['a','task'],['b','task'],['e','end']],[['s','a'],['a','b'],['b','e']]);
 const r=runSimulation(graph,cfg({instances:1,startDate:'2026-01-05T00:00',horizon:100,
   resources:[{id:'m',type:'material',name:'Материал',stock:0,cost:5,unit:'шт.'},{id:'r',type:'work',name:'Работник',capacity:1,cost:60,calendar:{start:10,end:60,days:[0]}},{id:'p',type:'product',name:'Продукт',cost:0,unit:'шт.'}],
   operations:{a:{...op(10,0,{r:1}),outputs:{m:2}},b:{...op(5,0,{m:2}),outputs:{p:1},costShares:{p:100}}}}));
 assert.equal(r.completed,1);assert.equal(r.cycle.mean,25);
 const material=r.resources.find(x=>x.type==='material'),product=r.resources.find(x=>x.type==='product'),worker=r.resources.find(x=>x.type==='work');
 assert.equal(material.produced,2);assert.equal(material.used,2);assert.equal(material.remaining,0);assert.equal(product.produced,1);assert.equal(product.productionCost,10);assert.equal(worker.utilization,20);
});
test('incompatible calendars and invalid product cost allocation are rejected',()=>{
 const graph=simple(),resources=[{id:'r',type:'work',name:'Работник',capacity:1,cost:0,calendar:{start:10,end:60,days:[1]}}];
 assert.throws(()=>runSimulation(graph,cfg({resources,calendar:{start:0,end:90,days:[0]},operations:{a:op(1,0,{r:1})}})),/Нет общего/);
 const products=['p','q'].map(id=>({id,type:'product',name:id,unit:'шт.'}));
 assert.throws(()=>runSimulation(graph,cfg({resources:products,operations:{a:{...op(1),outputs:{p:1,q:1},costShares:{p:60,q:60}}}})),/100%/);
});

test('linked subprocesses expand synchronously and share catalog resources',()=>{
 const parent=d([['s','start'],['a','task'],['sub','subprocess'],['e','end']],[['s','a'],['a','sub'],['sub','e']]);
 const child=simple();child.id='child';parent.nodes.find(n=>n.id==='sub').processId=child.id;
 const r1={id:'p',objectId:'worker-1',type:'work',name:'Worker',capacity:1,cost:60};
 const r2={...r1,id:'c'};
 child.simulation=cfg({instances:100,resources:[r2],operations:{a:op(7,0,{c:1})}});
 const settings=cfg({instances:1,resources:[r1],operations:{a:op(3,0,{p:1}),sub:op(100)}});
 const r=runSimulation(parent,settings,[child]);
 assert.equal(r.completed,1);assert.equal(r.cycle.mean,10);assert.equal(r.cost.mean,10);
 assert.equal(r.resources.length,1);assert.equal(r.resources[0].objectId,'worker-1');
 assert.equal(r.operations.find(x=>x.diagramId==='child').rootNodeId,'sub');
 assert.ok(r.chronology.some(x=>x.diagramId==='child'&&x.rootNodeId==='sub'));
 assert.ok(r.playbackDiagram.nodes.some(x=>x.id==='sub'));
 child.simulation.resources[0].capacity=2;
 assert.throws(()=>runSimulation(parent,settings,[child]),/worker/i);
});
test('linked IDEF0 decomposition synchronizes independent activities',()=>{
 const parent=d([['a','activity'],['b','activity']],[['a','b']],'idef0');
 const child=d([['a','activity'],['b','activity'],['c','activity']],[['a','c'],['b','c']],'idef0');
 child.id='child-idef';child.parent={diagramId:parent.id,nodeId:'a',code:'1'};
 child.simulation=cfg({instances:8,operations:{a:op(5),b:op(7),c:op(2)}});
 const r=runSimulation(parent,cfg({instances:1,operations:{b:op(3)}}),[child]);
 assert.equal(r.completed,1);assert.equal(r.cycle.mean,12);
 assert.equal(r.operations.filter(x=>x.diagramId===child.id).length,3);
});
test('inclusive gateway supports explicit default and conditional probabilities',()=>{
 const graph=d([['s','start'],['split','exclusive'],['a','task'],['b','task'],['join','exclusive'],['e','end']],[['s','split'],['split','a'],['split','b'],['a','join'],['b','join'],['join','e']]);
 for(const n of graph.nodes.filter(n=>n.type==='exclusive'))n.type='inclusive';
 graph.edges[1].kind='conditional';graph.edges[2].kind='default';
 const r=runSimulation(graph,cfg({instances:1,operations:{a:op(2),b:op(8)},probabilities:{e1:0}}));
 assert.equal(r.cycle.mean,8);
 assert.throws(()=>runSimulation(graph,cfg()),/вероятности/);
 graph.nodes.find(n=>n.id==='split').type='eventBased';
 assert.throws(()=>runSimulation(graph,cfg()),/Неподдерживаемые/);
});
test('recursive process references and unsupported markers are rejected',()=>{
 const parent=d([['s','start'],['sub','subprocess'],['e','end']],[['s','sub'],['sub','e']]);
 const child=structuredClone(parent);child.id='cycle';
 parent.nodes[1].processId=child.id;child.nodes[1].processId=parent.id;
 assert.throws(()=>runSimulation(parent,cfg({instances:1}),[child]),/Рекурсивная/);
 const marked=simple();marked.nodes[1].loopKind='parallel';
 assert.throws(()=>runSimulation(marked,cfg()),/Неподдерживаемые/);
});


const comparisonBranch=()=>d([['s','start'],['init','task'],['split','exclusive'],['a','task'],['b','task'],['join','exclusive'],['e','end']],[['s','init'],['init','split'],['split','a'],['split','b'],['a','join'],['b','join'],['join','e']]);
test('typed variables and assignments are fresh per case and choose conditional XOR',()=>{
 const graph=comparisonBranch();
 const v=cfg({instances:3,variables:{count:0,approved:false,text:'new'},operations:{init:{...op(1),assignments:[{variable:'count',op:'add',value:1},{variable:'approved',op:'set',value:true},{variable:'text',op:'set',value:'done'}]},a:op(2),b:op(20)},conditions:{e2:{variable:'count',op:'eq',value:1},e3:{variable:'approved',op:'eq',value:false}}});
 const r=runSimulation(graph,v);assert.equal(r.completed,3);assert.equal(r.cycle.mean,3);
 assert.deepEqual(r.instances.map(c=>c.variables),Array.from({length:3},()=>({count:1,approved:true,text:'done'})));
 assert.equal(r.operations.find(x=>x.id==='b').completed,0);
 assert.deepEqual(normalizeSimulation(v,graph).simulation.conditions,v.conditions);
});
test('conditional XOR default, conflict and OR all true paths',()=>{
 const graph=comparisonBranch();graph.edges[3].kind='default';
 const v=cfg({instances:1,variables:{count:0},conditions:{e2:{variable:'count',op:'gt',value:1}},operations:{init:op(1),a:op(2),b:op(20)}});
 assert.equal(runSimulation(graph,v).cycle.mean,21);
 graph.edges[3].kind='conditional';v.conditions.e3={variable:'count',op:'lte',value:0};v.conditions.e2.op='gte';v.conditions.e2.value=0;
 assert.throws(()=>runSimulation(graph,v),/несколько условий XOR/);
 graph.nodes.filter(n=>n.type==='exclusive').forEach(n=>n.type='inclusive');
 assert.equal(runSimulation(graph,v).cycle.mean,21);
 assert.equal(runSimulation(graph,v).operations.find(x=>x.id==='a').completed,1);
});
test('typed schema rejects coercion, mixed branch policies, unknown and partial conditions',()=>{
 const graph=comparisonBranch(),base=cfg({variables:{count:2}});
 assert.throws(()=>normalizeSimulation({...base,conditions:{e2:{variable:'count',op:'eq',value:'2'}}},graph),/Тип/);
 assert.throws(()=>normalizeSimulation({...base,conditions:{e2:{variable:'count',op:'eq',value:2}}},graph),/каждой ветви/);
 assert.throws(()=>normalizeSimulation({...base,conditions:{missing:{variable:'count',op:'eq',value:2}}},graph),/Условие допустимо/);
 assert.throws(()=>normalizeSimulation({...base,conditions:{e2:{variable:'count',op:'eq',value:2},e3:{variable:'count',op:'ne',value:2}},probabilities:{e2:50}},graph),/смешивать/);
 assert.throws(()=>normalizeSimulation({...base,variables:{ok:true},operations:{init:{...op(1),assignments:[{variable:'ok',op:'add',value:true}]}}},graph),/числовое add/);
});
test('child variables are local and parent wrapper assignments happen at subprocess exit',()=>{
 const parent=d([['s','start'],['sub','subprocess'],['e','end']],[['s','sub'],['sub','e']]);const child=comparisonBranch();child.id='child';
 parent.nodes[1].processId=child.id;
 child.simulation=cfg({variables:{count:0},operations:{init:{...op(1),assignments:[{variable:'count',op:'add',value:1}]},a:op(2),b:op(20)},conditions:{e2:{variable:'count',op:'eq',value:1},e3:{variable:'count',op:'ne',value:1}}});
 const r=runSimulation(parent,cfg({instances:2,variables:{count:100},operations:{sub:{...op(100),assignments:[{variable:'count',op:'add',value:5}]}}}),[child]);
 assert.equal(r.cycle.mean,3);
 assert.deepEqual(r.instances.map(c=>c.variables),[{count:105},{count:105}]);
 assert.equal(r.operations.find(x=>x.diagramId==='child'&&x.sourceNodeId==='a').completed,2);
});
