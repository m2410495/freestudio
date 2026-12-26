import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp,mkdir,mkdtemp,readFile,readdir,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { makeNode } from '../model.mjs';
import { simulationReportNames } from '../simulation-reports.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.FREESTUDIO_PLAYWRIGHT??'playwright');
const root=new URL('../',import.meta.url), temp=await mkdtemp(join(tmpdir(),'freestudio-sim-')), port=process.env.FREESTUDIO_TEST_PORT??'4191';
let server,browser;
try{
 await mkdir(join(temp,'data'));
 for(const name of await readdir(root))if(/\.(mjs|html|css|svg)$/.test(name))await cp(new URL(name,root),join(temp,name));
 const d={id:'simulation-example',notation:'bpmn',title:'Тестовая имитация',nodes:[makeNode('bpmn','start','Старт',100,100,'start'),makeNode('bpmn','task','Обработка',200,100,'operation'),makeNode('bpmn','end','Конец',400,100,'end')],edges:[{id:'one',from:'start',to:'operation',kind:'sequence',label:''},{id:'two',from:'operation',to:'end',kind:'sequence',label:''}]};
 await writeFile(join(temp,'data','diagrams.json'),JSON.stringify([{diagram:d,revision:1}]));
 server=spawn(process.execPath,['server.mjs'],{cwd:temp,env:{...process.env,FREESTUDIO_HOST:'127.0.0.1',FREESTUDIO_PORT:port},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Server timeout')),12000);server.stdout.once('data',()=>{clearTimeout(timeout);resolve();});server.stderr.on('data',v=>process.stderr.write(v));server.once('exit',code=>{clearTimeout(timeout);reject(Error('Server exit '+code));});});
 browser=await chromium.launch({executablePath:process.env.FREESTUDIO_CHROME,args:['--disable-gpu']});
 const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:950}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+port);
 await page.locator('#simulation').click();
 await page.locator('[name=name]').fill('Тестовая имитация');
 await page.locator('[name=horizon]').fill('60');
 await page.locator('[name=step]').fill('1');
 await page.locator('[name=instances]').fill('3');
 await page.locator('[name="arrival.value"]').fill('5');
 await page.locator('[name="op.0.duration.value"]').fill('10');
 await page.locator('[data-add-resource=work]').click();
 await page.locator('[name="res.0.name"]').fill('Оператор');
 await page.locator('[name="res.0.cost"]').fill('60');
 await page.locator('[name="op.0.res.0"]').fill('1');
 await page.locator('[data-add-resource=product]').click();
 await page.locator('[name="res.1.name"]').fill('Готовый продукт');
 await page.locator('[name="op.0.out.1"]').fill('2');
 await page.locator('[name="op.0.share.1"]').fill('100');
 await page.locator('#sim-run').click();
 await page.locator('#sim-results h3').waitFor();
 assert.match(await page.locator('#sim-results').innerText(),/Результаты имитации/);
 const waiting=page.waitForEvent('download');await page.locator('#sim-json').click();const dl=await waiting;const r=JSON.parse(await readFile(await dl.path(),'utf8'));
 assert.equal(r.completed,3);assert.equal(r.cycle.mean,15);assert.equal(r.totalCost,30);assert.equal(r.resources.find(x=>x.type==='product').produced,6);assert.equal(r.resources.find(x=>x.type==='product').productionCost,30);
 for(const type of ['result','work','material','fixed']){const pending=page.waitForEvent('download');await page.locator('[data-sim-report='+type+']').click();const file=await pending;assert.equal(file.suggestedFilename(),simulationReportNames[type]+" 'Тестовая имитация'.docx");}
 await page.locator('#close-modal').click();
 await page.waitForTimeout(800);
 await page.reload();await page.locator('#simulation').click();assert.equal(await page.locator('[name="op.0.duration.value"]').inputValue(),'10');
 await page.locator('#sim-history').evaluate(el=>el.closest('details').open=true);
 await page.locator('#sim-history-open').click();await page.locator('#sim-results h3').waitFor();
 assert.match(await page.locator('#sim-results').innerText(),/Результаты имитации/);
 await page.locator('#sim-playback-map').evaluate(el=>el.closest('details').open=true);
 await page.locator('#sim-play').click();await page.waitForTimeout(500);await page.locator('#sim-play').click();
 assert.ok(await page.locator('#sim-playback-map svg [data-node]').count());
 await page.locator('[name=name]').fill('TO-BE');
 await page.locator('[name="op.0.duration.value"]').fill('5');
 await page.locator('#sim-run').click();
 await page.locator('#sim-tobe').waitFor({state:'attached'});
 await page.locator('#sim-compare').evaluate(el=>el.closest('details').open=true);
 await page.locator('#sim-compare-run').click();
 await page.locator('#sim-compare-result table').waitFor();
 assert.match(await page.locator('#sim-compare-result').innerText(),/Среднее время/);
 assert.deepEqual(errors,[]);
 console.log('UI PASS: settings, resources, simulation, JSON, 4 DOCX, saved settings and reload');
}finally{
 if(browser)await browser.close();
 if(server){server.kill();await new Promise(r=>server.once('exit',r));}
 // Temp directory is uniquely owned by this test, leaving actual user data untouched.
 if(temp.startsWith(tmpdir()+ (process.platform==='win32'?'\\':'/')))await rm(temp,{recursive:true,force:true});
}
