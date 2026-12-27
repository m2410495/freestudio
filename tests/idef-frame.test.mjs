import test from 'node:test';
import assert from 'node:assert/strict';
import {idefSheet,makeNode,validateDiagram,validateDocument,diagramDocument} from '../model.mjs';
import {bounds,idefGeometry,toSVG,framePoint} from '../graphics.mjs';
import {defaultSimulation,runSimulation} from '../simulation.mjs';
import {diffDiagrams} from '../versions.mjs';

const fixture=()=>({id:'idef-frame',title:'IDEF0',notation:'idef0',
 nodes:[makeNode('idef0','activity','Operation',300,170,'activity','0')],
 edges:[
  {id:'in',from:null,to:'activity',kind:'input',label:'Input',fromFree:{frame:'left',t:.5}},
  {id:'out',from:'activity',to:null,kind:'output',label:'Output',toFree:{frame:'right',t:.5}},
  {id:'control',from:null,to:'activity',kind:'control',label:'Control',fromFree:{frame:'top',t:.5}},
  {id:'mech',from:null,to:'activity',kind:'mechanism',label:'Mechanism',fromFree:{frame:'bottom',t:.5}}
 ]});
test('legacy frame retains natural dimensions and explicit width and height persist through JSON',()=>{
 const d=fixture();
 assert.deepEqual(bounds(d),idefSheet);
 d.frameSize={w:1300,h:850};
 const normalized=validateDiagram(d);
 assert.deepEqual(normalized.frameSize,d.frameSize);
 const roundTrip=validateDocument(diagramDocument(normalized),'other');
 assert.deepEqual(roundTrip.frameSize,{w:1300,h:850});
 assert.deepEqual(bounds(roundTrip),{...idefSheet,w:1300,h:850});
 assert.deepEqual(roundTrip.nodes[0],normalized.nodes[0]);
 assert.equal(validateDiagram(fixture()).frameSize,undefined);
 for(const frameSize of [null,{w:2,h:800},{w:1000,h:0},{w:1000,h:220001},{w:'1200',h:800},{w:1200}]){
  assert.throws(()=>validateDiagram({...d,frameSize}),e=>e.path==='frameSize');
 }
});
test('all four frame-relative endpoints follow resized frame and SVG exports the adjusted sheet',()=>{
 const d=fixture();d.frameSize={w:1600,h:700};
 const f=bounds(d);
 for(const edge of d.edges){
  const end=edge.fromFree?'from':'to',free=edge[end+'Free'];
  assert.deepEqual(idefGeometry(d,edge)[end].xy,framePoint(f,free.frame,free.t));
 }
 const svg=toSVG(d);
 assert.match(svg,/width="1600" height="700"/);
 assert.ok(!svg.includes('data-frame-resize'));
 const out=d.edges[1];
 assert.equal(idefGeometry(d,out).to.xy[0],f.x+f.w);
});
test('manual size is a minimum and content or manual routes expand frame without altering stored dimensions',()=>{
 const d=fixture();d.frameSize={w:1000,h:700};d.frameOrigin={x:100,y:100};
 d.nodes[0].x=-100;d.nodes[0].y=850;
 d.edges[0].waypoints=[{x:1600,y:300},{x:1600,y:900}];
 const f=bounds(d);
 assert.ok(f.x<=-124);
 assert.ok(f.x+f.w>=1624);
 assert.ok(f.y+f.h>=900+24+f.footer);
 assert.deepEqual(d.frameSize,{w:1000,h:700});
 assert.deepEqual(d.frameOrigin,{x:100,y:100});
 assert.equal(idefGeometry(d,d.edges[1]).to.xy[0],f.x+f.w);
 delete d.frameSize;
 const auto=bounds(d);
 assert.ok(auto.x+auto.w>=1624);
 assert.ok(auto.y+auto.h-auto.footer>=900+24);
});

test('simulation playback and version comparison retain explicit frame size',()=>{
 const d=fixture(),before=structuredClone(d);
 d.frameSize={w:1300,h:850};d.frameOrigin={x:100,y:100};
 const result=runSimulation(d,{...defaultSimulation(),instances:1,horizon:60,arrival:{type:'constant',value:1},operations:{activity:{duration:{type:'constant',value:1}}}});
 assert.deepEqual(result.playbackDiagram.frameSize,d.frameSize);
 assert.deepEqual(result.playbackDiagram.frameOrigin,d.frameOrigin);
 assert.ok(diffDiagrams(before,d).metadata.some(change=>change.path[0]==='frameSize'));
});
