import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readBS6Markers,isLocalMarkerRequest} from '../bs6-markers.mjs';
import {setLocalBpmnMarkers,shape} from '../graphics.mjs';
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="3" fill="AdditionalColor"/></svg>';
const node={id:'n',type:'task',label:'Task',w:144,h:70,fill:'#fff',taskKind:'user'};
test('local marker access is restricted to direct loopback requests',()=>{
  const request={socket:{remoteAddress:'127.0.0.1',localAddress:'127.0.0.1'},headers:{host:'127.0.0.1:4173'}};
  assert.ok(isLocalMarkerRequest(request));
  assert.ok(isLocalMarkerRequest({...request,headers:{host:'localhost:4173'}}));
  assert.equal(isLocalMarkerRequest({...request,headers:{host:'localhost:4173','x-forwarded-for':'192.168.0.1'}}),false);
  assert.equal(isLocalMarkerRequest({...request,headers:{host:'evil.example'}}),false);
  assert.equal(isLocalMarkerRequest({...request,socket:{...request.socket,remoteAddress:'192.168.1.4'}}),false);
});
test('loader supports partial installations, recolours placeholders, ignores unknown and unsafe SVGs',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'freestudio-marker-'));
  const fixtures={'Task_User.svg':svg,'Event_Signal.svg':svg,'Task_Service.svg':svg.replace('</svg>','<script>alert(1)</script></svg>'),'Task_Script.svg':svg.replace('</svg>','<path href="https://example.com/a"/></svg>'),'README.svg':svg};
  try{
    await Promise.all(Object.entries(fixtures).map(([name,value])=>writeFile(join(dir,name),value)));
    const markers=await readBS6Markers({FREESTUDIO_BS6_ASSET_DIR:dir},'win32');
    assert.deepEqual(Object.keys(markers).sort(),['event-signal-catch','event-signal-throw','task-user']);
    const decode=x=>Buffer.from(x.split(',')[1],'base64').toString('utf8');
    assert.match(decode(markers['event-signal-catch']),/fill="none"/);
    assert.match(decode(markers['event-signal-throw']),/fill="#000"/);
    assert.deepEqual(await readBS6Markers({FREESTUDIO_BS6_ASSET_DIR:'off'},'win32'),{});
    assert.deepEqual(await readBS6Markers({},'linux'),{});
    setLocalBpmnMarkers(markers);
    assert.match(shape(node),/data-bs6-marker="task-user"/);
    assert.match(shape({...node,taskKind:'service'}),/data-bpmn-marker="service"/);
    setLocalBpmnMarkers({'task-user':'https://example.com/user.svg'});
    assert.match(shape(node),/data-bpmn-marker="user"/);
  }finally{
    setLocalBpmnMarkers({});
    await Promise.all(Object.keys(fixtures).map(name=>unlink(join(dir,name)).catch(()=>{})));
    await rmdir(dir);
  }
});
