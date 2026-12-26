import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { officeReportFilename } from '../office-reports.mjs';
import { buildReport } from '../reports.mjs';

const root = new URL('../',import.meta.url);
const {chromium} = createRequire(import.meta.url)(process.env.FREESTUDIO_PLAYWRIGHT ?? 'playwright');
const fixtures = new URL('./fixtures/',import.meta.url);
const diagrams = await Promise.all((await readdir(fixtures)).map(async name => JSON.parse(await readFile(new URL(name,fixtures),'utf8'))));
const temp = await mkdtemp(join(tmpdir(),'freestudio-reports-'));
const out = fileURLToPath(new URL('../reports-examples/',import.meta.url));
const port = process.env.FREESTUDIO_TEST_PORT ?? '4173';
const address = 'http://127.0.0.1:'+port;
let server, browser, mcp;
try {
  await mkdir(join(temp,'data'));
  await mkdir(out,{recursive:true});
  for (const name of await readdir(root)) {
    if (/\.(mjs|html|css|svg)$/.test(name)) await cp(new URL(name,root),join(temp,name));
  }
  await writeFile(join(temp,'data','diagrams.json'),JSON.stringify(diagrams.map(diagram => ({diagram,revision:1}))));
  const env = {...process.env,FREESTUDIO_HOST:'127.0.0.1',FREESTUDIO_PORT:port};
  server = spawn(process.execPath,['server.mjs'],{cwd:temp,env,stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject) => {
    const timeout = setTimeout(() => reject(new Error('Server did not start')),10000);
    server.stdout.once('data',() => {clearTimeout(timeout); resolve();});
    server.stderr.on('data',data => process.stderr.write(data));
    server.once('exit',code => {clearTimeout(timeout); reject(new Error('Server exited: '+code));});
    server.once('error',reject);
  });
  const errors = [];
  browser = await chromium.launch({executablePath:process.env.FREESTUDIO_CHROME,args:['--disable-gpu']});
  const page = await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:950}});
  page.on('pageerror',error => errors.push(error.message));
  await page.goto(address);
  for (const d of diagrams.filter(d => !d.parent)) {
    await page.locator(`#diagrams [data-diagram="${d.id}"]`).click();
    const types = d.notation === 'org' ?
      [['department','commercial'],['position','sales'],['subject','sales']] :
      ['description','documents','matrix','regulation','children','descendants','roleMatrix',
        'check',...(d.notation === 'idef0' ? ['sadt'] : [])].map(t => [t]);
    for (const [type,target] of types) {
      await page.locator('#reports').click();
      await page.locator('#report-type').selectOption(type);
      if (target) await page.locator('#report-target').selectOption(target);
      const waiting = page.waitForEvent('download',{timeout:15000});
      await page.locator('#report-download').click();
      const download = await waiting;
      const extension = ['matrix','subject','roleMatrix'].includes(type) ? 'xlsx' : 'docx';
      assert.ok(download.suggestedFilename().endsWith('.'+extension));
      assert.match(download.suggestedFilename(),/[А-Яа-я]/);
      assert.equal(download.suggestedFilename(),officeReportFilename(buildReport(diagrams,{diagramId:d.id,type,targetId:target})));
      await download.saveAs(join(out,d.notation+'-'+type+'.'+extension));
    }
  }
  await page.locator('#diagrams [data-diagram="fixture-bpmn"]').click();
  await page.getByRole('button',{name:'Данные для отчётов'}).click();
  await page.locator('[name=result]').fill('Проверено через интерфейс');
  const saving = page.waitForResponse(response => response.url().endsWith('/api/diagrams/fixture-bpmn') && response.request().method() === 'PUT');
  await page.locator('#report-properties').getByRole('button',{name:'Сохранить'}).click();
  assert.ok((await saving).ok());
  const saved = await (await fetch(address+'/api/diagrams/fixture-bpmn')).json();
  assert.equal(saved.diagram.report.result,'Проверено через интерфейс');
  await page.locator('#export').click();
  await page.locator('#export-format').selectOption('svg');
  const svgDownload = page.waitForEvent('download');
  await page.locator('#image-download').click();
  assert.ok((await svgDownload).suggestedFilename().endsWith('.svg'));
  await page.locator('#code-tab').click();
  const json = JSON.parse(await page.locator('#source').inputValue());
  assert.equal(json.report.result,'Проверено через интерфейс');
  await page.locator('#visual-tab').click();
  await page.locator('#diagrams [data-diagram="fixture-idef0-a0"]').click();
  assert.equal(await page.locator('#diagram-title').textContent(),'Обработать заказ');
  await page.locator('#notation .parent-link').click();
  assert.equal(await page.locator('#diagram-title').textContent(),'Исполнение заказа');
  const jsonPath = join(temp,'import.json');
  await writeFile(jsonPath,JSON.stringify({notation:'bpmn',title:'Импорт проверки',nodes:[],edges:[]}));
  await page.locator('#import-global').click();
  const file = page.locator('input[type=file]').first();
  await file.setInputFiles(jsonPath);
  await page.getByText('Импорт проверки',{exact:true}).first().waitFor();
  mcp = spawn(process.execPath,['mcp.mjs'],{cwd:temp,env,stdio:['pipe','pipe','inherit']});
  mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_diagram',arguments:{id:'fixture-bpmn'}}})+'\n');
  const result = await new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(new Error('MCP deadline')),5000);
    mcp.stdout.once('data',data => {clearTimeout(timer); resolve(JSON.parse(data));});
  });
  assert.match(JSON.stringify(result),/Проверено через интерфейс/);
  assert.deepEqual(errors,[]);
  console.log('28 reports downloaded; metadata, SVG, JSON import, IDEF0 navigation and MCP verified.');
} finally {
  if (browser) await browser.close();
  mcp?.kill();
  if (server && server.exitCode === null) {
    await new Promise(resolve => {server.once('exit',resolve); server.kill();});
  }
  await rm(temp,{recursive:true,force:true});
}
