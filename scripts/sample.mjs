// Makes the sample wall: one invented book in progress, with the mix of files a book leaves behind.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { AlignmentType, BorderStyle, Document, FootnoteReferenceRun, Footer, Header, LevelFormat, LineRuleType, Packer, PageNumber, Paragraph, ShadingType, TabStopType, Table, TableCell, TableRow, TextRun, WidthType, Tab } from "docx";
import { chromium } from "playwright-core";

const out = new URL("../sample/", import.meta.url).pathname;
rmSync(out, { recursive: true, force: true });
for (const d of ["", "Chapters", "Research", "Letters"]) mkdirSync(out + d, { recursive: true });
const inch = (n) => Math.round(n * 1440), LETTER = { width: inch(8.5), height: inch(11) };
const save = async (path, doc) => writeFileSync(out + path, await Packer.toBuffer(doc));
/** *stars* become italics. */
const runs = (s, o = {}) => s.split(/(\*[^*]+\*)/).filter(Boolean).map((t) => (t[0] === "*" ? new TextRun({ ...o, text: t.slice(1, -1), italics: true }) : new TextRun({ ...o, text: t })));

// ── Chapters: double-spaced manuscript pages ────────────────────────────────
const chapters = [
["The Weight of Salt", `Odile Pask weighed the salt twice, because the first figure pleased her and she had learned not to trust a pleasing figure.
The scale stood at the seaward end of the customs hall, where the floor had sunk, and everyone who used it knew to add a thumb's width of brass to the pan. The new men forgot. The old men pretended to forget. Odile kept the brass on a string around her neck, under the collar, where it stayed warm.
"Forty and a half," she said.
"Forty-one," said the captain of the *Patience*, who had not looked.
She wrote forty and a half. Outside, the bell on the Harrow buoy rang without any wind to ring it, and the gulls got up off the roof all at once, as if somebody had called their name.
The captain signed where she pointed. His hand was wet. It was only after he had gone down the steps and the hall was quiet that she turned the ledger to blot it, and saw that there was already a *Patience* on the page, three lines up, in her own handwriting. Forty and a half. The same day. The hour was one that had not happened yet.
She counted the lines again from the top. She closed the book on her finger, to keep the place, and stood holding it that way until the lamps were lit.`],
["A Ship That Was Not Late", `Nobody in Skerry Mouth would say a ship was late. They would say she was not in, or not in yet, or that the glass was falling at the Point. Late was a word for people who expected something.
Renn Tolliver, who had been harbour master since the pier was wood, kept a slate behind his door with the names of the ships that were not in. He wiped it on the first of the month. If a name came off the slate and the ship had not come with it, he bought the owner a drink, and that was the whole of the ceremony.
"There's a *Patience* on your slate," said Odile.
"There is."
"She came in on Tuesday. I weighed her."
Tolliver looked at the slate for some time. He had the kind of face that weather had used up and handed back. "Then I'll want to see your book," he said, "because on Tuesday I stood on that pier from six until the light went, and I counted four boats and a dead seal."`],
["Harrow Light", `The keeper at Harrow had been alone long enough to talk to the lamp, but not long enough to hear it answer, and he was careful to tell this to visitors before they had their coats off.
"It's an ordinary light," he said. "Two short and a long. Any child can count it."
Odile counted it from the kitchen, over tea that tasted of lamp oil. Two short and a long. Two short and a long. Then, a little after nine, two short, a long, and a short.
The keeper did not turn round. "You'll have miscounted," he said.
She had not miscounted anything since she was eleven years old. She took the ledger out of her bag and laid it open on the oilcloth, between the bread and the jam, and turned it so that he could read the hour written beside the second *Patience*. It was four minutes past nine.
"Ah," the keeper said, and sat down. "She's found the book, then."`],
["What the Clerk Before Her Knew", `The clerk before Odile had been a man called Amory Sole, and he had left the job by walking off the end of the pier one evening in his good shoes. That was how it was told. The shoes were found on the last plank, side by side, polished.
She found the rest of him in the ledgers. He had pressed harder than she did. In the spring volumes his figures were round and easy; by October they leaned; by the winter he had begun to rule a second column down the inside margin, very faint, in pencil, where nobody who only wanted totals would ever look.
The second column was times. Every one of them was a little ahead.
At first by minutes, then by an hour. On the last page he had kept, the time in pencil was eleven weeks from the date in ink, and beside it, where the cargo should have been, he had written a name. She knew it was a name because it was hers.`],
["The Second Column", `She tried it with a loaf of bread. She weighed the loaf at noon and wrote it down, and then she ruled the pencil line the way Sole had ruled it, and waited, and felt foolish.
Nothing came. The line stayed empty until a quarter past four, when she looked away to snuff a candle, and looked back.
*1 loaf, eaten. 7.10.*
She put the loaf in a drawer and locked it. She went home by the long way, past the ropewalk, so as to be out in the air and in company. At ten minutes past seven she was standing in her sister's doorway with her hat still on, chewing, with the heel of a loaf in her hand that her sister had given her without being asked; and when she ran back through the rain and unlocked the drawer there was nothing in it but crumbs, and one small, contented mouse.
So it was not an instruction, then. It was only an entry. She found that this did not make it any better.`],
["Tolliver's Slate", `"I've been thinking," said Tolliver, "that you and I have been keeping the same book."
He had brought the slate with him, under his coat, like a man carrying a door. He propped it against the scale. The names went down it in his square capitals, and beside each name, where the chalk had been wiped and wiped again, there was a grey patch that never came quite clean.
"Read me one," he said, "and I'll tell you if she's in."
Odile read. The *Marigold*. The *Second Sister*. The *Patience*. He shook his head at each, and after the ninth he stopped shaking it and only sat, with chalk on his knees, looking toward the water.
"Those are all mine," he said. "Every one I've wiped off. You've got them coming in."`],
["Low Water", `On the lowest tide of the year you could walk out to the Harrow on your own two feet, if you were quick and did not mind what you walked on.
They went at dawn, Odile in front with the brass weight swinging outside her collar and Tolliver behind her, complaining at an even pace. The mud was ribbed like the roof of a mouth. Here and there it had given things back: a boot, a kettle, the curved brown rib of something that had been a boat before either of them was born.
"Forty-one," said Tolliver suddenly.
"What is?"
"Ribs. That's forty-one I've counted, and it's only the one side." He had stopped. He was looking not at the mud but along it, to where the channel should have been, and where, in the first flat light, with all her canvas set and not a breath to fill it, the *Patience* was standing in.`],
["Entry", `She has the pen in her hand. That much she is sure of.
The hall is full. They have come up the steps in a line, patiently, as they always do, with their caps off and the sea running out of their sleeves, and each of them says a figure, and each of the figures is wrong by a thumb's width of brass.
"Name," says Odile.
They tell her. She writes it in ink, in the first column, where it belongs. Tolliver stands at the door with his slate turned to the wall, and as each man goes by him he puts out a hand and touches a sleeve, just to have it wet.
When the line is done there is one line left on the page. She rules it. She looks at the clock, and then she does the thing that Amory Sole did not think of, in his good shoes, at the end of his good straight plank. She writes the hour she would like.`],
];
const count = (i) => chapters[i][1].split(/\s+/).length;
for (const [i, [title, body]] of chapters.entries()) {
  const F = "Times New Roman", body2 = body.split("\n");
  await save(`Chapters/Chapter ${i + 1}. ${title}.docx`, new Document({
    creator: "Sample", title, styles: { default: { document: { run: { font: F, size: 24 }, paragraph: { spacing: { line: 480, lineRule: LineRuleType.AUTO } } } } },
    sections: [{
      properties: { page: { size: LETTER, margin: { top: inch(1), bottom: inch(1), left: inch(1), right: inch(1), header: inch(.5) } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { line: 240 }, children: [new TextRun({ text: "The Salt Ledger / ", font: F, size: 20 }), new TextRun({ children: [PageNumber.CURRENT], font: F, size: 20 })] })] }) },
      children: [
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: inch(1.4), after: 80, line: 276 }, children: [new TextRun({ text: `Chapter ${["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"][i]}`, size: 24 })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 480, line: 276 }, children: [new TextRun({ text: title, size: 34, bold: true })] }),
        ...body2.map((p, n) => new Paragraph({ indent: { firstLine: n ? inch(.5) : 0 }, children: i === 4 && n === 4 ? [...runs("So it was not an instruction, then. "), new TextRun({ text: "It was only an entry.", highlight: "yellow" }), ...runs(" She found that this did not make it any better.")] : runs(p) })),
      ],
    }],
  }));
}

