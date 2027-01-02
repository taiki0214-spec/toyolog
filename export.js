// CSV / Excel(xlsx) の書き出し。外部ライブラリなしで動く。
(function () {
  const guard = v => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v ?? "");
  function save(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function csv(cols, rows, name) {
    const q = v => `"${String(guard(v)).replace(/"/g, '""')}"`;
    const t = [cols.map(c => q(c.h)).join(",")].concat(rows.map(r => cols.map(c => q(c.v(r))).join(","))).join("\r\n");
    save(new Blob(["\ufeff" + t], { type: "text/csv;charset=utf-8" }), name + ".csv");
  }
  const TBL = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = TBL[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], dir = [];
    let off = 0;
    for (const [n, s] of files) {
      const name = enc.encode(n), d = enc.encode(s), h = new DataView(new ArrayBuffer(30)), c = crc(d);
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true);
      h.setUint32(14, c, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, name.length, true);
      parts.push(h.buffer, name, d);
      const e = new DataView(new ArrayBuffer(46));
      e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x800, true); e.setUint16(14, 0x21, true);
      e.setUint32(16, c, true); e.setUint32(20, d.length, true); e.setUint32(24, d.length, true); e.setUint16(28, name.length, true); e.setUint32(42, off, true);
      dir.push(e.buffer, name);
      off += 30 + name.length + d.length;
    }
    const size = dir.reduce((a, x) => a + (x.byteLength ?? x.length), 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...dir, end.buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  function xlsx(cols, rows, name, sheet = "アタックリスト") {
    const x = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const L = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : "") + String.fromCharCode(65 + (i % 26));
    const cell = (v, c, r, s) => v === "" || v == null ? "" : typeof v === "number" ? `<c r="${L(c)}${r}" s="${s}"><v>${v}</v></c>` : `<c r="${L(c)}${r}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
    const last = `${L(cols.length - 1)}${rows.length + 1}`;
    const body = [`<row r="1" ht="22" customHeight="1">${cols.map((c, i) => cell(c.h, i, 1, 1)).join("")}</row>`]
      .concat(rows.map((r, j) => `<row r="${j + 2}">${cols.map((c, i) => cell(c.v(r), i, j + 2, 0)).join("")}</row>`)).join("");
    const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", P = "http://schemas.openxmlformats.org/package/2006";
    save(zip([
      ["[Content_Types].xml", `${H}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ["_rels/.rels", `${H}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `${H}<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="${sheet}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sheet}'!$A$1:$${L(cols.length - 1)}$${rows.length + 1}</definedName></definedNames></workbook>`],
      ["xl/_rels/workbook.xml.rels", `${H}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", `${H}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="10"/><name val="Yu Gothic"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Yu Gothic"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDC426A"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`],
      ["xl/worksheets/sheet1.xml", `${H}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.w || 14}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`],
    ]), name + ".xlsx");
  }
  window.Export = { csv, xlsx };
})();
