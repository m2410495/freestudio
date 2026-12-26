export const reportFields = {
  description:'Описание', start:'Начало', result:'Результат', deadline:'Требования к срокам',
  goals:'Цели', deviations:'Управление отклонениями', metrics:'Показатели процесса', terms:'Термины и сокращения',
  company:'Организация на титульном листе', tasks:'Задачи подразделения', functions:'Функции подразделения',
  duties:'Обязанности', requirements:'Требования к должности', rights:'Права', liability:'Ответственность',
  manager:'Руководитель', objectType:'Тип объекта', status:'Статус документа', operation:'Операция с документом',
  route:'Маршрут документа', external:'Внешний поставщик или получатель', laneId:'Дорожка', subject:'Субъект', document:'Документ',
  assignments:'Отношения ответственности',
};
export const responsibilityLabels = {
  owns:'владеет', performs:'выполняет', informed_completion:'информирован о выполнении',
  supports:'поддерживает', assists:'способствует', approves:'утверждает результат',
  consults:'консультирует', decides:'принимает решение', informed_exception:'информирован о нестандартном завершении',
  reports_results:'информирует о результатах', technical_responsibility:'отвечает за техническую часть',
  it_responsibility:'отвечает по ИТ',
};
export const reportCodes = {
  owns:'В', performs:'И', informed_completion:'ИВ', supports:'Пдж', assists:'СВ', approves:'УР',
};
export const documentOperations = ['Создание','Использование','Получение','Передача','Изменение','Утверждение'];
export function reportKeys(notation, scope, type) {
  if (notation === 'vad') return [];
  if (scope === 'edge') return notation === 'org' ? [] :
    ['document','status','operation','route','external'];
  if (notation === 'org') return scope === 'node' ?
    ['description',...(type === 'department' ? ['manager','tasks','functions'] : ['requirements','duties']),'rights','liability'] : ['company'];
  if (scope === 'diagram') return ['description','start','result','deadline','company','goals','deviations','metrics','terms','assignments'];
  if (['task','subprocess','activity','function','process'].includes(type)) {
    return ['description','start','result','deadline','assignments',...(['task','subprocess'].includes(type) ? ['laneId'] : [])];
  }
  if (['role','lane','pool','externalPool','collapsedPool','system','systemModule','systemFunction'].includes(type)) return ['subject'];
  if (['boundary','externalReference','data','document','database','datastore','material','information','term','objectGroup','other'].includes(type)) return ['document','objectType'];
  return [];
}
export function normalizeReport(value, path, check, key, fields) {
  if (value === undefined) return {};
  const object = v => v && typeof v === 'object' && !Array.isArray(v);
  check(object(value),'Ожидается объект свойств отчёта.',path);
  const reference = (ref, at) => {
    check(object(ref) && key(ref.nodeId) && (ref.diagramId === undefined || key(ref.diagramId)),
      'Укажите nodeId и, для другой диаграммы, diagramId.',at);
    return {nodeId:ref.nodeId,...(ref.diagramId ? {diagramId:ref.diagramId} : {})};
  };
  const report = {};
  for (const [field, data] of Object.entries(value)) {
    const at = path+'.'+field;
    check(fields.includes(field),'Недопустимое свойство отчёта.',at);
    if (['subject','document','manager'].includes(field)) report[field] = reference(data,at);
    else if (field === 'assignments') {
      check(Array.isArray(data) && data.length <= 100,'Допускается до 100 назначений.',at);
      report[field] = data.map((item,index) => {
        const p = at+'.'+index;
        check(object(item) && Object.hasOwn(responsibilityLabels,item.kind),'Неизвестный вид ответственности.',p+'.kind');
        check(item.code === undefined || (typeof item.code === 'string' && item.code.trim() && item.code.length <= 20),
          'Введите сокращение длиной до 20 символов.',p+'.code');
        return {subject:reference(item.subject,p+'.subject'),kind:item.kind,...(item.object ? {object:reference(item.object,p+'.object')} : {}),...(item.code ? {code:item.code.trim()} : {})};
      });
    } else {
      check(typeof data === 'string' && data.length <= 4000,'Допускается текст до 4000 символов.',at);
      if (field === 'laneId') check(key(data),'Некорректный ID дорожки.',at);
      if (field === 'operation') check(documentOperations.includes(data),'Неизвестная операция с документом.',at);
      if (data.trim()) report[field] = data.trim();
    }
  }
  return Object.keys(report).length ? {report} : {};
}