// ── Outline: a table with a voice of its own ────────────────────────────────
const cell = (t, o = {}) => new TableCell({ width: { size: o.w ?? 2000, type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 110, right: 110 }, shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: "auto" } : undefined, children: [new Paragraph({ children: runs(t, { bold: o.bold, color: o.color, size: 20, font: "Calibri" }) })] });
const plan = [["1", "Odile weighs the *Patience* twice", "The entry that is already there", "Done"], ["2", "Tolliver's slate", "Nobody saw the ship come in", "Done"], ["3", "Harrow, by night", "The extra short flash", "Done"], ["4", "Amory Sole's ledgers", "Her own name", "Needs a trim"], ["5", "The loaf", "An entry is not an order", "Done"], ["6", "Two books compared", "His lost are her arrivals", "Too short"], ["7", "The walk at low water", "She is standing in", "Done"], ["8", "The last page", "The hour she would like", "Third try"]];
await save("Outline.docx", new Document({
  styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
  sections: [{ properties: { page: { size: LETTER, margin: { top: inch(.9), bottom: inch(.8), left: inch(.9), right: inch(.9) } } }, children: [
    new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: "The Salt Ledger", bold: true, size: 44, color: "1F4E5F" })] }),
    new Paragraph({ spacing: { after: 260 }, children: [new TextRun({ text: "Outline, fourth version. What happens, what turns, what is left to do.", size: 24, color: "5B6B72" })] }),
    new Table({ width: { size: inch(6.7), type: WidthType.DXA }, columnWidths: [700, 3300, 3500, 2148], rows: [
      new TableRow({ tableHeader: true, children: [["", 700], ["What happens", 3300], ["What turns", 3500], ["State", 2148]].map(([t, w]) => cell(t, { w, fill: "1F4E5F", color: "FFFFFF", bold: true })) }),
      ...plan.map((r, i) => new TableRow({ children: r.map((t, c) => cell(t, { w: [700, 3300, 3500, 2148][c], fill: i % 2 ? "EEF3F4" : undefined, bold: c === 0, color: c === 3 && t !== "Done" ? "B3452C" : undefined })) })),
    ] }),
    new Paragraph({ spacing: { before: 320, after: 80 }, children: [new TextRun({ text: "Still open", bold: true, size: 26, color: "1F4E5F" })] }),
    ...["Does Odile ever tell her sister about the drawer?", "Chapter 6 ends too soon. Tolliver should ask to hold the pen.", "The keeper knows more than he says in chapter 3. How much of it does the reader need?"].map((t) => new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: runs(t) })),
  ] }],
}));

