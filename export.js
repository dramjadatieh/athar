// تصدير الرواية للنشر: EPUB وWord (DOCX) للكتب الإلكترونية (أمازون Kindle وغيره)، وصفحة طباعة بتنحفظ PDF للورقي.
// No libraries: EPUB and DOCX are ZIP files, written here (stored, not compressed: every reader accepts that).
// A book: { title, author, year, chapters: [{ title, body }] }. The body is the chapter's plain text.

const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر',
  'الحادي عشر', 'الثاني عشر', 'الثالث عشر', 'الرابع عشر', 'الخامس عشر', 'السادس عشر', 'السابع عشر', 'الثامن عشر', 'التاسع عشر', 'العشرون'];
const arNum = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
export const chapterLabel = i => 'الفصل ' + (ORD[i] || arNum(i + 1));

// Characters XML refuses (control characters a paste can bring in) go; the rest is escaped.
const clean = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');
const x = s => clean(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

// A line of only * or - or ⁂ marks a scene break. Empty lines just separate paragraphs.
const isBreak = l => /^[\s*\-–—⁂•·]+$/.test(l) && /[*⁂•·\-–—]/.test(l);
export function paragraphs(body) {
  const out = [];
  for (const raw of clean(body).replace(/\r\n?/g, '\n').split('\n')) {
    const l = raw.trim();
    if (!l) continue;
    out.push(isBreak(l) ? { brk: true } : { text: l });
  }
  while (out.length && out[out.length - 1].brk) out.pop();
  return out;
}

// Every chapter gets a heading: its own title, or "الفصل الأول" when it has none.
export function prepare(book) {
  const chapters = book.chapters.map((c, i) => ({ label: chapterLabel(i), title: (c.title || '').trim() || chapterLabel(i), paras: paragraphs(c.body) }));
  return { title: (book.title || '').trim() || 'بدون عنوان', author: (book.author || '').trim(), year: book.year || new Date().getFullYear(), chapters };
}
const copyright = b => `© ${arNum(b.year)}${b.author ? ' ' + b.author : ''}. جميع الحقوق محفوظة.`;
export const fileName = (title, ext) => (clean(title).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'رواية') + '.' + ext;

/* ---------- ZIP (store only) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export function zip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1),
    date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const [name, content] of files) {
    const nm = enc.encode(name), data = typeof content === 'string' ? enc.encode(content) : content, crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x0800, true); head.setUint16(8, 0, true);
    head.setUint16(10, time, true); head.setUint16(12, date, true); head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true); head.setUint32(22, data.length, true); head.setUint16(26, nm.length, true); head.setUint16(28, 0, true);
    parts.push(new Uint8Array(head.buffer), nm, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true); cd.setUint16(14, date, true); cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, nm.length, true); cd.setUint32(42, off, true);
    central.push(new Uint8Array(cd.buffer), nm);
    off += 30 + nm.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'a' + Date.now().toString(16) + Math.random().toString(16).slice(2));

/* ---------- EPUB 3 (with an EPUB 2 table of contents too, for older readers) ---------- */
const EPUB_CSS = `body{text-align:justify;font-family:"Amiri","Noto Naskh Arabic","Traditional Arabic",serif;line-height:1.9;margin:0 4%}
p{margin:0;text-indent:1.5em}
h1.t+p,p.first,hr.brk+p{text-indent:0}
.lbl{text-align:center;font-size:.85em;color:#777;margin:3em 0 .3em}
h1{text-align:center;font-size:1.5em;margin:0 0 1.6em;font-weight:bold;page-break-after:avoid}
hr.brk{border:0;text-align:center;margin:1em 0}
hr.brk:after{content:"⁂"}
.cover{text-align:center;padding-top:30%}
.cover h1{font-size:2em;margin-bottom:.6em}
.cover .by{font-size:1.2em}
.copy{text-align:center;padding-top:60%;font-size:.85em;color:#555}
nav ol{list-style:none;padding:0}
nav li{margin:.5em 0}`;
const xhtml = (title, body, extra = '') => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ar" lang="ar" dir="rtl">
<head><meta charset="UTF-8"/><title>${x(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body dir="rtl"${extra}>
${body}
</body>
</html>`;
const parasXhtml = ps => ps.map((p, i) => p.brk ? '<hr class="brk"/>' : `<p${i === 0 ? ' class="first"' : ''}>${x(p.text)}</p>`).join('\n');

export function buildEpub(input) {
  const b = prepare(input), id = 'urn:uuid:' + uuid(), mod = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const ch = b.chapters.map((c, i) => ({ ...c, file: `ch${String(i + 1).padStart(3, '0')}.xhtml`, id: `ch${i + 1}` }));
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`],
    ['OEBPS/style.css', EPUB_CSS],
    ['OEBPS/title.xhtml', xhtml(b.title, `<section class="cover" epub:type="titlepage"><h1>${x(b.title)}</h1>${b.author ? `<p class="by">${x(b.author)}</p>` : ''}</section>`)],
    ['OEBPS/copyright.xhtml', xhtml(b.title, `<section class="copy" epub:type="copyright-page"><p>${x(copyright(b))}</p></section>`)],
    ['OEBPS/nav.xhtml', xhtml('المحتويات', `<nav epub:type="toc" id="toc"><h1>المحتويات</h1><ol>
${ch.map(c => `<li><a href="${c.file}">${x(c.title)}</a></li>`).join('\n')}
</ol></nav>`)],
    ['OEBPS/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="ar">
<head><meta name="dtb:uid" content="${id}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${x(b.title)}</text></docTitle>
<navMap>
${ch.map((c, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${x(c.title)}</text></navLabel><content src="${c.file}"/></navPoint>`).join('\n')}
</navMap>
</ncx>`],
    ...ch.map(c => [`OEBPS/${c.file}`, xhtml(c.title, `<section epub:type="chapter">
${c.title !== c.label ? `<p class="lbl">${x(c.label)}</p>` : '<p class="lbl">&#160;</p>'}
<h1 class="t">${x(c.title)}</h1>
${parasXhtml(c.paras)}
</section>`)]),
    ['OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="ar" dir="rtl">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${id}</dc:identifier>
<dc:title>${x(b.title)}</dc:title>
${b.author ? `<dc:creator>${x(b.author)}</dc:creator>` : ''}
<dc:language>ar</dc:language>
<dc:rights>${x(copyright(b))}</dc:rights>
<meta property="dcterms:modified">${mod}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>
<item id="copy" href="copyright.xhtml" media-type="application/xhtml+xml"/>
${ch.map(c => `<item id="${c.id}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest>
<spine toc="ncx" page-progression-direction="rtl">
<itemref idref="title"/>
<itemref idref="copy"/>
<itemref idref="nav"/>
${ch.map(c => `<itemref idref="${c.id}"/>`).join('\n')}
</spine>
</package>`],
  ];
  return zip(files);
}

/* ---------- Word (DOCX), right-to-left, page 6×9 inch; each chapter a "Heading 1" so Kindle builds its contents ---------- */
const run = (t, extra = '') => `<w:r><w:rPr><w:rtl/>${extra}</w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
const para = (t, style, opts = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}<w:bidi/>${opts}</w:pPr>${t ? run(t) : ''}</w:p>`;
const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

export function buildDocx(input) {
  const b = prepare(input), body = [];
  body.push(para('', '', '<w:spacing w:before="3600"/>'));
  body.push(para(b.title, 'Title'));
  if (b.author) body.push(para(b.author, 'Author'));
  body.push(pageBreak);
  body.push(para(copyright(b), 'Copy', '<w:spacing w:before="6000"/>'));
  b.chapters.forEach(c => {
    body.push(para(c.title, 'Heading1'));
    c.paras.forEach((p, i) => body.push(p.brk ? para('⁂', 'Break') : para(p.text, i === 0 || (c.paras[i - 1] || {}).brk ? 'FirstPara' : '')));
  });
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>
${body.join('\n')}
<w:sectPr><w:pgSz w:w="8640" w:h="12960"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="900" w:header="540" w:footer="540" w:gutter="0"/><w:bidi/></w:sectPr>
</w:body>
</w:document>`;
  const font = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>';
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults>
<w:rPrDefault><w:rPr>${font}<w:sz w:val="26"/><w:szCs w:val="28"/><w:lang w:val="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:bidi/><w:spacing w:after="0" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:bidi/><w:ind w:firstLine="425"/><w:jc w:val="both"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="FirstPara"><w:name w:val="First Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:firstLine="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="FirstPara"/><w:qFormat/>
<w:pPr><w:keepNext/><w:pageBreakBefore/><w:spacing w:before="1800" w:after="600"/><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr>
<w:rPr><w:b/><w:bCs/><w:sz w:val="36"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:spacing w:after="400"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="52"/><w:szCs w:val="56"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Author"><w:name w:val="Author"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="30"/><w:szCs w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Copy"><w:name w:val="Copyright"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Break"><w:name w:val="Scene Break"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/></w:pPr></w:style>
</w:styles>`;
  return zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`],
    ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${x(b.title)}</dc:title>${b.author ? `<dc:creator>${x(b.author)}</dc:creator>` : ''}<dc:language>ar</dc:language>
</cp:coreProperties>`],
    ['word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`],
    ['word/document.xml', doc],
    ['word/styles.xml', styles],
  ]);
}

/* ---------- Print page: the browser lays out the Arabic, and "Save as PDF" makes the print file ---------- */
export const TRIMS = { '6x9': ['6in', '9in', '٦×٩ إنش'], a5: ['148mm', '210mm', 'A5'], '5.5x8.5': ['5.5in', '8.5in', '٥٫٥×٨٫٥ إنش'] };
const h = s => clean(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function printHTML(input, trim = '6x9') {
  const b = prepare(input), [w, ht] = TRIMS[trim] || TRIMS['6x9'];
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${h(b.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&display=swap" rel="stylesheet">
<style>
@page{size:${w} ${ht};margin:18mm 16mm 20mm 16mm;@bottom-center{content:counter(page, arabic-indic);font-family:Amiri,serif;font-size:10pt}}
@page front{@bottom-center{content:none}}
html,body{margin:0}
body{font-family:Amiri,"Noto Naskh Arabic","Traditional Arabic",serif;font-size:12.5pt;line-height:1.85;color:#111;text-align:justify}
.front{page:front;break-after:page;text-align:center}
.cover{padding-top:32%}
.cover h1{font-size:28pt;margin:0 0 10pt}
.cover .by{font-size:15pt}
.copy{padding-top:120%;font-size:9.5pt;color:#444}
.toc h2{text-align:center;font-size:17pt;margin:20% 0 18pt}
.toc ol{list-style:none;padding:0;margin:0;text-align:start}
.toc li{margin:5pt 0;font-size:12pt}
.ch{break-before:page}
.lbl{text-align:center;font-size:10.5pt;color:#666;margin:22% 0 4pt}
.ch h2{text-align:center;font-size:19pt;margin:0 0 26pt;break-after:avoid}
p{margin:0;text-indent:1.4em;orphans:2;widows:2}
p.first,.brk+p{text-indent:0}
.brk{text-align:center;margin:10pt 0}
.bar{position:sticky;top:0;background:#F6F0E4;border-bottom:1px solid #E2D6BF;padding:10px 14px;font-family:system-ui,sans-serif;font-size:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.bar button{font:inherit;background:#8A5A2B;color:#fff;border:0;border-radius:10px;padding:9px 16px;cursor:pointer}
.sheet{max-width:${w};margin:0 auto;padding:16mm 14mm}
@media screen{body{background:#ddd}.sheet{background:#fff;margin:14px auto;box-shadow:0 2px 10px #0002}.front,.ch{border-bottom:1px dashed #ccc;padding-bottom:20px;margin-bottom:20px}}
@media print{.bar{display:none}.sheet{padding:0;max-width:none}}
</style></head><body>
<div class="bar"><button onclick="print()">🖨️ اطبع أو احفظ PDF</button><span>اختار «حفظ كـ PDF» وخلّي الهوامش «افتراضي». حجم الصفحة: ${TRIMS[trim] ? TRIMS[trim][2] : '٦×٩ إنش'}.</span></div>
<div class="sheet">
<section class="front cover"><h1>${h(b.title)}</h1>${b.author ? `<div class="by">${h(b.author)}</div>` : ''}</section>
<section class="front copy">${h(copyright(b))}</section>
<section class="front toc"><h2>المحتويات</h2><ol>${b.chapters.map(c => `<li>${h(c.title)}</li>`).join('')}</ol></section>
${b.chapters.map(c => `<section class="ch">${c.title !== c.label ? `<div class="lbl">${h(c.label)}</div>` : '<div class="lbl">&nbsp;</div>'}<h2>${h(c.title)}</h2>
${c.paras.map((p, i) => p.brk ? '<div class="brk">⁂</div>' : `<p${i === 0 ? ' class="first"' : ''}>${h(p.text)}</p>`).join('\n')}</section>`).join('\n')}
</div>
<script>document.fonts && document.fonts.ready.then(() => setTimeout(() => print(), 400));<\/script>
</body></html>`;
}
