import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cp,mkdir,mkdtemp,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {createRequire} from 'node:module';
import {diagramDocument,makeNode,example,decomposeDiagram} from '../model.mjs';
const root=new URL('../',import.meta.url),temp=await mkdtemp(join(tmpdir(),'freestudio-imports-')),port=process.env.FREESTUDIO_TEST_PORT??'4194';
const {chromium}=createRequire(import.meta.url)(process.env.FREESTUDIO_PLAYWRIGHT??'playwright');
let server,browser;
const addr='http://127.0.0.1:'+port,api=async(path,options)=>{const r=await fetch(addr+path,options);const v=await r.json();if(!r.ok)throw Error(v.error);return v;};
async function eventually(fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,100));}throw Error('Expected state not reached');}
const org=(id,title,folderId)=>({id,notation:'org',title,...(folderId?{folderId}:{}),nodes:[makeNode('org','position','Менеджер',100,100,'person')],edges:[]});
const source=(d,withId=false)=>JSON.stringify({...diagramDocument(d),...(withId?{id:d.id}:{})});
const file=(name,text)=>({name,mimeType:'application/json',buffer:Buffer.from(text)});
const resource=id=>'/api/diagrams/'+id;
const term=async page=>page.locator('#toast').textContent();
async function drop(page,selector,files) {
 await page.locator(selector).evaluate((target,files)=>{
   const transfer=new DataTransfer();
   for(const f of files)transfer.items.add(new File([f.text],f.name,{type:'application/json'}));
   for(const type of ['dragenter','dragover','drop']) target.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer}));
 },files);
}
try {
 await mkdir(join(temp,'data'));
 for(const name of await readdir(root))if(/\.(mjs|html|css|svg)$/.test(name))await cp(new URL(name,root),join(temp,name));
 const main=org('main','Исходная схема'),other=org('other','Другая схема','folder-b');
 const idef={...example('idef0'),id:'idef-root',folderId:'folder-a'};
 const child={...decomposeDiagram(idef,idef.nodes.find(n=>n.type==='activity')),id:'idef-child'};
 await writeFile(join(temp,'data','diagrams.json'),JSON.stringify([main,other,idef,child].map(diagram=>({diagram,revision:1}))));
 await writeFile(join(temp,'data','folders.json'),JSON.stringify([{id:'folder-a',title:'Папка А'},{id:'folder-b',title:'Папка Б'}]));
 server=spawn(process.execPath,['server.mjs'],{cwd:temp,env:{...process.env,FREESTUDIO_HOST:'127.0.0.1',FREESTUDIO_PORT:port},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('server timeout')),10000);server.stdout.once('data',()=>{clearTimeout(timer);resolve();});server.stderr.on('data',v=>process.stderr.write(v));server.once('exit',code=>{clearTimeout(timer);reject(Error('server exit '+code));});});
 browser=await chromium.launch({executablePath:process.env.FREESTUDIO_CHROME,args:['--disable-gpu']});
 const page=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(addr);
 const row=id=>page.locator('#diagrams [data-diagram="'+id+'"]'),folder=id=>page.locator('#diagrams [data-folder="'+id+'"]');
 await row('main').waitFor();
 // Real Playwright mouse DnD, not direct backend calls.
 await row('main').dragTo(folder('folder-a'));
 let moved=await eventually(async()=>{const v=await api(resource('main'));return v.diagram.folderId==='folder-a'?v:null;});
 assert.equal(moved.revision,2);
 await row('main').dragTo(folder('folder-b'));
 await eventually(async()=>(await api(resource('main'))).diagram.folderId==='folder-b');
 await row('main').dragTo(folder(''));
 await eventually(async()=>!(await api(resource('main'))).diagram.folderId);
 assert.equal((await api(resource('main'))).revision,4);
 // Selected folder sets default destination; files with same source ID still get unique IDs.
 await folder('folder-a').click();
 await page.locator('#import-global').click();
 assert.equal(await page.locator('#import-folder').inputValue(),'folder-a');
 const textA=source(org('same','Импорт А','folder-b'),true),textB=source(org('same','Импорт Б','folder-b'),true);
 await page.locator('#import-file').setInputFiles([file('a.json',textA),file('b.json',textB)]);
 const imported=await eventually(async()=>{const rows=await api('/api/diagrams');const x=rows.filter(r=>r.diagram.title.startsWith('Импорт '));return x.length===2?x:null;});
 assert.equal(new Set(imported.map(r=>r.diagram.id)).size,2);assert.ok(imported.every(r=>r.diagram.id!=='same'&&r.diagram.folderId==='folder-a'));
 await page.locator('#modal').waitFor({state:'hidden'});
 // A malformed member rejects the entire batch, leaving data untouched.
 const beforeCount=(await api('/api/diagrams')).length;
 await page.locator('#import-global').click();await page.locator('#import-folder').selectOption('folder-b');
 await page.locator('#import-file').setInputFiles([file('valid.json',source(org('x','Не импортировать'))),file('invalid.json','{broken')]);
 await page.locator('#import-error').waitFor();assert.match(await page.locator('#import-error').textContent(),/invalid.json/);
 assert.equal((await api('/api/diagrams')).length,beforeCount);
 await page.locator('#cancel-import').click();
 // File dropped onto a folder imports new, and open diagram is not overwritten.
 const mainBefore=await api(resource('main'));
 await drop(page,'#diagrams [data-folder="folder-b"]',[{name:'dropped.json',text:source(org('x','Перетащено'))}]);
 const dropped=await eventually(async()=>{const rows=await api('/api/diagrams');return rows.find(r=>r.diagram.title==='Перетащено');});
 assert.equal(dropped.diagram.folderId,'folder-b');assert.notEqual(dropped.diagram.id,'main');assert.deepEqual(await api(resource('main')),mainBefore);
 // Drop into editor prompts and cancel changes neither saved diagram nor current content.
 await row('other').click();const original=await api(resource('other'));
 const replacement=source(org('different','Заменённая схема','folder-a'),true);
 await drop(page,'#canvas',[{name:'replace.json',text:replacement}]);
 await page.locator('#confirm-replace').waitFor();
 assert.deepEqual(await api(resource('other')),original);
 await page.locator('#cancel-replace').click();
 assert.deepEqual(await api(resource('other')),original);
 await drop(page,'#canvas',[{name:'replace.json',text:replacement}]);
 await page.locator('#confirm-replace').click();
 const saved=await eventually(async()=>{const v=await api(resource('other'));return v.diagram.title==='Заменённая схема'?v:null;});
 assert.equal(saved.diagram.id,'other');assert.equal(saved.diagram.folderId,'folder-b');assert.equal(saved.revision,original.revision+1);
 assert.deepEqual((await api(resource('other')+'/versions/'+original.revision)).diagram,original.diagram);
 await page.locator('#modal').waitFor({state:'hidden'});
 // Invalid/multiple drops never enter the replacement dialog.
 await drop(page,'#canvas',[{name:'invalid.json',text:'not JSON'}]);
 await eventually(async()=>/invalid.json/.test(await term(page)));
 assert.equal(await page.locator('#confirm-replace').isVisible(),false);
 await drop(page,'#canvas',[{name:'a.json',text:replacement},{name:'b.json',text:replacement}]);
 await eventually(async()=>/один JSON/.test(await term(page)));
 assert.deepEqual(await api(resource('other')),saved);
 // Unsaved source edits are not discarded by a drop.
 await page.locator('#code-tab').click();
 const sourceInput=page.locator('#source'),edited=(await sourceInput.inputValue())+' ';
 await sourceInput.fill(edited);
 await drop(page,'#source-panel',[{name:'replace.json',text:replacement}]);
 await eventually(async()=>/Сначала примените изменения JSON/.test(await term(page)));
 assert.equal(await sourceInput.inputValue(),edited);assert.deepEqual(await api(resource('other')),saved);
 await page.locator('#reset-source').click();await page.locator('#visual-tab').click();
 // Parent replacement that would orphan an IDEF0 child fails (normal server PUT protection).
 if(!await row('idef-root').isVisible())await folder('folder-a').click();
 await row('idef-root').click();const existingIdef=await api(resource('idef-root'));
 await drop(page,'#canvas',[{name:'replace.json',text:replacement}]);
 await page.locator('#confirm-replace').click();await page.locator('#replace-error').waitFor();
 assert.deepEqual(await api(resource('idef-root')),existingIdef);
 await page.locator('#cancel-replace').click();
 // A valid replacement of a child preserves its hierarchy.
 const oldChild=await api(resource('idef-child'));
 if(!await row('idef-child').isVisible())await page.locator('#diagrams [data-toggle="diagram-idef-root"]').click();
 await row('idef-child').click();
 const childText=source({...oldChild.diagram,title:'Новая декомпозиция'});
 await drop(page,'#canvas',[{name:'child.json',text:childText}]);await page.locator('#confirm-replace').click();
 const newChild=await eventually(async()=>{const r=await api(resource('idef-child'));return r.diagram.title==='Новая декомпозиция'?r:null;});
 assert.deepEqual(newChild.diagram.parent,oldChild.diagram.parent);
 // Empty workspace imports a dropped file rather than replacing anything.
 const all=await api('/api/diagrams');
 await api('/api/diagrams/batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete',ids:all.map(r=>r.diagram.id),revisions:Object.fromEntries(all.map(r=>[r.diagram.id,r.revision]))})});
 await eventually(async()=>(await page.locator('#diagrams [data-diagram]').count())===0);
 await drop(page,'#canvas',[{name:'empty.json',text:source(org('x','Новая из пустого проекта'))}]);
 const created=await eventually(async()=>{const list=await api('/api/diagrams');return list.length===1?list[0]:null;});
 assert.equal(created.diagram.title,'Новая из пустого проекта');assert.equal(created.revision,1);
 assert.equal(await page.locator('#confirm-replace').isVisible(),false);
 assert.deepEqual(errors,[]);
 console.log('IMPORT UI PASS: folders/root mouse moves, multi-file atomic import, duplicate source IDs, invalid batch, folder file drop, confirm/cancel replacement+archive, unsaved edits, IDEF0 parent/child, empty project');
}finally{
 if(browser)await browser.close();
 if(server){server.kill();if(server.exitCode===null)await new Promise(r=>server.once('exit',r));}
 if(resolve(temp).startsWith(resolve(tmpdir())+sep+'freestudio-imports-'))await rm(temp,{recursive:true,force:true});
}