// ── Cast: headings, rules and small caps ────────────────────────────────────
const cast = [["Odile Pask", "Customs clerk, 34. Counts everything. Wears the brass weight on a string. Has not miscounted since she was eleven, and is tired of being the only one who knows it."], ["Renn Tolliver", "Harbour master. Keeps the slate. Speaks last and briefly. Afraid of very little, but he never turns the slate to the wall in company."], ["Amory Sole", "The clerk before Odile. Left his good shoes on the last plank. His handwriting tells more than anyone in town will."], ["The keeper", "Harrow Light. No name given, and he remarks on it. Knows the book. Makes terrible tea."], ["The captain of the *Patience*", "Signs with a wet hand. Always half a unit over."]];
await save("Cast.docx", new Document({
  styles: { default: { document: { run: { font: "Cambria", size: 23 } } } },
  sections: [{ properties: { page: { size: LETTER, margin: { top: inch(1.1), bottom: inch(1), left: inch(1.6), right: inch(1.2) } } }, children: [
    new Paragraph({ spacing: { after: 300 }, children: [new TextRun({ text: "Cast", size: 60 })] }),
    ...cast.flatMap(([n, t]) => [new Paragraph({ spacing: { before: 200, after: 40 }, border: { top: { style: BorderStyle.SINGLE, size: 6, space: 8, color: "8A6D3B" } }, children: runs(n, { bold: true, size: 26, color: "6B4E16" }) }), new Paragraph({ spacing: { after: 160, line: 300 }, children: runs(t) })]),
  ] }],
}));

