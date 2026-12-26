import test from 'node:test';
import assert from 'node:assert/strict';
import {validateModel,validationSummary} from '../validation.mjs';
import {applyValidationHighlights} from '../validation-ui.mjs';
const n=(id,type,extra={})=>({id,type,label:id,x:0,y:0,w:100,h:50,...extra});
const e=(id,from,to,kind='sequence',extra={})=>({id,from,to,kind,label:'',...extra});
const d=(notation,nodes,edges,extra={})=>({id:'diagram',title:'Проверка',notation,nodes,edges,...extra});
const rule=(issues,key)=>issues.filter(x=>x.rule===key);
test('valid simple BPMN remains unchanged with no structural errors',()=>{
 const diagram=d('bpmn',[n('s','start'),n('a','task'),n('z','end')],[e('1','s','a'),e('2','a','z')]);
 const before=JSON.stringify(diagram);
 assert.equal(validationSummary(validateModel(diagram)).error,0);
 assert.equal(JSON.stringify(diagram),before);
});
test('BPMN: broken sequence, unreachable node and terminal orientation target actual elements',()=>{
 const diagram=d('bpmn',[n('s','start'),n('a','task'),n('z','end'),n('lonely','task'),n('data','data')],[e('1','s','a'),e('2','a','z'),e('3','z','s'),e('4','data','a'),e('5','a','missing')]);
 const issues=validateModel(diagram);
 assert.ok(rule(issues,'unreachable').some(x=>x.nodeIds.includes('lonely')));
 assert.ok(rule(issues,'startIncoming').some(x=>x.edgeIds.includes('3')));
 assert.ok(rule(issues,'endOutgoing').some(x=>x.edgeIds.includes('3')));
 assert.ok(rule(issues,'sequenceEndpoint').some(x=>x.edgeIds.includes('4')));
 assert.ok(rule(issues,'missingEnd').some(x=>x.edgeIds.includes('5')));
 assert.ok(issues.every(x=>x.suggestion));
});
test('simulation XOR probabilities use actual outgoing edge IDs',()=>{
 const diagram=d('bpmn',[n('s','start'),n('x','exclusive'),n('a','task'),n('b','task'),n('z','end')],
 [e('1','s','x'),e('a','x','a'),e('b','x','b'),e('3','a','z'),e('4','b','z')],{simulation:{probabilities:{a:60,b:30},operations:{a:{duration:{type:'constant',value:1}},b:{duration:{type:'constant',value:1}}}}});
 assert.equal(rule(validateModel(diagram),'xorProbability')[0].severity,'error');
 diagram.simulation.probabilities.b=40;
 assert.equal(rule(validateModel(diagram),'xorProbability').length,0);
});
test('EPC validation checks alternating flow and starts/ends without flagging role associations',()=>{
 const diagram=d('epc',[n('s','event'),n('a','function'),n('b','function'),n('role','role'),n('z','event')],
 [e('1','s','a'),e('2','a','b'),e('3','b','z'),e('role-link','role','a','performs')]);
 const issues=validateModel(diagram);
 assert.ok(rule(issues,'epcAlternation').some(x=>x.edgeIds.includes('2')));
 assert.equal(rule(issues,'sequenceEndpoint').length,0);
 assert.equal(rule(issues,'epcRole').length,0);
});
test('org hierarchy cycles and multiple parents are correctly identified; functional relation is not administrative',()=>{
 const diagram=d('org',[n('a','department'),n('b','position'),n('c','department')],[e('1','a','b','hierarchy'),e('2','b','a','hierarchy'),e('3','c','b','hierarchy'),e('4','a','c','functional')]);
 const issues=validateModel(diagram);
 assert.ok(rule(issues,'orgCycle').some(x=>x.nodeIds.includes('a')&&x.nodeIds.includes('b')&&!x.nodeIds.includes('c')));
 assert.ok(rule(issues,'orgParents').some(x=>x.nodeIds.includes('b')));
 assert.ok(!rule(issues,'orgCycle').some(x=>x.edgeIds.includes('4')));
});
test('IDEF0 distinguishes external free borders and incomplete context; no false cycle warnings without simulation',()=>{
 const diagram=d('idef0',[n('a','activity',{code:'0'})],[
 e('input',null,'a','input',{label:'Вход',fromFree:{frame:'left',t:.5},toPort:{side:'left',t:.5}}),
 e('output','a',null,'output',{label:'Результат',toFree:{frame:'right',t:.5},fromPort:{side:'right',t:.5}}),
 e('control',null,'a','control',{label:'Правила',fromFree:{frame:'top',t:.5},toPort:{side:'top',t:.5}})
 ]);
 const issues=validateModel(diagram);
 assert.equal(rule(issues,'missingEnd').length,0);
 assert.equal(rule(issues,'idefContext').length,0);
 assert.equal(rule(issues,'idefOutput').length,0);
 assert.equal(rule(issues,'idefControl').length,0);
 assert.equal(validationSummary(issues).error,0);
 diagram.nodes.push(n('b','activity',{code:'1'}));
 assert.ok(rule(validateModel(diagram),'idefContext').length>0);
});
test('IDEF0 balance identifies missing parental flow and VAD partial overlap is actionable',()=>{
 const parent=d('idef0',[n('a','activity',{code:'0'})],[e('1',null,'a','input',{label:'Исходные данные',fromFree:{frame:'left',t:.5}})]);
 const child={...d('idef0',[n('b','activity',{code:'1'})],[]),id:'child',parent:{diagramId:'diagram',nodeId:'a',code:'0'}};
 assert.match(rule(validateModel(child,{diagrams:[parent,child]}),'idefBalance')[0].message,/Исходные данные/);
 const vad=d('vad',[n('g','vadGroup',{w:300,h:200}),n('f','vadFunction',{x:250,y:20,w:100,h:60,processId:'other'})],[]);
 const issues=validateModel(vad,{diagrams:[vad]});
 assert.ok(rule(issues,'vadContainment').some(x=>x.nodeIds.includes('f')));
 assert.ok(rule(issues,'processReference').some(x=>x.nodeIds.includes('f')));
});
test('report links honor local and cross-diagram identity',()=>{
 const diagram=d('bpmn',[n('s','start'),n('a','task',{report:{assignments:[{subject:{diagramId:'org',nodeId:'role'},kind:'performs'}]}}),n('z','end')],[e('1','s','a'),e('2','a','z')]);
 assert.equal(rule(validateModel(diagram),'reportReference').length,0);
 assert.equal(rule(validateModel(diagram,{diagrams:[diagram]}),'reportReference').length,1);
 assert.equal(rule(validateModel(diagram,{diagrams:[diagram,{id:'org',nodes:[{id:'role'}]}]}),'reportReference').length,0);
});
test('highlight resolver prioritises errors and clears stale highlights',()=>{
 const element=(kind,id)=>{const a=new Map([['data-'+kind,id]]);return {a,hasAttribute:k=>a.has(k),getAttribute:k=>a.get(k),setAttribute:(k,v)=>a.set(k,v),removeAttribute:k=>a.delete(k)};};
 const elems=[element('node','a'),element('edge','1'),element('node','b')],scene={querySelectorAll:()=>elems};
 applyValidationHighlights(scene,[{severity:'warning',nodeIds:['a','b'],edgeIds:['1']},{severity:'error',nodeIds:['a'],edgeIds:[]}]);
 assert.equal(elems[0].a.get('data-validation-severity'),'error');
 assert.equal(elems[1].a.get('data-validation-severity'),'warning');
 applyValidationHighlights(scene,[]);
 assert.ok(elems.every(e=>!e.a.has('data-validation-severity')));
});

