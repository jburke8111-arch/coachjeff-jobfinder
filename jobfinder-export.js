// DOWNLOAD RESULTS — CSV / Excel (.xlsx). Spec: specs/001-export-results.md
//
// Exports every job in the CURRENT VIEW: the full ranked set from the last
// search (RF.allJobs) narrowed by any result-filter chips (RF.filtered), not
// just the first page of cards painted on screen.
//
// Read-only: reads RF + saved/applied state, writes nothing to localStorage,
// and touches no scoring. No third-party library — the .xlsx is a minimal
// SpreadsheetML package zipped in-browser with a store-only zip writer.

const EXPORT_COLS = [
  {h:'Rank',              w:6},
  {h:'Job title',         w:44},
  {h:'Company',           w:28},
  {h:'Location',          w:28},
  {h:'Sector',            w:16},
  {h:'Salary',            w:22},
  {h:'Posted',            w:12},
  {h:'Match %',           w:9},
  {h:'Experience',        w:26},
  {h:'Visa sponsorship',  w:24},
  {h:'Eligibility notes', w:40},
  {h:'Saved',             w:8},
  {h:'Applied',           w:9},
  {h:'Source',            w:14},
  {h:'Apply link',        w:60},
];
const EXPORT_LINK_COL = EXPORT_COLS.length - 1;

// Same experience read the card shows, as plain text.
function exportExperienceText(j){
  const title = j.title || '';
  const tier = experienceTier(j);
  if(tier) return `${tier.label} · ${tier.yrsText}`;
  if(isSeniorTitle(title)) return 'Experienced role';
  if(j.expFlag) return 'May require experience';
  const scanned = j.minYears !== undefined && j.minYears !== null;
  const unambiguous = INTERN_RX.test(title) || NEWGRAD_RX.test(title);
  const gated = Number(j.minYears || 0) >= (j.yearsPreferred ? 3 : 2);
  if(hasEntrySignal(title) && !gated && (scanned || unambiguous)) return 'Entry / grad';
  if(!scanned && !unambiguous && hasEntrySignal(title)) return 'Experience not verified';
  return '';
}

function exportPostedDate(p){
  if(!p) return '';
  const d = new Date(typeof p === 'number' && p < 1e12 ? p * 1000 : p);
  return isNaN(d) ? String(p) : d.toISOString().slice(0, 10);
}

function exportRows(){
  const all = (typeof RF !== 'undefined' && Array.isArray(RF.allJobs)) ? RF.allJobs : [];
  const view = RF.filtered(all);
  return view.map((j, i) => {
    const sp = sponsorshipLabel(j);
    const id = jobId(j);
    return [
      i + 1,
      j.title || '',
      j.company || '',
      j.location || '',
      j.sector || '',
      String(j.salary || '').trim(),
      exportPostedDate(j.posted),
      matchPercent(j.score),
      exportExperienceText(j),
      sp ? sp.text.replace(/^\S+\s+/, '') : '',   // drop the 🟢/🟡/🔴 emoji
      (typeof eligibilityItems === 'function' ? eligibilityItems(j) : []).map(b => b.text.replace(/^\S+\s+/, '')).join('; '),   // spec 004
      isJobSaved(id) ? 'Yes' : '',
      isJobApplied(id) ? 'Yes' : '',
      j.aggregatorName || j.source || '',
      j.url || '',
    ];
  });
}