// ── Letters ─────────────────────────────────────────────────────────────────
await save("Letters/To the harbour archive.docx", new Document({
  styles: { default: { document: { run: { font: "Courier New", size: 21 }, paragraph: { spacing: { line: 300 } } } } },
  sections: [{ properties: { page: { size: LETTER, margin: { top: inch(1.3), bottom: inch(1), left: inch(1.35), right: inch(1.35) } } }, children: [
    ...["2 November", "", "Dear Archivist,", "", "I am writing a novel set in a customs hall, and I would like it to be wrong in the right places.", "", "Could you tell me whether a clerk would have weighed salt by the sack or by the load? Would two clerks have kept one ledger, or a ledger each? And was there ever a second column in the margin, for times?", "", "I ask about the last one because I have already written it, and I would rather not take it out.", "", "I can come on any weekday and will bring my own pencil.", "", "With thanks,", "the author of a book called, for now, The Salt Ledger"].map((t) => new Paragraph({ children: runs(t) })),
  ] }],
}));
await save("Letters/From the harbour archive.docx", new Document({
  styles: { default: { document: { run: { font: "Century Gothic", size: 20 }, paragraph: { spacing: { line: 300, after: 160 } } } } },
  sections: [{ properties: { page: { size: LETTER, margin: { top: inch(.8), bottom: inch(1), left: inch(1.2), right: inch(1.2) } } }, children: [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 40 }, children: [new TextRun({ text: "Skerry Mouth Harbour Archive", bold: true, size: 30, color: "17457A" })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 420 }, border: { bottom: { style: BorderStyle.DOUBLE, size: 6, space: 10, color: "17457A" } }, children: [new TextRun({ text: "Open Tuesday to Friday, tides permitting", size: 18, color: "17457A" })] }),
    ...["9 November", "Dear author,", "By the load, always. A sack was only a sack, but a load had a duty on it.", "One ledger, shared. This caused most of the arguments we hold records of.", "As for your second column: no. There is no such thing in any of our volumes from before 1871. There is one in the volumes after. It is in pencil, it is very faint, and we had put it down to the binder until your letter came.", "I would be glad to show it to you. Please come soon, and please do bring the pencil.", "Yours sincerely,", "M. Hale, Archivist"].map((t) => new Paragraph({ children: runs(t) })),
  ] }],
}));
await save("Letters/To an agent.docx", new Document({
  styles: { default: { document: { run: { font: "Arial", size: 21 }, paragraph: { spacing: { line: 288, after: 180 } } } } },
  numbering: { config: [{ reference: "n", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.START, style: { paragraph: { indent: { left: 500, hanging: 360 } } } }] }] },
  sections: [{ properties: { page: { size: LETTER, margin: { top: inch(1), bottom: inch(1), left: inch(1.1), right: inch(1.1) } } }, children: [
    new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: inch(6.3) }], children: [new TextRun({ text: "Query: The Salt Ledger", bold: true, size: 26 }), new TextRun({ children: [new Tab(), "Draft, not sent"], color: "B3452C" })] }),
    ...["Odile Pask has not miscounted anything since she was eleven. So when a ship she weighed on Tuesday turns up three lines above itself in her own handwriting, at an hour that has not happened yet, she does what a good clerk does. She checks the figure.", "*The Salt Ledger* is a novel of about 70,000 words, set over one winter in a harbour town where nobody will say that a ship is late. It would sit beside quiet ghost stories, and stories about work."].map((t) => new Paragraph({ children: runs(t) })),
    new Paragraph({ children: [new TextRun({ text: "Before sending:", bold: true })] }),
    ...["Check the word count against the chapters.", "Ask whether three sample chapters or two.", "Take out \"quiet\". Everyone says quiet."].map((t) => new Paragraph({ numbering: { reference: "n", level: 0 }, spacing: { after: 60 }, children: runs(t) })),
  ] }],
}));