test('BPMN new gateways, conditional/default flows and artifacts remain valid',()=>{
 const nodes=[n('s','start'),n('a','task',{taskKind:'service',loopKind:'standard'}),n('g','inclusive'),n('c','complex'),n('z','end'),n('b','task'),n('pool','pool'),n('external','externalPool'),n('closed','collapsedPool'),n('data','data',{dataKind:'input'}),n('store','datastore'),n('risk','risk'),n('note','annotation')];
 const edges=[e('1','s','a'),e('2','a','g'),e('3','g','c','conditional'),e('4','g','b','default'),e('5','b','c'),e('6','c','z'),e('7','data','a','directionalAssociation'),e('8','risk','a','riskInfluence'),e('9','store','b','association'),e('10','external','a','message')];
 assert.equal(validationSummary(validateModel(d('bpmn',nodes,edges))).error,0);
 edges.push(e('bad','g','z','default'),e('badArtifact','note','z','conditional'));
 const issues=validateModel(d('bpmn',nodes,edges));
 assert.ok(rule(issues,'defaultFlow').some(i=>i.edgeIds.includes('bad')&&i.edgeIds.includes('4')));
 assert.ok(rule(issues,'sequenceEndpoint').some(i=>i.edgeIds.includes('badArtifact')));
});
test('BPMN boundary handlers follow reachable hosts and validate attachment and trigger',()=>{
 const nodes=[n('s','start'),n('a','task'),n('z','end'),n('t','boundaryEvent',{attachedTo:'a',eventKind:'timer',interrupting:false}),n('b','task'),n('exceptionEnd','end')];
 const edges=[e('1','s','a'),e('2','a','z'),e('3','t','b'),e('4','b','exceptionEnd')];
 const diagram=d('bpmn',nodes,edges);
 assert.equal(validationSummary(validateModel(diagram)).error,0);
 nodes[3].attachedTo='missing';nodes[3].eventKind='terminate';
 const issues=validateModel(diagram);
 assert.ok(rule(issues,'boundaryAttachment').some(i=>i.nodeIds.includes('t')));
 assert.ok(rule(issues,'eventTrigger').some(i=>i.nodeIds.includes('t')));
 assert.ok(rule(issues,'unreachable').some(i=>i.nodeIds.includes('b')));
 nodes[3].attachedTo='a';nodes[3].eventKind='error';
 edges.push(e('5','s','t'));
 const invalid=validateModel(diagram);
 assert.ok(rule(invalid,'boundaryIncoming').some(i=>i.edgeIds.includes('5')));
 assert.ok(rule(invalid,'eventTrigger').some(i=>i.nodeIds.includes('t')));
});
test('BPMN event-based gateway only accepts receiving tasks and catch events',()=>{
 const nodes=[n('s','start'),n('g','eventBased'),n('catch','intermediate',{eventKind:'message',eventDirection:'catch'}),n('receive','task',{taskKind:'receive'}),n('z','end')];
 const edges=[e('1','s','g'),e('2','g','catch'),e('3','g','receive'),e('4','catch','z'),e('5','receive','z')];
 const diagram=d('bpmn',nodes,edges);
 assert.equal(validationSummary(validateModel(diagram)).error,0);
 nodes[2].eventDirection='throw';nodes[3].taskKind='send';
 assert.equal(rule(validateModel(diagram),'eventBasedTarget').length,2);
});
test('EPC interface and functional objects do not enter control-flow graph',()=>{
 const nodes=[n('s','interface'),n('a','function'),n('z','event'),...['material','information','systemModule','systemFunction','term','objectGroup','other','risk','role'].map(t=>n(t,t))];
 const edges=[e('1','s','a'),e('2','a','z'),e('3','material','a','isInput'),e('4','a','information','outputObject'),e('5','systemModule','a','systemSupports'),e('6','systemFunction','a','systemPerforms'),e('7','role','a','performs'),e('8','risk','a','riskInfluence')];
 assert.equal(validationSummary(validateModel(d('epc',nodes,edges))).error,0);
 edges.push(e('wrong','a','systemFunction'));
 assert.ok(rule(validateModel(d('epc',nodes,edges)),'sequenceEndpoint').some(i=>i.edgeIds.includes('wrong')));
});
test('Org groups, roles and VAD resources do not create false administrative roots or cycles',()=>{
 const org=d('org',[n('a','department'),n('b','position'),n('g','orgGroup'),n('r','orgRole'),n('x','externalUnit')],[e('1','a','b','hierarchy'),e('2','a','g','membership'),e('3','b','r','assignment'),e('4','x','a','composition')]);
 assert.equal(validateModel(org).length,0);
 org.edges.push(e('wrong','a','b','assignment'));
 assert.equal(rule(validateModel(org),'orgRelation').length,1);
 const vad=d('vad',[n('a','vadFunction'),n('b','vadFunction'),n('data','information'),n('material','material'),n('system','systemFunction')],[e('1','a','b','precedes'),e('2','a','data','outputObject'),e('3','material','a','isInput'),e('4','system','b','usedBy')]);
 assert.equal(validateModel(vad).length,0);
 vad.edges.push(e('wrong','data','a','precedes'));
 assert.equal(rule(validateModel(vad),'vadRelation').length,1);
});
