// Reading files of every kind without the programs that made them. The samples are small and were made for this.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync, inflateRawSync } from "node:zlib";
import { readDoc } from "../shared/doc.ts";
import { fontStack } from "../shared/faces.ts";
import { readIwork } from "../shared/iwork.ts";
import { metafileSvg } from "../shared/metafile.ts";
import { readMail } from "../shared/mail.ts";
import { finalDraft, fountain, playHtml } from "../shared/play.ts";
import { pptText, readPpt } from "../shared/ppt.ts";
import { really } from "../shared/really.ts";
import { readRtf } from "../shared/rtf.ts";
import { readTables, show } from "../shared/sheets.ts";
import { skim } from "../shared/skim.ts";
import { startOf } from "../shared/text.ts";
import { inflateWith, Zip, zipUp } from "../shared/zip.ts";

inflateWith((raw) => inflateRawSync(raw));
const file = (name: string): Uint8Array => { const b = readFileSync(join(import.meta.dirname, "files", name)); return new Uint8Array(name.endsWith(".gz") ? gunzipSync(b) : b); }, enc = new TextEncoder(), text = (s: string) => enc.encode(s);
const plain = (html: string) => html.replace(/<[^>]*>/g, "");

test("a budget reads the same from Excel's old format and from OpenDocument", async () => {
  const [old, open] = await Promise.all([readTables("Budget.xls", file("Budget.xls")), readTables("Budget.ods", file("Budget.ods"))]), rows = (t: typeof old) => t[0]!.rows.map((r) => r.cells.map((c) => c?.text ?? "").join("|").replace(/\|+$/, "")).filter(Boolean);
  assert.equal(old.length, 2); assert.equal(open.length, 2); assert.deepEqual(old.map((t) => t.name), open.map((t) => t.name));
  assert.equal(rows(old)[0], "Book budget 2026"); assert.ok(rows(old).length > 5); assert.deepEqual(rows(old), rows(open));
  const title = old[0]!.rows[0]!.cells[0]!; assert.ok(title.span![0] > 3, "merged cells stay merged"); assert.ok(title.bold); assert.match(title.fill!, /^#[0-9a-f]{6}$/);
});
test("a web page called .xls is still a table", async () => {
  const t = await readTables("export.xls", text("<html><table><tr><th>Name</th><th>Sum</th></tr><tr><td>Salt &amp; rope</td><td>12.50</td></tr></table></html>"));
  assert.deepEqual(t[0]!.rows.map((r) => r.cells.map((c) => c?.text)), [["Name", "Sum"], ["Salt & rope", "12.50"]]); assert.ok(t[0]!.rows[1]!.cells[1]!.right);
});
test("a workbook with more sheets than fit says how many are missing", async () => {
  const names = Array.from({ length: 25 }, (_, i) => `Sheet ${i + 1}`), rows = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>word</t></is></c></row></sheetData></worksheet>`;
  const xlsx = zipUp([["xl/workbook.xml", text(`<workbook><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="r${i}"${i === 3 ? ' state="hidden"' : ""}/>`).join("")}</sheets></workbook>`)], ["xl/_rels/workbook.xml.rels", text(`<Relationships>${names.map((_, i) => `<Relationship Id="r${i}" Target="worksheets/s${i}.xml"/>`).join("")}</Relationships>`)], ...names.map((_, i): [string, Uint8Array] => [`xl/worksheets/s${i}.xml`, text(rows)])]);
  const ods = zipUp([["content.xml", text(names.map((n) => `<table:table table:name="${n}"><table:table-row><table:table-cell office:value-type="string"><text:p>word</text:p></table:table-cell></table:table-row></table:table>`).join(""))]]);
  const html = text(names.map(() => "<table><tr><td>word</td></tr></table>").join(""));
  for (const [name, bytes, rest] of [["Many.xlsx", xlsx, 4], ["Many.ods", ods, 5], ["Many.xls", html, 5]] as const) { const t = await readTables(name, bytes); assert.equal(t.length, 20, name); assert.equal(t.at(-1)!.rest, rest, name); assert.ok(t.slice(0, -1).every((s) => !s.rest)); }
});
test("numbers are shown the way their format asks", () => {
  for (const [n, f, want] of [[2.5, "# ?/?", "2 1/2"], [0.333, "# ?/?", "1/3"], [3, "# ??/??", "3"], [-1234.5, "#,##0.00;(#,##0.00)", "(1,234.50)"], [0.256, "0.0%", "25.6%"], [43363, "m/d/yyyy", "9/20/2018"], [7, "000", "007"], [1500, '"$"#,##0', "$1,500"]] as [number, string, string][]) assert.equal(show(n, f), want, f);
});
test("old slides keep their words, their order and their places", async () => {
  const d = readPpt(file("Slides.ppt.gz"));
  assert.deepEqual(pptText(d), ["The Salt Ledger\nA novel in eight chapters", "What it is about\nA harbour clerk finds a second column\nOnce for the sea"]);
  const [title, body] = d.slides[1]!.shapes; assert.ok(title!.y < body!.y && title!.w > d.w / 2); assert.equal(body!.paras[1]!.level, 1); assert.equal(title!.paras[0]!.runs[0]!.size, 44); assert.match(d.slides[0]!.back!, /^#[0-9a-f]{6}$/);
  assert.match((await skim("Slides.odp", file("Slides.odp"))).text, /Once for the sea/);
});
test("Word files from before 2007 give up their text", () => { assert.match(plain(readDoc(file("To an agent.doc")).parts[0]!.html), /The Salt Ledger/); });

test("an old Word file and an RTF file of the same page read the same", () => {
  const [doc, rtf] = [readDoc(file("Ledger.doc.gz")), readRtf(file("Ledger.rtf"))];
  for (const d of [doc, rtf]) {
    const p = d.parts[0]!, html = p.html; assert.equal(d.parts.length, 1); assert.deepEqual([p.sheet.w, p.sheet.h, p.sheet.left].map(Math.round), [794, 1123, 94]);
    assert.match(html, /^<p data-keep="" style="font-family:'Georgia',serif;font-size:26.7px;font-weight:700;[^"]*text-align:center[^"]*">The second column<\/p>/); assert.match(html, /line-height:1.72;text-align:justify;text-indent:24px">Odile counted <span style="font-style:italic;">forty-one<\/span> entries, and <span style="font-weight:700;color:#b02020;">one<\/span>/);
    assert.match(html, /<table[^>]*><colgroup><col style="width:207.\dpx"><col style="width:393.\dpx"><\/colgroup><tbody><tr><td[^>]*border-top:0.7px solid #000(000)?;[^>]*background:#dce6f0;">/); assert.equal((html.match(/<td/g) ?? []).length, 4);
    assert.match(html, /data-tabs="600r."[^>]*>The harbour<span data-tab/); assert.match(html, /<p data-turn=""[^>]*>The next morning.<\/p>$/);
    assert.match(plain(p.heads[1]!), /^The Salt Ledger, 1$/); assert.match(p.heads[1]!, /<span data-page="">1<\/span>/); assert.equal(d.notes.size, 1); assert.match(plain([...d.notes.values()][0]!), /^1 The clerk before her never signed it.$/);
  }
});
test("RTF letters are read in the alphabet of their font", () => {
  const html = readRtf(text(String.raw`{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0 Arial;}{\f1\fcharset128 MS Mincho;}{\f2\fcharset204 Arial;}{\f3\fcharset2 Wingdings;}}\f1\'83\'5d\'83\'8b\'83Q\par\f2\'cc\'e8\'f0\par\f3\'fc\f0  done \'e9\par}`)).parts[0]!.html;
  assert.equal(plain(html), "ゾルゲМир✓ done é");
});
test("drawings in Windows' own format become pictures a browser can show", () => {
  const w = (...n: number[]) => n.flatMap((q) => [q & 255, (q >> 8) & 255]), rec = (f: number, ...n: number[]) => { const size = 3 + n.length; return w(size, 0, f, ...n); };
  const wmf = new Uint8Array([...w(1, 9, 0x300, 0, 0, 2, 0, 0, 0), ...rec(0x020b, 0, 0), ...rec(0x020c, 100, 200), ...rec(0x02fc, 0, 0x20b0, 0x0020, 0), ...rec(0x012d, 0), ...rec(0x0324, 3, 10, 10, 90, 10, 50, 80), ...rec(0x02fb, -20, 0, 0, 0, 700, 0, 0, 0, 0, 0x7941, 0x0069), ...rec(0x012d, 1), ...rec(0x0521, 4, 0x6153, 0x746c, 30, 120), ...rec(0, 0)]), svg = metafileSvg(wmf);
  assert.match(svg, /viewBox="0 0 200 100"/); assert.match(svg, /<path d="M10 10L90 10L50 80Z" fill="#b02020"/); assert.match(svg, /<text x="120" [^>]*font-weight="bold"[^>]*>Salt<\/text>/);
  assert.equal(metafileSvg(new Uint8Array(40)), "");
});
test("charts bring their numbers along, from Excel, from old Excel and from LibreOffice", async () => {
  for (const name of ["Barrels.xls.gz", "Barrels.xlsx", "Barrels.ods"]) {
    const [t] = await readTables(name.replace(".gz", ""), file(name)), chart = t!.art![0]!.chart!; assert.equal(t!.art!.length, 1); assert.ok(t!.art![0]!.w > 300);
    assert.match(chart, /<(c:)?barChart>/); assert.match(chart, /What came in/); assert.deepEqual([...chart.matchAll(/<(?:c:)?v>([^<]*)<\/(?:c:)?v>/g)].map((m) => m[1]), ["Salt", "January", "February", "March", "12", "9", "15", "Rope", "January", "February", "March", "4", "6", "3"]);
    assert.equal(t!.rows[0]!.cells[0]!.edges![2], "2px solid #b02020");
  }
});
test("RTF keeps its fonts, colours and pictures, and loses Scrivener's marks", () => {
  const rtf = readRtf(text(String.raw`{\rtf1\ansi\deff0{\fonttbl\f0\froman\fcharset0 Georgia;\f1\fnil Menlo-Bold;}{\colortbl;\red180\green30\blue30;}{\*\generator x;}\pard\qc\f0\fs36\cf1 <$Scr_H::1>The \u8220?harbour\u8221?<!$Scr_H::1>\par\pard\fs24\cf0 Now \f1 code\f0  and {\field{\*\fldinst{HYPERLINK "x"}}{\fldrslt a link}}.\par{\pict\pngblip\picwgoal1500\pichgoal750 ${"89504e47".repeat(12)}}\par}`)), html = rtf.parts[0]!.html;
  assert.equal(plain(html), "The “harbour”Now code and a link."); assert.match(html, /text-align:center/); assert.match(html, /font-family:'Georgia'/); assert.match(html, /color:#b41e1e/); assert.match(html, /'Menlo-Bold','Menlo',monospace;font-weight:700/); assert.match(html, /<img src="pic:0" alt="" style="width:100.0px;height:50.0px">/); assert.equal(rtf.pictures[0]!.type, "png");
  assert.equal(fontStack("AvenirNext-DemiBold"), "'AvenirNext-DemiBold','Avenir Next',sans-serif");
});

/** Writes a tiny Pages document by hand, packed the way Apple packs them. */
function pages(words: string): Uint8Array {
  const v = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...v(Math.floor(n / 128))]), num = (f: number, n: number) => [...v(f * 8), ...v(n)], sub = (f: number, b: number[] | Uint8Array) => [...v(f * 8 + 2), ...v(b.length), ...b], float = (f: number, n: number) => [...v(f * 8 + 5), ...new Uint8Array(new Float32Array([n]).buffer)];
  const object = (id: number, type: number, body: number[]) => { const head = [...num(1, id), ...sub(2, [...num(1, type), ...num(3, body.length)])]; return [...v(head.length), ...head, ...body]; };
  const style = object(7, 2022, [...sub(1, sub(1, text("Title"))), ...sub(11, [...num(1, 1), ...float(3, 24), ...sub(5, text("Georgia"))]), ...sub(12, [...num(1, 2)])]), body = object(9, 2001, [...num(1, 0), ...sub(3, text(words)), ...sub(5, sub(1, [...num(1, 0), ...sub(2, num(1, 7))]))]), raw = [...style, ...body];
  // Snappy: a length, then one stretch of plain bytes, then one that says "the last four again".
  const last = raw.splice(raw.length), snap = [...v(raw.length + last.length), (59 + 2) << 2, (raw.length - 1) & 255, (raw.length - 1) >> 8, ...raw];
  return zipUp([["Index/Document.iwa", new Uint8Array([0, snap.length & 255, snap.length >> 8, 0, ...snap])], ["preview.jpg", text("a picture")]]);
}
test("a Pages document gives its text in its own styles, and the picture it carries", async () => {
  const d = await readIwork(pages("The harbour\nWith salt & rope"));
  assert.equal(d.text, "The harbour\nWith salt & rope"); assert.equal(new TextDecoder().decode(d.picture!), "a picture");
  assert.match(d.html, /^<p style="font-family:'Georgia',serif;font-weight:700;font-size:32px;text-align:center">The harbour<\/p><p [^>]*>With salt &amp; rope<\/p>$/);
  await assert.rejects(readIwork(text("-----BEGIN PRIVATE KEY-----")), /complete file/);
});

test("a Fountain screenplay is read the way it is meant", async () => {
  const src = "Title: _**THE SECOND COLUMN**_\nAuthor: Someone\n\nINT. HALL - DAWN\n\nA long room. *Every line* has two columns.\n\nODILE\n(to herself)\nForty-one.\nThat can't be right.\n\nSMASH CUT TO:\n\n.THE GAP\n\n> THE NEXT MORNING <\n\n===\n\nTOLLIVER (V.O.) ^\nIs she in? [[ask her]]\n\n/* nobody sees this */NOT A NAME, JUST LOUD\n";
  const l = fountain(src); assert.deepEqual(l.map((q) => q.is), ["title", "title", "scene", "action", "who", "aside", "says", "cut", "scene", "middle", "who", "says", "action"]);
  assert.equal(l[0]!.text, "THE SECOND COLUMN"); assert.equal(l[2]!.turn, true); assert.equal(l[6]!.text, "Forty-one.\nThat can't be right."); assert.equal(l[8]!.text, "THE GAP"); assert.equal(l[10]!.text, "TOLLIVER (V.O.)"); assert.equal(l[10]!.turn, true);
  assert.match(playHtml(l), /<i>Every line<\/i> has two/); const s = await skim("a.fountain", text(src)); assert.match(s.text, /SMASH CUT TO:/); assert.doesNotMatch(s.text, /nobody sees|ask her|\*/); assert.ok(s.pages >= 3);
});
test("a Final Draft script keeps its scenes, its people and its title page", async () => {
  const p = (type: string, t: string, more = "") => `<Paragraph Type="${type}"${more}><Text>${t}</Text></Paragraph>`, xml = `<?xml version="1.0"?><FinalDraft DocumentType="Script"><Content>${p("Scene Heading", "Int. boathouse &amp; pier - night")}${p("Action", "Rain. </Text><Text Style=\"Italic\">Something</Text><Text> knocks.")}${p("Character", "WREN")}${p("Dialogue", "You're late.")}<Paragraph><DualDialogue>${p("Character", "A")}${p("Dialogue", "I'm not.")}</DualDialogue></Paragraph>${p("Transition", "CUT TO:")}${p("Scene Heading", "EXT. PIER", ' StartsNewPage="Yes"')}</Content><TitlePage><Content>${p("Action", "THE SATELLITE", ' Alignment="Center"')}</Content></TitlePage></FinalDraft>`;
  const l = finalDraft(xml); assert.deepEqual(l.map((q) => `${q.is}: ${q.text}`), ["title: THE SATELLITE", "scene: INT. BOATHOUSE & PIER - NIGHT", "action: Rain. *Something* knocks.", "who: WREN", "says: You're late.", "who: A", "says: I'm not.", "cut: CUT TO:", "scene: EXT. PIER"]); assert.equal(l[1]!.turn, true); assert.equal(l[8]!.turn, true);
  assert.match((await skim("Pilot.fdx", text(xml))).text, /Something knocks/);
});
test("a letter from a mail program is read with everything around it", async () => {
  const eml = ["From: =?utf-8?Q?Odile_P=C3=A2sk?= <odile@example.com>", "To: Renn <renn@example.com>", "Subject: =?UTF-8?B?VGhlIHNlY29uZA==?=", " =?UTF-8?B?IGNvbHVtbg==?=", "Date: Tue, 29 Dec 2026 06:14:00 +0000", 'Content-Type: multipart/mixed; boundary="o"', "", "--o", 'Content-Type: multipart/alternative; boundary="a"', "", "--a", "Content-Type: text/plain; charset=utf-8", "", "plain", "--a", "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: quoted-printable", "", "<p>Dear Renn, at the caf=C3=A9 I counted =", 'again.</p><img src=3D"cid:p1">', "--a--", "--o", "Content-Type: image/png", "Content-ID: <p1>", "Content-Transfer-Encoding: base64", "", "iVBORw0KGgo=", "--o", 'Content-Type: application/pdf; name="Ledger 1912.pdf"', "Content-Disposition: attachment", "Content-Transfer-Encoding: base64", "", "JVBERi0=", "--o--", ""].join("\r\n");
  const m = readMail(text(eml)); assert.equal(m.subject, "The second column"); assert.equal(m.from, "Odile Pâsk <odile@example.com>"); assert.equal(m.text, "plain"); assert.match(m.html, /at the café I counted again\.<\/p><img src="data:image\/png;base64,iVBORw0KGgo=">/); assert.deepEqual(m.files, ["Ledger 1912.pdf"]);
  const s = await skim("a.eml", text(eml)); assert.match(s.text, /The second column/); assert.match(s.text, /Ledger 1912/); assert.throws(() => readMail(text("no letter at all")), /no letter/);
});

test("files are taken for what they are, whatever they are called", () => {
  assert.equal(really("doc", text("{\\rtf1 x}")), "rtf"); assert.equal(really("doc", text("<html><body>")), "html"); assert.equal(really("doc", zipUp([["word/document.xml", text("")]])), "docx"); assert.equal(really("docx", file("To an agent.doc")), "doc"); assert.equal(really("txt", text("{\\rtf1 x}")), "txt");
});
test("a zip made here can be read here", async () => { const z = new Zip(zipUp([["a/ü.txt", text("one")], ["b", new Uint8Array()]])); assert.deepEqual(z.names, ["a/ü.txt", "b"]); assert.equal(await z.text("a/ü.txt"), "one"); assert.equal((await z.bytes("b"))!.length, 0); });
test("the start of a long file ends with a line, and never inside a letter", () => {
  assert.equal(new TextDecoder().decode(startOf(text("one\ntwo\nthree"), 9)), "one\ntwo"); assert.equal(new TextDecoder().decode(startOf(text("éééééé"), 5)), "éé"); assert.equal(startOf(text("abc"), 9).length, 3);
});
test("Find covers rows that don't fit on the wall", async () => {
  const s = await skim("long.csv", text(`Day,Note\n${Array.from({ length: 4000 }, (_, i) => `${i},${i === 3900 ? "cormorant" : "gull"}`).join("\n")}`));
  assert.match(s.text, /cormorant/); assert.ok(s.pages > 5);
});
test("Find knows letterheads, notes, and the words in tables, boxes and charts", async () => {
  const known = async (name: string) => (await skim(name.replace(".gz", ""), file(name))).text, once = (t: string, w: RegExp) => assert.equal((t.match(w) ?? []).length, 1, `${w} in ${JSON.stringify(t.slice(0, 80))}`);
  for (const name of ["Ledger.doc.gz", "Ledger.rtf"]) { const t = await known(name); once(t, /The Salt Ledger/g); once(t, /The clerk before her never signed it/g); once(t, /The north pier/g); }
  for (const name of ["Harbour.pptx", "Harbour.odp"]) { const t = await known(name); for (const w of [/The north quay/g, /Scale/g, /Tolliver/g, /2,310 kg/g]) once(t, w); }
  for (const name of ["Barrels.xlsx", "Barrels.xls.gz", "Barrels.ods"]) once(await known(name), /What came in/g);
  // A paragraph in a box in a paragraph, and a comment that isn't on the page.
  const odt = zipUp([["content.xml", text('<office:body><office:text><text:p>Before <draw:frame><draw:text-box><text:p>in the box</text:p></draw:text-box></draw:frame>and<text:s text:c="2"/>after<office:annotation><text:p>unseen</text:p></office:annotation>.</text:p></office:text></office:body>')], ["styles.xml", text('<style:master-page style:name="Standard"><style:header><text:p>Letterhead</text:p></style:header></style:master-page>')]]);
  assert.equal((await skim("a.odt", odt)).text, "Before and after.\nin the box\nLetterhead");
});