// ── Research ────────────────────────────────────────────────────────────────
await save("Research/On weights and brass.docx", new Document({
  styles: { default: { document: { run: { font: "Cambria", size: 22 }, paragraph: { spacing: { line: 288, after: 140 } } } } },
  footnotes: { 1: { children: [new Paragraph({ children: runs("The brass on a string is mine. I have not found it anywhere, and would like to.") })] } },
  sections: [
    { properties: { page: { size: LETTER, margin: { top: inch(1), bottom: inch(1), left: inch(1), right: inch(1) } } }, children: [
      new Paragraph({ children: [new TextRun({ text: "On weights and brass", size: 40, bold: true })] }),
      new Paragraph({ children: runs("A balance tells you that two things are equal. It never tells you what either of them is. For that you need a weight that somebody else has agreed about, and the whole of a customs hall is built around keeping that agreement dry."), spacing: { after: 240 } }),
      new Paragraph({ children: [...runs("Floors settle. A scale on a settled floor reads light on the high side, and the men who use it every day know by how much. They correct it by hand, and then by habit, and in the end nobody can say who is right: the scale, the hand or the habit."), new FootnoteReferenceRun(1)] }),
      new Paragraph({ spacing: { before: 160 }, children: [new TextRun({ text: "To use", size: 26, bold: true, color: "17457A" })] }),
      ...["Salt takes up water from the air. The same load weighs more on a wet morning.", "A bell buoy is rung by the swell. It can ring on a day with no wind at all.", "Pencil outlasts most inks. It does not fade, and it does not run."].map((t) => new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: runs(t) })),
    ] },
  ],
}));
writeFileSync(out + "Research/Tides.html", `<!doctype html><html><head><title>Tides at the Harrow</title><style>body{font:17px/1.55 Georgia,serif;margin:0;background:#0f2a3a;color:#e8f0f2}header{padding:64px 64px 28px;background:#143a4f}h1{font-size:44px;margin:0;line-height:1.05}p{max-width:56ch}main{padding:24px 64px 64px}table{border-collapse:collapse;width:100%;font-size:16px}td,th{border-bottom:1px solid #35586a;padding:9px 6px;text-align:left}th{color:#8fd0ea;font-weight:400}.low{color:#ffdc3d}</style></head><body><header><h1>Tides at the Harrow</h1><p>Invented for the book, but the shape is right: two highs and two lows a day, each about fifty minutes later than the day before.</p></header><main><table><tr><th>Day</th><th>High</th><th>Low</th><th>Height at low</th></tr>${[["Mon", "5.12", "11.20", "0.9 m"], ["Tue", "6.03", "12.11", "0.7 m"], ["Wed", "6.51", "13.00", "0.4 m"], ["Thu", "7.40", "13.48", "0.1 m"], ["Fri", "8.31", "14.39", "0.2 m"], ["Sat", "9.24", "15.33", "0.5 m"]].map((r) => `<tr${r[0] === "Thu" ? ' class="low"' : ""}><td>${r.join("</td><td>")}</td></tr>`).join("")}</table><p>Thursday is the walk. Odile and Tolliver have about two hours on the mud, and chapter 7 uses all of it.</p></main></body></html>`);
writeFileSync(out + "Research/Words for weather.txt", `WORDS FOR WEATHER
collected for the harbour scenes, all made up unless marked

glim        light on the water with no sun to explain it
the long hour   between the lamps going on and the lamps being needed
slatch      a gap in rough seas, long enough to do one thing (real)
to stand in     to come toward harbour (real)
back-rain   rain that comes from the land side, bad luck on a sailing day
hush        the minute before the bell on the Harrow buoy

Tolliver would say:   "not in yet"
Odile would say:      "overdue by nine hours"
nobody says:          "late"
`);
writeFileSync(out + "Notes.md", `# Notes to self

Last week's rule was **no new chapters until the old ones hold**. It lasted two days.

## What the book is about

A clerk finds entries in her own hand for ships that never came in. The question is not *who wrote them*. It is what she owes the people in them.

## To fix

1. Odile's age changes between chapters 1 and 4
2. The bell rings in chapter 1. It should ring again in chapter 8
3. Tolliver says "I've been thinking" four times

> Every figure in the book is wrong by the same amount. Do not explain it.

## Lines without a home

- The sea keeps very good books.
- He had the look of a man who has been counted.
- *It is only an entry.*

| Chapter | Words | Reads aloud |
| --- | --- | --- |
| 1 | ${count(0)} | yes |
| 4 | ${count(3)} | nearly |
| 6 | ${count(5)} | no |
`);

