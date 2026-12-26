import assert from 'node:assert/strict';
import test from 'node:test';
import { shape, renderGraph, exportBounds, toSVG } from '../graphics.mjs';

const node = (type,id=type,x=0,y=0,extra={}) => ({type,id,x,y,w:120,h:60,fill:'#fff',label:type,code:'1',...extra});

test('all additional shapes render own SVG markup',()=>{
  for (const type of ['inclusive','complex','eventBased','pool','externalPool','collapsedPool','datastore','annotation','boundaryEvent','material','information','systemModule','systemFunction','term','objectGroup','other','risk','interface','orgRole','externalUnit','orgGroup','externalReference']) {
    const markup=shape(node(type,type,0,0,{label:'X'}));
    assert.ok(markup.includes('<') && markup.includes('>X<'),type);
    assert.doesNotMatch(markup,/undefined|NaN/);
  }
});

test('BPMN symbols show marker details, pool z-order and edge markers',()=>{
  const nodes=[node('task','a',60,50,{taskKind:'user',loopKind:'sequential',compensation:true}),node('pool','p',0,0,{w:600,h:300}),node('eventBased','b',300,50),node('lane','l',32,0,{w:568,h:150}),node('boundaryEvent','c',300,200,{eventKind:'timer',interrupting:false})];
  const diagram={notation:'bpmn',title:'markers',nodes,edges:[{from:'a',to:'b',kind:'conditional',id:'ab'},{from:'a',to:'c',kind:'default',id:'ac'},{from:'b',to:'c',kind:'directionalAssociation',id:'bc'}]};
  const svg=renderGraph(diagram);
  assert.ok(svg.indexOf('data-node="p"')<svg.indexOf('data-node="l"'));
  assert.ok(svg.indexOf('data-node="l"')<svg.indexOf('data-node="a"'));
  assert.match(svg,/marker-start="url\(#conditional-start\)"/);
  assert.match(svg,/marker-start="url\(#default-start\)"/);
  assert.match(svg,/marker-end="url\(#directional-arrow\)"/);
  assert.match(svg,/stroke-dasharray="4 3"/);
  assert.doesNotMatch(svg,/undefined|NaN/);
  assert.ok(exportBounds(diagram).h>nodes[3].h);
  assert.match(toSVG(diagram),/<svg /);
});

test('IDEF0 external reference and tunnel markers use real endpoints',()=>{
  const diagram={notation:'idef0',title:'External',nodes:[node('externalReference','ex',0,0),node('activity','activity',250,0)],edges:[{id:'one',from:'ex',to:'activity',kind:'input',fromTunnel:true,toTunnel:true}]};
  const svg=renderGraph(diagram);
  assert.match(svg,/data-node="ex"/);
  assert.equal((svg.match(/M5 -5Q0 0 5 5/g)||[]).length,2);
  assert.doesNotMatch(svg,/NaN|undefined/);
});

test('BS6-style marker family uses distinct embedded black SVG symbols',()=>{
  for(const kind of ['user','manual','service','script','send','receive','businessRule']){
    const svg=shape(node('task','x',0,0,{w:144,h:70,taskKind:kind}));
    assert.match(svg,new RegExp('data-bpmn-marker="'+kind+'"'));
    assert.match(svg,/stroke="#000"/);
    assert.doesNotMatch(svg,/<image|undefined|NaN/);
  }
  assert.doesNotMatch(shape(node('task','x',0,0,{taskKind:'abstract'})),/data-bpmn-marker/);
  for(const kind of ['standard','parallel','sequential']){
    const svg=shape(node('subprocess','x',0,0,{loopKind:kind,compensation:true,subprocessKind:'adHoc'}));
    for(const mark of ['subprocess',kind,'compensation','adHoc'])assert.match(svg,new RegExp('data-bpmn-bottom="'+mark+'"'));
  }
  for(const kind of ['message','timer','conditional','signal','multiple','parallelMultiple','escalation','error','link','compensation','terminate','cancel']){
    const svg=shape(node('intermediate','x',0,0,{w:36,h:36,eventKind:kind,eventDirection:'catch'}));
    assert.match(svg,new RegExp('data-bpmn-event="'+kind+'"'));
    assert.doesNotMatch(svg,/undefined|NaN/);
  }
  for(const kind of ['input','output'])assert.match(shape(node('data','x',0,0,{w:42,h:52,dataKind:kind})),new RegExp('data-bpmn-data="'+kind+'"'));
  for(const type of ['exclusive','parallel','inclusive','complex','eventBased'])assert.match(shape(node(type,'x',0,0,{w:52,h:52})),new RegExp('data-bpmn-gateway="'+type+'"'));
});
