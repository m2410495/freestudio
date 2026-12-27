import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cp,mkdir,mkdtemp,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {createRequire} from 'node:module';
import {makeNode} from '../model.mjs';
const root=new URL('../',import.meta.url),temp=await mkdtemp(join(tmpdir(),'freestudio-idef-frame-')),port=process.env.FREESTUDIO_TEST_PORT??'4257';
const {chromium}=createRequire(import.meta.url)(process.env.FREESTUDIO_PLAYWRIGHT??'playwright');
const address='http://127.0.0.1:'+port;
let server,browser;
async function eventually(fn,ms=12000){
 const deadline=Date.now()+ms;while(Date.now()<deadline){
  const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,100));
 }
 throw Error('Expected state not reached');
}
try{
 await mkdir(join(temp,'data'));
 for(const name of await readdir(root))if(/\.(mjs|html|css|svg)$/.test(name))await cp(new URL(name,root),join(temp,name));
 const diagram={id:'frame-test',notation:'idef0',title:'IDEF0 frame test',nodes:[makeNode('idef0','activity','Operation',300,170,'activity','0')],
  edges:[{id:'in',from:null,to:'activity',kind:'input',label:'Input',fromFree:{frame:'left',t:.5}},{id:'out',from:'activity',to:null,kind:'output',label:'Output',toFree:{frame:'right',t:.5}}]};
 await writeFile(join(temp,'data','diagrams.json'),JSON.stringify([{diagram,revision:1}]));
 server=spawn(process.execPath,['server.mjs'],{cwd:temp,env:{...process.env,FREESTUDIO_HOST:'127.0.0.1',FREESTUDIO_PORT:port},stdio:['ignore','pipe','pipe']});
 await new Promise((ok,fail)=>{const timeout=setTimeout(()=>fail(Error('server timeout')),10000);server.stdout.once('data',()=>{clearTimeout(timeout);ok();});server.stderr.on('data',v=>process.stderr.write(v));server.once('exit',code=>{clearTimeout(timeout);fail(Error('server exit '+code));});});
 browser=await chromium.launch({executablePath:process.env.FREESTUDIO_CHROME,args:['--disable-gpu']});
 const page=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const get=async()=>{const r=await fetch(address+'/api/diagrams/frame-test');assert.equal(r.status,200);return (await r.json()).diagram;};
 await page.goto(address);
 await page.locator('#diagrams [data-diagram="frame-test"]').click();
 const width=page.locator('[data-field=frameWidth]'),height=page.locator('[data-field=frameHeight]');
 assert.equal(await width.inputValue(),'814.696');
 const grip=page.locator('#scene [data-frame-resize]');
 assert.equal(await grip.count(),1);
 await width.fill('1200');await width.press('Tab');
 await eventually(async()=>(await get()).frameSize?.w===1200);
 await height.fill('800');await height.press('Tab');
 await eventually(async()=>(await get()).frameSize?.h===800);
 const box=await grip.boundingBox();assert.ok(box);
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await page.mouse.down();await page.mouse.move(box.x+box.width/2+65,box.y+box.height/2+45,{steps:10});await page.mouse.up();
 const dragged=await eventually(async()=>{const d=await get();return d.frameSize?.w>1200&&d.frameSize?.h>800?d:null;});
 assert.deepEqual(dragged.nodes,diagram.nodes);
 assert.equal(dragged.edges[1].toFree.frame,'right');
 assert.equal(Number(await width.inputValue()),dragged.frameSize.w);
 await page.locator('[data-action=undo]').click();
 await eventually(async()=>(await get()).frameSize?.w===1200);
 await page.locator('[data-action=redo]').click();
 await eventually(async()=>(await get()).frameSize?.w===dragged.frameSize.w);
 await page.reload();await page.locator('#diagrams [data-diagram="frame-test"]').click();
 assert.equal(Number(await width.inputValue()),dragged.frameSize.w);
 await page.locator('[data-action=reset-frame]').click();
 await eventually(async()=>!(await get()).frameSize);
 assert.equal(await width.inputValue(),'814.696');
 assert.deepEqual(errors,[]);
 console.log('IDEF FRAME UI PASS: independent fields, resize grip, unchanged nodes/endpoints, undo and redo, persistence, reset');
}finally{
 if(browser)await browser.close();
 if(server){server.kill();if(server.exitCode===null)await new Promise(r=>server.once('exit',r));}
 if(resolve(temp).startsWith(resolve(tmpdir())+sep))await rm(temp,{recursive:true,force:true});
}