const b = await chromium.launch({ channel: "chrome" }), p = await b.newPage({ viewport: { width: 1200, height: 1500 } });
await p.setContent(`<style>body{margin:0;background:#efe6d2}</style><svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500" viewBox="0 0 1200 1500" fill="none" stroke="#2b3f46" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" font-family="Liberation Serif" >
<rect width="1200" height="1500" fill="#efe6d2" stroke="none"/><path d="M0 0H520C560 120 470 190 520 290S690 400 640 520 420 640 450 780 640 900 610 1030 380 1190 430 1320 560 1440 540 1500H0Z" fill="#dcc99a"/>
${Array.from({ length: 7 }, (_, i) => `<path d="M${548 + i * 34} 0C${588 + i * 34} 120 ${498 + i * 34} 190 ${548 + i * 34} 290S${718 + i * 36} 400 ${668 + i * 38} 520 ${448 + i * 44} 640 ${478 + i * 44} 780 ${668 + i * 40} 900 ${638 + i * 38} 1030 ${408 + i * 44} 1190 ${458 + i * 42} 1320 ${588 + i * 36} 1440 ${568 + i * 34} 1500" stroke="#6f97a3" stroke-width="${2.4 - i * .25}" opacity="${.9 - i * .11}"/>`).join("")}
<path d="M455 760 720 700M470 800 735 735" stroke-width="5"/><path d="M500 750v42M560 736v42M620 722v42M680 709v42"/><circle cx="960" cy="560" r="16" fill="#b3452c"/><path d="M960 544V470M935 470h50M960 470l-90-40M960 470l90-40M960 470v-60" stroke="#b3452c"/><path d="M905 980l30-46 30 46zM935 934v-24" fill="#fff"/>
<path d="M735 760C800 860 850 900 915 960" stroke-dasharray="3 15" stroke-width="5" stroke="#b3452c"/><path d="M700 712C800 690 880 640 940 580" stroke-dasharray="3 15" stroke-width="5"/>
<g fill="#2b3f46" stroke="none"><text x="90" y="170" font-size="76">Skerry Mouth</text><text x="92" y="222" font-size="30" font-style="italic">and the way out to the Harrow at low water</text><text x="190" y="800" font-size="34">Customs hall</text><text x="150" y="640" font-size="30" font-style="italic">ropewalk</text><text x="560" y="680" font-size="28" font-style="italic">the pier</text><text x="1000" y="575" font-size="34">Harrow Light</text><text x="985" y="965" font-size="28" font-style="italic">bell buoy</text><text x="760" y="1330" font-size="30" font-style="italic">mud, ribbed like the</text><text x="760" y="1368" font-size="30" font-style="italic">roof of a mouth</text></g>
<path d="M330 790h120" /><rect x="420" y="760" width="34" height="26" fill="#2b3f46"/></svg>`);
await p.screenshot({ path: out + "Research/Map of the harbour.png" });
await p.setContent(`<style>@page{size:Letter;margin:0}body{margin:0;font:15px/1.6 "Liberation Serif",serif;color:#222}section{height:11in;padding:1in 1.05in;box-sizing:border-box;break-after:page}h1{font:700 40px/1.05 "Liberation Sans",sans-serif;margin:0 0 6px}h2{font:700 17px "Liberation Sans",sans-serif;margin:26px 0 6px}.by{color:#777;margin:0 0 28px}.cols{columns:2;column-gap:30px;text-align:justify}.cols p{margin:0 0 11px}figure{margin:0 0 20px;padding:20px;background:#eef3f4;font:13px/1.5 "Liberation Sans",sans-serif}</style>
<section><h1>How a harbour keeps its books</h1><p class="by">A made-up paper for the sample wall. It exists so that there is a PDF on it.</p><figure>In the hall at Skerry Mouth, three records were kept of each ship: the slate at the harbour office, the ledger in the customs hall, and the memory of whoever was on the pier.</figure><div class="cols"><p>The slate was the quickest of the three and the first to be lost. It was wiped at the start of every month, and nothing in its nature allowed a correction. A name was on it or it was not.</p><p>The ledger was slower. Entries were made in ink, in order, with the hour. A mistake was struck through once so that it could still be read, and the clerk who struck it out put a mark beside it. To remove a page was a matter for the magistrate.</p><p>Memory was consulted last, and usually in the evening. It agreed with neither of the others.</p><p>What interests us is the point at which the three disagree. A ship on the slate and in the ledger has arrived. A ship on the slate alone is expected. A ship in the ledger alone is a mistake, and the hall had a printed form for it.</p><p>In the volumes for one winter there are nineteen such mistakes, all in one hand, all on the same line of the page. The form was not filled in.</p></div><h2>The missing form</h2><div class="cols"><p>We looked for the form in the usual places. Tolliver, who was harbour master at the time, is recorded as saying that it had been needed for something else.</p><p>No further question was put to him. The entry for that conversation gives the hour as nine minutes past four. The clerk's own clock, the only one in the building, had stopped at three.</p></div></section>
<section><h2 style="margin-top:0">Appendix: nineteen entries</h2><div class="cols">${["Marigold", "Second Sister", "Patience", "Good Intent", "Anna Rose", "Kestrel", "Plenty", "Three Brothers", "Halcyon", "Margaret Ann", "Tern", "Obadiah", "Wren", "Fair Morning", "Constance", "Provider", "Lark", "Northern Maid", "Patience"].map((n, i) => `<p>${i + 1}. <i>${n}</i>, salt, ${36 + ((i * 7) % 11)} and a half</p>`).join("")}</div></section>`);
await p.pdf({ path: out + "Research/How a harbour keeps its books.pdf", format: "Letter", printBackground: true });
await b.close();
console.log("sample wall made");
