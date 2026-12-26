import {validateModel,validationSummary} from './validation.mjs';
const fallbackEsc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const labels={error:'Ошибка',warning:'Предупреждение',info:'Рекомендация'};
const ranks={error:3,warning:2,info:1};
export function applyValidationHighlights(scene,issues=[]){
 if(!scene)return;
 const targets=new Map();
 for(const issue of issues)for(const [kind,ids] of [['node',issue.nodeIds],['edge',issue.edgeIds]])for(const id of ids??[]){
  const key=kind+':'+id;if(!targets.has(key)||ranks[issue.severity]>ranks[targets.get(key)])targets.set(key,issue.severity);
 }
 for(const el of scene.querySelectorAll('[data-node],[data-edge]')){
  el.removeAttribute('data-validation-severity');
  const kind=el.hasAttribute('data-node')?'node':'edge',id=el.getAttribute('data-'+kind),severity=targets.get(kind+':'+id);
  if(severity)el.setAttribute('data-validation-severity',severity);
 }
}
export function openValidation(diagram,{diagrams,modal,esc=fallbackEsc,focusIssue,highlightIssues}={}){
 const issues=validateModel(diagram,{diagrams}),counts=validationSummary(issues);
 modal('Проверка модели',`<div class="validation-panel">
 <p class="validation-subtitle">Структурная проверка: ${esc(diagram.title)}. Правила различают ошибки, предупреждения и рекомендации; модель не исправляется автоматически.</p>
 <div class="validation-summary" role="status"><span class="validation-badge error">Ошибки: <b>${counts.error}</b></span><span class="validation-badge warning">Предупреждения: <b>${counts.warning}</b></span><span class="validation-badge info">Рекомендации: <b>${counts.info}</b></span></div>
 <div class="validation-actions"><label class="field"><span>Показывать</span><select id="validation-filter"><option value="all">Все результаты</option>${Object.keys(labels).map(k=>`<option value="${k}">${labels[k]}</option>`).join('')}</select></label><button type="button" class="button subtle" id="validation-highlight">Подсветить на холсте</button><button type="button" class="button subtle" id="validation-clear">Снять подсветку</button></div>
 <div id="validation-results" class="validation-results" aria-live="polite">${issues.length?issues.map(i=>`<article class="validation-issue" data-severity="${i.severity}"><header><span class="validation-badge ${i.severity}">${labels[i.severity]}</span><strong>${esc(i.title)}</strong></header><p>${esc(i.message)}</p><p class="validation-suggestion">Как исправить: ${esc(i.suggestion)}</p>${(i.nodeIds.length||i.edgeIds.length)&&focusIssue?`<button type="button" class="button subtle" data-validation-issue="${esc(i.id)}">Показать на холсте →</button>`:''}</article>`).join(''):'<p class="validation-ok">Проверка прошла: нарушений по реализованным правилам не обнаружено.</p>'}</div>
 <p class="validation-subtitle">Проверка структуры не подтверждает полноту требований, корректность бизнес-логики или точное соответствие всем правилам стандарта.</p></div>`);
 const $=id=>document.getElementById(id);
 $('validation-filter').onchange=()=>{
  const selected=$('validation-filter').value;
  document.querySelectorAll('#validation-results [data-severity]').forEach(x=>{x.hidden=selected!=='all'&&x.dataset.severity!==selected;});
 };
 $('validation-highlight').onclick=()=>highlightIssues?.(issues);
 $('validation-clear').onclick=()=>highlightIssues?.([]);
 document.querySelectorAll('#validation-results [data-validation-issue]').forEach(button=>button.onclick=()=>{
  const i=issues.find(x=>x.id===button.dataset.validationIssue);if(i)focusIssue?.(i);
 });
 return issues;
}