function exportFileName(ext){
  const kw = String((typeof RF !== 'undefined' && RF.kw) || '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'search';
  const d = new Date();
  const ymd = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  return `coachjeff-jobs-${kw}-${ymd}.${ext}`;
}

function exportDownload(blob, name){
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// ---------- CSV ----------
function exportCsv(){
  const rows = exportRows();
  if(!rows.length) return;
  const cell = v => {
    let s = v == null ? '' : String(v);
    // Spreadsheet-formula injection guard (a title like "=HYPERLINK(...)").
    if(typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    s = s.replace(/"/g, '""');
    return /[",\r\n]/.test(s) ? `"${s}"` : s;
  };
  const csv = [EXPORT_COLS.map(c => c.h), ...rows].map(r => r.map(cell).join(',')).join('\r\n');
  // BOM so Excel reads UTF-8 (accents, "·", em dashes) correctly.
  exportDownload(new Blob(['﻿' + csv], {type:'text/csv;charset=utf-8'}), exportFileName('csv'));
}

// ---------- XLSX ----------
function xmlEsc(v){
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function colLetter(n){ let s = ''; n++; while(n){ const m = (n-1) % 26; s = String.fromCharCode(65+m) + s; n = Math.floor((n-1)/26); } return s; }

function buildSheetXml(rows){
  const links = [];
  const cell = (v, r, c, style) => {
    const ref = colLetter(c) + r;
    const s = style ? ` s="${style}"` : '';
    if(typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`;
    if(v === '' || v == null) return '';
    // Inline strings are always text — never evaluated as formulas.
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  };
  const out = [];
  out.push(`<row r="1">${EXPORT_COLS.map((c, i) => cell(c.h, 1, i, 1)).join('')}</row>`);
  rows.forEach((row, ri) => {
    const r = ri + 2;
    out.push(`<row r="${r}">${row.map((v, ci) => {
      if(ci === EXPORT_LINK_COL && /^https?:\/\//i.test(v)){
        links.push({ref: colLetter(ci) + r, url: v});
        return cell(v, r, ci, 2);
      }
      return cell(v, r, ci, 0);
    }).join('')}</row>`);
  });
  const lastRef = colLetter(EXPORT_COLS.length - 1) + (rows.length + 1);
  const sheet =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${EXPORT_COLS.map((c, i) => `<col min="${i+1}" max="${i+1}" width="${c.w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${out.join('')}</sheetData>` +
    `<autoFilter ref="A1:${lastRef}"/>` +
    (links.length ? `<hyperlinks>${links.map((l, i) => `<hyperlink ref="${l.ref}" r:id="rId${i+1}"/>`).join('')}</hyperlinks>` : '') +
    `</worksheet>`;
  const rels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    links.map((l, i) => `<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEsc(l.url)}" TargetMode="External"/>`).join('') +
    `</Relationships>`;
  return {sheet, rels, lastRef};
}

function exportXlsx(){
  const rows = exportRows();
  if(!rows.length) return;
  const {sheet, rels, lastRef} = buildSheetXml(rows);
  const files = {
    '[Content_Types].xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      `</Types>`,
    '_rels/.rels':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
    'xl/workbook.xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets><sheet name="Jobs" sheetId="1" r:id="rId1"/></sheets>` +
      `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Jobs!$A$1:$${lastRef.replace(/(\d+)$/, '$$$1')}</definedName></definedNames>` +
      `</workbook>`,
    'xl/_rels/workbook.xml.rels':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`,
    'xl/styles.xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font>` +
      `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
      `<font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts>` +
      `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FF1F3A5F"/><bgColor indexed="64"/></patternFill></fill></fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
      `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
      `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`,
    'xl/worksheets/sheet1.xml': sheet,
    'xl/worksheets/_rels/sheet1.xml.rels': rels,
  };
  exportDownload(
    new Blob([zipStore(files)], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),
    exportFileName('xlsx'));
}

// ---------- minimal store-only (uncompressed) zip writer ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for(let n = 0; n < 256; n++){ let c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes){
  let c = 0xFFFFFFFF;
  for(let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function zipStore(files){
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for(const name of Object.keys(files)){
    const nameB = enc.encode(name);
    const data = enc.encode(files[name]);
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, nameB.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), nameB, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, nameB.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), nameB);
    offset += 30 + nameB.length + data.length;
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  const count = Object.keys(files).length;
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, count, true); end.setUint16(10, count, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)]);
}

// ---------- UI wiring ----------
// Show the Download control whenever the current view has jobs. Called after
// each results render and each filter-chip repaint.
function updateExportBar(){
  const bar = document.getElementById('dlResults');
  if(!bar) return;
  // Mid-search, RF.allJobs still holds the PREVIOUS result set — hide until
  // the new render lands rather than offering stale data.
  const busy = document.getElementById('results')?.getAttribute('aria-busy') === 'true';
  const all = (typeof RF !== 'undefined' && Array.isArray(RF.allJobs)) ? RF.allJobs : [];
  const n = (!busy && all.length) ? RF.filtered(all).length : 0;
  bar.hidden = n === 0;
  const lbl = document.getElementById('dlResultsLbl');
  if(lbl) lbl.textContent = `Download ${n} job${n===1?'':'s'}:`;
}

(function initExport(){
  const csvBtn = document.getElementById('dlCsv');
  const xlsxBtn = document.getElementById('dlXlsx');
  if(csvBtn) csvBtn.addEventListener('click', exportCsv);
  if(xlsxBtn) xlsxBtn.addEventListener('click', exportXlsx);
  // Results and the filter bar both repaint #results; watch it rather than
  // threading a call through every render path.
  const results = document.getElementById('results');
  // subtree:true catches filter-chip repaints of #rf-cards; coalesced to one
  // update per frame so progressive preview paints stay cheap.
  let queued = false;
  const schedule = () => { if(queued) return; queued = true; requestAnimationFrame(() => { queued = false; updateExportBar(); }); };
  if(results){
    new MutationObserver(schedule).observe(results, {childList:true, subtree:true, attributes:true, attributeFilter:['aria-busy']});
  }
  updateExportBar();
})();
