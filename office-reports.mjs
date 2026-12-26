import { toSVG, exportBounds } from './graphics.mjs';

const encode = new TextEncoder();
const xml = value => String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'')
  .replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const packageNS = 'http://schemas.openxmlformats.org/package/2006';
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const wordNS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const drawingNS = 'http://schemas.openxmlformats.org/drawingml/2006';
const relations = entries => `<Relationships xmlns="${packageNS}/relationships">${entries.map(([id,type,target]) =>
  `<Relationship Id="${id}" Type="${officeRel}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const content = (parts,media = {}) => `<Types xmlns="${packageNS}/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${Object.entries(media).map(([ext,mime]) => `<Default Extension="${ext}" ContentType="${mime}"/>`).join('')}
  ${Object.entries(parts).map(([part,mime]) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${mime}+xml"/>`).join('')}
</Types>`;

const crcTable = Uint32Array.from({length:256},(_,i) => {
  for (let b=0;b<8;b++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
  return i;
});
function zip(files) {
  const local = [], central = [];
  let offset = 0, centralSize = 0;
  for (const [path,body] of Object.entries(files)) {
    const name = encode.encode(path);
    const data = typeof body === 'string' ? encode.encode(declaration+body) : body;
    let crc = 0xffffffff;
    for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    crc ^= 0xffffffff;
    const header = new Uint8Array(30), directory = new Uint8Array(46);
    const l = new DataView(header.buffer), c = new DataView(directory.buffer);
    l.setUint32(0,0x04034b50,true);
    c.setUint32(0,0x02014b50,true);
    c.setUint16(4,20,true);
    l.setUint16(4,20,true);
    l.setUint16(6,0x800,true);
    l.setUint16(12,33,true);
    l.setUint32(14,crc,true);
    l.setUint32(18,data.length,true);
    l.setUint32(22,data.length,true);
    l.setUint16(26,name.length,true);
    directory.set(header.subarray(4,30),6);
    c.setUint32(42,offset,true);
    local.push(header,name,data);
    central.push(directory,name);
    offset += header.length+name.length+data.length;
    centralSize += directory.length+name.length;
  }
  const end = new Uint8Array(22), data = new DataView(end.buffer), count = central.length/2;
  data.setUint32(0,0x06054b50,true);
  data.setUint16(8,count,true);
  data.setUint16(10,count,true);
  data.setUint32(12,centralSize,true);
  data.setUint32(16,offset,true);
  const bytes = new Uint8Array(offset+centralSize+end.length);
  let position = 0;
  for (const part of [...local,...central,end]) { bytes.set(part,position); position += part.length; }
  return bytes;
}

const p = (value, {size,bold = false,align,before,after,keep = false,color} = {}) => {
  const properties = [
    keep ? '<w:keepNext/>' : '',
    before !== undefined || after !== undefined ? `<w:spacing w:before="${before ?? 0}" w:after="${after ?? 0}"/>` : '',
    align ? `<w:jc w:val="${align}"/>` : '',
  ].join('');
  return `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ''}<w:r>
    ${size || bold || color ? `<w:rPr>${bold ? '<w:b/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}${size ? `<w:sz w:val="${size*2}"/>` : ''}</w:rPr>` : ''}
    ${String(value ?? '').split(/\r?\n/).map(s => `<w:t xml:space="preserve">${xml(s)}</w:t>`).join('<w:br/>')}
  </w:r></w:p>`;
};
const title = name => p(name,{size:14,bold:true,align:'center',after:240,keep:true});
const heading = name => p(name,{size:12,bold:true,before:160,after:80,keep:true});
const borders = ['top','left','bottom','right','insideH','insideV'].map(edge =>
  `<w:${edge} w:val="single" w:sz="4" w:color="000000"/>`).join('');
const docTable = (table,width) => {
  const widths = table.widths.map(v => Math.round(width*v/100));
  const mergeColumns = table.mergeRoute ? [0,1,2,3,4] : table.mergeColumns ?? [];
  const mergeKey = table.mergeGroup ?? ((cells,i) => i <= 1 ? cells[i] : JSON.stringify(cells.slice(1,3)));
  const cell = (value,width,{header = false,span = 1,merge = '',continued = false,label = false,bar = 0,keep = false} = {}) => `<w:tc><w:tcPr>
    <w:tcW w:w="${width}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}
    ${merge === 'start' ? '<w:vMerge w:val="restart"/>' : merge === 'continue' ? '<w:vMerge/>' : ''}
    ${header || label ? '<w:shd w:val="clear" w:fill="C9C9C9"/><w:vAlign w:val="center"/>' : ''}
    </w:tcPr>${bar>0 && !continued ? '<w:p><w:r><w:rPr><w:color w:val="F49A32"/><w:sz w:val="18"/></w:rPr><w:t>'+ '▰'.repeat(Math.max(1,Math.round(bar*7)))+'</w:t></w:r><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve"> '+xml(value)+'</w:t></w:r></w:p>' : p(continued ? '' : value,{size:table.compact && header ? 8 : 9,bold:header||label,align:header ? 'center' : undefined,after:0,keep:table.compact&&(header||keep)})}</w:tc>`;
  const headerRow = cells => `<w:tr><w:trPr><w:tblHeader/></w:trPr>${cells.join('')}</w:tr>`;
  let header;
  if (table.headerGroups) {
    const upper = [], lower = [];
    let i = 0;
    for (const [label,span] of table.headerGroups) {
      const widthsInGroup = widths.slice(i,i+span);
      upper.push(cell(label,widthsInGroup.reduce((a,b) => a+b,0),{header:true,span,merge:span === 1 ? 'start' : ''}));
      for (let j=i;j<i+span;j++) lower.push(cell(span === 1 ? '' : table.headers[j],widths[j],{
        header:true,merge:span === 1 ? 'continue' : '',
      }));
      i += span;
    }
    header = headerRow(upper)+headerRow(lower);
  } else {
    header = headerRow(table.headers.map((value,i) => cell(value,widths[i],{header:true})));
  }
  const row = (cells,index) => `<w:tr>${cells.map((value,i) => {
    const merge = mergeColumns.includes(i) && value !== '' && (!table.mergeRoute || i <= 2 || cells[2]);
    const same = other => other && other[i] === value && mergeKey(other,i) === mergeKey(cells,i);
    const continued = merge && same(table.rows[index-1]);
    const start = merge && !continued && same(table.rows[index+1]);
    const values=table.bars?.[i],bar=values&&values[index]>0?values[index]/Math.max(...values):0;
    return cell(value,widths[i],{merge:continued ? 'continue' : start ? 'start' : '',continued,label:table.labelColumn&&i===0,bar,keep:table.noHeader&&index<table.rows.length-1});
  }).join('')}</w:tr>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders>
    <w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="${table.compact?25:60}" w:type="dxa"/><w:left w:w="95" w:type="dxa"/><w:bottom w:w="${table.compact?25:60}" w:type="dxa"/><w:right w:w="95" w:type="dxa"/></w:tblCellMar></w:tblPr>
    <w:tblGrid>${widths.map(v => `<w:gridCol w:w="${v}"/>`).join('')}</w:tblGrid>
    ${table.noHeader?'':header}${table.rows.map(row).join('')}</w:tbl>`;
};
const portrait = [11906,16838,1418,851,851,851,709];
const epcPortrait = [11906,16838,1418,851,851,851,567];
const landscape = [16838,11906,851,851,1418,851,567];
const processTable = [16838,11906,1134,1134,1418,851,709];
const sectionProperties = ([w,h,left,right,top,bottom,footer], transition = false, pageNumber = true,footerId = 'footer') => `<w:sectPr>
  ${pageNumber ? `<w:footerReference w:type="default" r:id="${footerId}"/>` : ''}
  ${transition ? '<w:type w:val="nextPage"/>' : ''}
  <w:pgSz w:w="${w}" w:h="${h}"${w>h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${top}" w:right="${right}" w:bottom="${bottom}" w:left="${left}" w:header="${footer}" w:footer="${footer}" w:gutter="0"/></w:sectPr>`;
const endSection = (layout,numbered,footerId) => `<w:p><w:pPr>${sectionProperties(layout,true,numbered,footerId)}</w:pPr></w:p>`;
const usableWidth = ([w,,l,r]) => w-l-r;
function cover(report) {
  return p(report.company,{align:'center',size:12,after:3650})+
    p(report.name,{size:18,bold:true,align:'center',after:150,keep:true})+
    (report.subtitle ? p(report.subtitle,{size:14,bold:true,align:'center',after:110,keep:true}) : '')+
    p(report.title,{size:12,align:'center',after:2970})+
    p('УТВЕРЖДАЮ\n\n__________________________________\n(Должность)\n\n______________   ___________________\n(Подпись)                 (Ф.И.О.)\n«____» ____________ 20___ г.',{size:10,align:'right'});
}
const imageDrawing = (id,name,w,h) => `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing>
  <wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${id}" name="${xml(name)}"/>
  <a:graphic><a:graphicData uri="${drawingNS}/picture"><pic:pic>
  <pic:nvPicPr><pic:cNvPr id="${id}" name="${xml(name)}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr></pic:nvPicPr>
  <pic:blipFill><a:blip r:embed="image${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
  <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
  </pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
async function docx(report,renderPNG) {
  const files = {};
  const rels = [['styles','styles','styles.xml'],['footer','footer','footer1.xml']];
  let layout = portrait, output = '', picture = 0;
  const hasCover = ['documents','department','position','regulation'].includes(report.type);
  if (hasCover) {
    output += cover(report);
    if (report.sections.length) {
      output += endSection(portrait,false);
      layout = report.type === 'documents' ? landscape : portrait;
    }
  } else if (report.type.startsWith('simulation-')) {
    layout=landscape;
    output+=p(report.name,{size:14,bold:true,align:'center',after:150,keep:true})+p('Отчет',{size:12,align:'center',after:270,keep:true});
  } else if (['children','sadt','check'].includes(report.type)) {
    layout = report.type === 'sadt' ? epcPortrait : report.type === 'check' ? [11906,16838,1418,851,1134,1134,709] : landscape;
    output += p(report.title,{size:18,bold:true,align:'center',after:150,keep:true})+
      p('Отчет',{size:12,align:'center',after:270,keep:true});
    if (report.type === 'check') output += title(report.name);
  } else {
    layout = report.type === 'descendants' ? processTable : report.notation === 'epc' ? epcPortrait : landscape;
    output += title(report.name);
  }
  let tableSection = false, firstLayout;
  for (const section of report.sections) {
    if (!tableSection && section.headers && report.type === 'description' &&
        ['bpmn','epc'].includes(report.notation) && section.heading === 'Описание подпроцессов') {
      firstLayout = layout;
      output += endSection(layout,true,'footerFirst');
      layout = processTable;
      tableSection = true;
    }
    if (section.newPage) output += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    if (section.heading) output += heading(section.heading);
    if (section.route) output += p(section.route,{size:10,keep:true,after:55});
    if (section.diagram) {
      if (!renderPNG) throw new Error('Для Word требуется рендерер диаграммы PNG.');
      const d = section.diagram, b = exportBounds(d);
      const scale = Math.min(3,3600/Math.max(b.w,b.h));
      const width = Math.max(1,Math.round(b.w*scale)), height = Math.max(1,Math.round(b.h*scale));
      const image = await renderPNG(toSVG(d,{width,height,fitLabels:true}),width,height);
      const id = ++picture, filename = `diagram-${id}.png`;
      files[`word/media/${filename}`] = image;
      rels.push([`image${id}`,'image',`media/${filename}`]);
      const [,pageHeight,,,top,bottom] = layout;
      const fit = Math.min(usableWidth(layout)*.95/b.w,(pageHeight-top-bottom-950)/b.h,
        report.type === 'department' ? 18 : Infinity);
      output += imageDrawing(id,d.title,Math.round(b.w*fit*635),Math.round(b.h*fit*635));
    } else if (section.headers) {
      output += docTable(section,usableWidth(layout));
    } else if (section.text) {
      output += p(section.text,{after:100,keep:Boolean(section.result)});
      if (section.result) output += p(section.result,{color:section.issue ? 'C00000' : undefined,after:180});
    }
  }
  if (firstLayout) rels.push(['footerFirst','footer','footer2.xml']);
  files['[Content_Types].xml'] = content({
    'word/document.xml':'wordprocessingml.document.main',
    'word/styles.xml':'wordprocessingml.styles','word/footer1.xml':'wordprocessingml.footer',
    ...(firstLayout ? {'word/footer2.xml':'wordprocessingml.footer'} : {}),
  },{png:'image/png'});
  files['_rels/.rels'] = relations([['office','officeDocument','word/document.xml']]);
  files['word/_rels/document.xml.rels'] = relations(rels);
  files['word/styles.xml'] = `<w:styles xmlns:w="${wordNS}"><w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="20"/><w:lang w:val="ru-RU"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
  const footerName = report.name+(report.type === 'description' ? '' : '. '+report.title);
  const footer = (partLayout,footerLabel) => `<w:ftr xmlns:w="${wordNS}"><w:p><w:pPr>
    <w:pBdr><w:top w:val="single" w:sz="4" w:space="1"/></w:pBdr>
    <w:tabs><w:tab w:val="right" w:pos="${usableWidth(partLayout)}"/></w:tabs>
    <w:spacing w:after="0"/><w:rPr><w:sz w:val="18"/></w:rPr></w:pPr>
    <w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>${xml(footerLabel)}</w:t><w:tab/><w:t xml:space="preserve">Страница </w:t></w:r>
    <w:fldSimple w:instr=" PAGE "><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>
    <w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve"> из </w:t></w:r>
    <w:fldSimple w:instr=" NUMPAGES "><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>
  </w:p></w:ftr>`;
  files['word/footer1.xml'] = footer(layout,footerName);
  if (firstLayout) files['word/footer2.xml'] = footer(firstLayout,footerName);
  files['word/document.xml'] = `<w:document xmlns:w="${wordNS}" xmlns:r="${officeRel}" xmlns:a="${drawingNS}/main"
    xmlns:wp="${drawingNS}/wordprocessingDrawing" xmlns:pic="${drawingNS}/picture"><w:body>${output}${sectionProperties(layout,false,!hasCover || report.sections.length)}</w:body></w:document>`;
  return zip(files);
}

function column(index) {
  let name = '';
  for (let n=index+1;n;n=Math.floor((n-1)/26)) name = String.fromCharCode(65+(n-1)%26)+name;
  return name;
}
function xlsx(report) {
  const row = (values,n,style,height) => `<row r="${n}" ht="${height}" customHeight="1">${values.map((v,i) =>
    `<c r="${column(i)}${n}" s="${typeof style === 'number' ? style : style[i] ?? 2}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`).join('')}</row>`;
  const width = report.headers.length, last = column(width-1);
  if (width > 16384) throw new Error('В таблице превышен предел Excel в 16 384 столбца. Уменьшите глубину отчёта.');
  const subjectWidth = width < 6 ? 14 : 9;
  const height = (values,widths) => Math.min(409,Math.max(20,...values.map((v,i) =>
    String(v).split('\n').reduce((n,s) => n+Math.max(1,Math.ceil(s.length/(widths[i] ?? 23))),0)*13+6)));
  const main = [
    row([report.title+' «'+report.name+'»'],1,4,height([report.title+' «'+report.name+'»'],[width === 1 ? 36 : 52+subjectWidth*(width-1)])+16),
    row(['Отчет'],2,5,16),
    row(report.headers,3,[1,...report.headers.slice(1).map(() => 6)],
      Math.max(50,Math.min(190,Math.max(...report.headers.slice(1).map(v => String(v).length))*4.5))),
    ...report.rows.map((r,i) => row(r,i+4,[7],height(r,[49,...r.slice(1).map(() => subjectWidth-1)]))),
  ];
  const legend = [['Сокращенное название','Название связи'],...report.legend];
  const views = `<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane xSplit="1" ySplit="3" topLeftCell="B4" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>`;
  const paper = report.type === 'roleMatrix' ? 'paperSize="9" orientation="portrait"' : 'paperSize="8" orientation="landscape"';
  const print = `<printOptions horizontalCentered="1"/><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.5" header="0.25" footer="0.25"/><pageSetup ${paper} fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;R&amp;P</oddFooter></headerFooter>`;
  const sheet = (cols,rows,extra = '',view = '') => `<worksheet xmlns="${sheetNS}">
    <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${view}<sheetFormatPr defaultRowHeight="16"/>
    <cols>${cols}</cols><sheetData>${rows.join('')}</sheetData>${extra}${print}</worksheet>`;
  const col = (min,max,w) => `<col min="${min}" max="${max}" width="${w}" customWidth="1"/>`;
  const font = (size,bold) => `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><name val="Arial"/></font>`;
  const border = side => `<${side} style="thin"><color rgb="FF000000"/></${side}>`;
  const xf = (fontId,borderId,align,fillId = 0,rotation = 0) => `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyAlignment="1" applyFill="1"><alignment horizontal="${align}" vertical="${rotation ? 'bottom' : 'center'}" wrapText="1" textRotation="${rotation}"/></xf>`;
  return zip({
    '[Content_Types].xml':content({'xl/workbook.xml':'spreadsheetml.sheet.main','xl/styles.xml':'spreadsheetml.styles',
      'xl/worksheets/sheet1.xml':'spreadsheetml.worksheet','xl/worksheets/sheet2.xml':'spreadsheetml.worksheet'}),
    '_rels/.rels':relations([['office','officeDocument','xl/workbook.xml']]),
    'xl/_rels/workbook.xml.rels':relations([['matrix','worksheet','worksheets/sheet1.xml'],['legend','worksheet','worksheets/sheet2.xml'],['styles','styles','styles.xml']]),
    'xl/workbook.xml':`<workbook xmlns="${sheetNS}" xmlns:r="${officeRel}"><bookViews><workbookView/></bookViews>
      <sheets><sheet name="Матрица" sheetId="1" r:id="matrix"/><sheet name="Легенда" sheetId="2" r:id="legend"/></sheets>
      <definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'Матрица'!$3:$3</definedName>
      <definedName name="_xlnm.Print_Area" localSheetId="0">'Матрица'!$A$1:$${last}$${report.rows.length+3}</definedName></definedNames></workbook>`,
    'xl/styles.xml':`<styleSheet xmlns="${sheetNS}"><fonts count="3">${font(9,false)}${font(9,true)}${font(14,true)}</fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC0C0C0"/><bgColor indexed="64"/></patternFill></fill></fills>
      <borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
      <border>${['left','right','top','bottom'].map(border).join('')}<diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="8">${xf(0,0,'left')}${xf(1,1,'center',2)}${xf(0,1,'center')}${xf(0,1,'left')}${xf(2,0,'center')}${xf(0,0,'center')}${xf(1,1,'left',2,90)}${xf(1,1,'left',2)}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml':sheet(col(1,1,55)+(width>1 ? col(2,width,subjectWidth) : ''),main,
      width>1 ? `<mergeCells count="2"><mergeCell ref="A1:${last}1"/><mergeCell ref="A2:${last}2"/></mergeCells>` : '',width>1 ? views : ''),
    'xl/worksheets/sheet2.xml':sheet(col(1,1,27)+col(2,2,48),legend.map((r,i) => row(r,i+1,i ? [2,3] : 1,height(r,[24,43])))),
  });
}

// Business Studio 6 default export basenames. Individual templates may have
// their own naming rule; do not alter the actual OOXML extension or embed macros.
export function officeReportFilename(report) {
  const clean = value => String(value ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/\s+/g,' ').trim().replace(/[. ]+$/,'');
  const label=clean(report.name), title=clean(report.title), code=clean(report.code);
  let prefix, target, quoted=true;
  if (report.type.startsWith('simulation-')) {
    prefix=clean(report.filenameTitle || report.name);
    target=clean(report.filenameSubject || report.title);
  } else if (report.type==='roleMatrix' || report.type==='matrix') {
    prefix=report.type==='roleMatrix'?'Матрица с ролями':'Матрица';
    target=code || label;quoted=false;
  } else {
    prefix=title;target=label;quoted=report.type!=='check';
  }
  if (!prefix) prefix='Отчет';
  const limit=220;
  const suffix=target ? (quoted?" '":" ") : '';
  const tail=target && quoted?"'":'';
  prefix=prefix.slice(0,limit-suffix.length-tail.length).trimEnd();
  target=target.slice(0,Math.max(0,limit-prefix.length-suffix.length-tail.length)).trimEnd();
  return prefix+(target?suffix+target+tail:'')+'.'+report.format;
}

export async function makeOfficeReport(report,{renderPNG} = {}) {
  const extension = report.format;
  const name = officeReportFilename(report);
  const mime = extension === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' :
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  return {bytes:extension === 'xlsx' ? xlsx(report) : await docx(report,renderPNG),name,mime};
}
