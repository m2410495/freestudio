import { DiagramError, detachDiagram, validateDocument } from './model.mjs';

const tokens = /"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:]+/g;

function fieldLocation(text,path) {
  const iterator = text.matchAll(tokens);
  let token = iterator.next().value;
  const advance = () => { token = iterator.next().value; };
  function skip() {
    if (!token) return;
    if (token[0] !== '{' && token[0] !== '[') { advance(); return; }
    let depth = 0;
    do {
      if (token[0] === '{' || token[0] === '[') depth++;
      if (token[0] === '}' || token[0] === ']') depth--;
      advance();
    } while (token && depth);
  }
  function find(parts,index) {
    if (!token) return {start:0,end:1};
    const fallback = {start:token.index,end:token.index+Math.min(token[0].length,80)};
    if (index === parts.length) return fallback;
    if (token[0] === '{') {
      advance();
      while (token && token[0] !== '}') {
        const name = JSON.parse(token[0]);
        advance();
        advance();
        if (name === parts[index]) return find(parts,index+1);
        skip();
        if (token?.[0] === ',') advance();
      }
    } else if (token[0] === '[') {
      advance();
      let item = 0;
      while (token && token[0] !== ']') {
        if (String(item++) === parts[index]) return find(parts,index+1);
        skip();
        if (token?.[0] === ',') advance();
      }
    }
    return fallback;
  }
  return find(path ? path.split('.') : [],0);
}
function rangeInfo(text,start,end) {
  const before = text.slice(0,start);
  return {start,end,line:before.split('\n').length,column:start-before.lastIndexOf('\n')};
}
function syntaxError(text,error) {
  const message = error.message.replace(/\s+at position \d+.*$/,'');
  const match = error.message.match(/\bposition (\d+)/);
  let start = match ? Number(match[1]) : /end of JSON/i.test(message) ? text.length : undefined;
  if (start === undefined) {
    const literal = /^(?:[{}\[\],:]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/;
    for (const token of text.matchAll(tokens)) {
      if (token[0].startsWith('"') || literal.test(token[0])) continue;
      start = token.index;
      break;
    }
    start ??= Math.max(0,text.search(/\S/));
  }
  const messages = [
    [/end of JSON/i,'JSON неожиданно закончился. Проверьте закрывающие скобки и кавычки.'],
    [/double-quoted property name|property name/i,'Имя поля должно быть в двойных кавычках. Проверьте лишнюю запятую.'],
    [/after property value|after array element/i,'Ожидается запятая или закрывающая скобка после значения.'],
    [/after property name/i,'После имени поля должно быть двоеточие.'],
    [/unterminated string/i,'Строка не закрыта двойной кавычкой.'],
    [/non-whitespace character after JSON/i,'После закрывающей скобки обнаружен лишний текст.'],
  ];
  return {...rangeInfo(text,start,Math.min(text.length,start+1)),message:messages.find(([pattern]) => pattern.test(message))?.[1] ??
    'Синтаксис JSON. '+message.replace(/\s+/g,' ').slice(0,160)};
}
export function inspectSource(text,id,{importing = false} = {}) {
  let value;
  if (text.length > 2000000) return {error:{...rangeInfo(text,0,1),message:'JSON превышает допустимый размер.'}};
  try { value = JSON.parse(text); }
  catch (error) { return {error:syntaxError(text,error)}; }
  try {
    if (importing && value && typeof value === 'object' && !Array.isArray(value)) {
      delete value.folderId;
      detachDiagram(value);
    }
    const diagram = validateDocument(value,id,importing);
    if (!importing && diagram.folderId !== value.folderId && value.folderId) throw new DiagramError('Дочерний лист размещается вместе с родительским.','folderId');
    return {diagram};
  } catch (error) {
    return {error:sourceDiagnostic(text,error.path,error.message)};
  }
}
export function sourceDiagnostic(text,path,message) {
  const {start,end} = fieldLocation(text,path ?? '');
  return {...rangeInfo(text,start,end),path,message};
}
export function describeDiagnostic({line,column,path,message}) {
  const field = path ? path.replace(/\.(\d+)(?=\.|$)/g,'[$1]') : '';
  return `Строка ${line}, столбец ${column}${field ? ' · '+field : ''}. ${message}`;
}
