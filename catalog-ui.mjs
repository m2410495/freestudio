import {catalogTypes,catalogSearch,compatibleObjectTypes,resourceObjectTypes,usesOfObject} from './catalog.mjs';
const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const jsonOptions=(method,data)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
// Shared object picker/editor. The caller owns persistence of a link on its diagram.
export function openCatalog({objects=[],diagrams=[],modal,request,onChange=()=>{},focusUsage=()=>{},toast=()=>{},attach,linkContext}){
 const esc=escapeHtml;
 let rows=[...objects], selected=linkContext?.objectId||null, creating=false, busy=false;
 const compatible=linkContext?(linkContext.resource?resourceObjectTypes(linkContext.resource):compatibleObjectTypes(linkContext.notation,linkContext.node)):undefined;
 modal(linkContext?'Связь с объектом справочника':'Справочник объектов',`<section id="catalog-panel" class="catalog-panel">
 <div class="catalog-header"><input id="catalog-search" type="search" placeholder="Поиск по названию, коду или типу" aria-label="Поиск объектов"><select id="catalog-type" aria-label="Тип объекта"><option value="">Все типы</option>${Object.entries(catalogTypes).filter(([t])=>!compatible||compatible.includes(t)).map(([t,l])=>`<option value="${t}">${esc(l)}</option>`).join('')}</select><label><input id="catalog-archived" type="checkbox"> Архивные</label></div>
 <div class="catalog-layout" style="display:grid;grid-template-columns:minmax(180px,1fr) minmax(240px,1.3fr);gap:16px">
 <div class="catalog-list"><button type="button" data-action="create" ${compatible?.length===0?'disabled':''}>Создать объект</button><div id="catalog-rows" style="max-height:48vh;overflow:auto"></div></div>
 <div class="catalog-detail" id="catalog-detail"></div></div>
 <p id="catalog-error" role="alert" style="color:var(--danger,#b44444)"></p>
 </section>`);
 const panel=document.getElementById('catalog-panel');
 const q=id=>panel.querySelector('#'+id);
 if(rows.some(o=>o.id===selected&&o.archived))q('catalog-archived').checked=true;
 const setError=s=>{q('catalog-error').textContent=s??'';};
 const selectedObject=()=>rows.find(o=>o.id===selected);
 function renderList(){
   const visible=catalogSearch(rows,q('catalog-search').value,{type:q('catalog-type').value,archived:q('catalog-archived').checked,compatible});
   q('catalog-rows').innerHTML=visible.length?visible.map(o=>`<button type="button" class="catalog-row" style="display:block;text-align:left;width:100%;margin-top:5px" data-action="select" data-id="${esc(o.id)}" aria-pressed="${selected===o.id&&!creating}"><strong>${esc(o.name)}</strong><br><small>${esc(catalogTypes[o.type])}${o.code?' · '+esc(o.code):''}${o.archived?' · Архив':''}</small></button>`).join(''):'<p>Объекты не найдены.</p>';
 }
 function renderDetail(){
   const o=creating?null:selectedObject();
   if(!o&&!creating){
     q('catalog-detail').innerHTML=`<p>Выберите существующий объект или создайте новый. Имена могут совпадать: связь создаётся по постоянному ID.</p>${linkContext?.objectId?'<button type="button" data-action="detach">Удалить связь</button>':''}`;
     return;
   }
   const allowed=o?[o.type]:(compatible??Object.keys(catalogTypes));
   const name=o?.name??linkContext?.resource?.name??linkContext?.node?.label??linkContext?.title??'';
   const uses=o?usesOfObject(o.id,diagrams):[];
   q('catalog-detail').innerHTML=`<form id="catalog-form" class="catalog-fields" style="display:grid;gap:8px">
   <label>Тип <select name="type" ${o?'disabled':''} required>${allowed.map(t=>`<option value="${t}">${esc(catalogTypes[t])}</option>`).join('')}</select></label>
   <label>Название <input name="name" value="${esc(name)}" required maxlength="160"></label>
   <label>Код <input name="code" value="${esc(o?.code)}" maxlength="36"></label>
   <label>Свойства (JSON: текст, число, логическое значение)<textarea name="properties" rows="4" spellcheck="false">${esc(JSON.stringify(o?.properties??{},null,2))}</textarea></label>
   ${o?`<small>Постоянный ID: ${esc(o.id)}${o.archived?' · Архив':''}</small>`:''}
   <div><button type="submit">${creating?'Создать':'Сохранить'}</button>
   ${o?`<button type="button" data-action="archive">${o.archived?'Восстановить':'В архив'}</button>`:''}
   ${linkContext&&o&&!o.archived&&compatible.includes(o.type)?'<button type="button" data-action="attach">Связать</button>':''}
   ${linkContext?.objectId?'<button type="button" data-action="detach">Удалить связь</button>':''}</div>
   </form>
   ${o?`<div class="catalog-usage"><h3>Используется (${uses.length})</h3>${uses.length?uses.map((u,i)=>`<button type="button" data-action="usage" data-index="${i}" style="display:block;text-align:left;width:100%;margin-top:5px">${esc(u.diagramTitle)} · ${esc(u.label)} (${u.kind==='node'?'фигура':u.kind==='resource'?'ресурс':'диаграмма'})</button>`).join(''):'<p>Нет связей.</p>'}</div>`:''}`;
 }
 function render(){renderList();renderDetail();}
 function choose(o){selected=o?.id??null;creating=false;setError('');render();}
 function setBusy(v){busy=v;panel.querySelectorAll('button').forEach(b=>{b.disabled=v||b.getAttribute('data-action')==='create'&&compatible?.length===0;});}
 async function save(action){
   if(busy)return;
   setError('');
   try{
     setBusy(true);
     const o=selectedObject();
     let updated;
     if(action==='archive'){
       updated=await request('/api/catalog/'+encodeURIComponent(o.id),jsonOptions('PUT',{archived:!o.archived,revision:o.revision}));
     }else{
       const f=q('catalog-form');
       const data={type:creating?f.elements.type.value:o.type,name:f.elements.name.value,code:f.elements.code.value,properties:JSON.parse(f.elements.properties.value||'{}')};
       updated=creating?await request('/api/catalog',jsonOptions('POST',data)):await request('/api/catalog/'+encodeURIComponent(o.id),jsonOptions('PUT',{...data,revision:o.revision}));
     }
     rows=await request('/api/catalog');
     onChange(rows);
     if(updated.archived)q('catalog-archived').checked=true;
     q('catalog-search').value='';q('catalog-type').value='';
     choose(updated);toast('Справочник сохранён.');
   }catch(error){setError(error.message||'Не удалось сохранить объект.');}
   finally{setBusy(false);}
 }
 q('catalog-search').oninput=renderList;q('catalog-type').onchange=renderList;q('catalog-archived').onchange=renderList;
 panel.onsubmit=e=>{if(e.target.id==='catalog-form'){e.preventDefault();save('edit');}};
 panel.onclick=e=>{
   const b=e.target.closest('button[data-action]');if(!b||busy)return;
   switch(b.dataset.action){
     case 'create':creating=true;selected=null;setError('');render();q('catalog-form')?.elements.name.focus();break;
     case 'select':choose(rows.find(o=>o.id===b.dataset.id));break;
     case 'archive':save('archive');break;
     case 'attach':attach?.(selectedObject());break;
     case 'detach':attach?.(null);break;
     case 'usage':{const use=usesOfObject(selected,diagrams)[Number(b.dataset.index)];if(use)focusUsage(use);break;}
   }
 };
 render();
}