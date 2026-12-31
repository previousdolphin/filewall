import { useCallback, useEffect, useRef, useState } from "react";
import { DesktopStore } from "../stores/desktop.ts";
import type { WallInfo } from "../stores/store.ts";
import { OwnStore, ownWalls, type OwnWall } from "../stores/own.ts";
import { SignInNeeded, WebStore } from "../stores/web.ts";
import { onSwitch, useWall, Wall } from "../wall.ts";
import { Bar } from "./bar.tsx";
import { Minimap, Notices, WallMenu } from "./bits.tsx";
import { Board } from "./board.tsx";
import { Chosen, List } from "./list.tsx";
import { Safe } from "./safe.tsx";
import { Panel } from "./panels.tsx";
import { Allow, BringDown, SignIn, Walls, Welcome } from "./screens.tsx";

type At = { is: "loading" } | { is: "welcome" } | { is: "bring" } | { is: "signin" } | { is: "walls"; list: { id: string; name: string }[]; own: OwnWall[] } | { is: "allow"; wall: OwnWall; go: () => void } | { is: "wall"; wall: Wall } | { is: "broken"; text: string };

export function App() {
  const [at, setAt] = useState<At>({ is: "loading" });
  useEffect(() => onSwitch((wall) => setAt({ is: "wall", wall })), []);
  useEffect(() => (window.wallDesktop ? desktop(new DesktopStore(window.wallDesktop), setAt) : web(setAt)), []);
  const desk = window.wallDesktop;
  if (at.is === "wall") return <Room key={at.wall.key} wall={at.wall} />;
  if (at.is === "welcome") return <Welcome desk={desk!} bring={() => setAt({ is: "bring" })} />;
  if (at.is === "bring") return <BringDown desk={desk!} back={() => setAt({ is: "welcome" })} />;
  if (at.is === "signin") return <SignIn done={() => web(setAt)} />;
  if (at.is === "walls") return <Walls list={at.list} own={at.own} />;
  if (at.is === "allow") return <Allow wall={at.wall} go={at.go} />;
  if (at.is === "broken") return <main className="screen"><section><h1>The wall can't open</h1><p>{at.text}</p><button type="button" className="main" onClick={() => location.reload()}>Try again</button></section></main>;
  return <main className="screen" aria-busy="true" />;
}

function desktop(store: DesktopStore, setAt: (a: At) => void): () => void {
  const show = (info: WallInfo | null) => {
    if (!info) { setAt({ is: "welcome" }); return; }
    const wall = new Wall(store, info);
    setAt({ is: "wall", wall });
  };
  const off = store.on((e) => { if (e.type === "wall") show(e.wall); });
  void store.load().then(show);
  return off;
}

function web(setAt: (a: At) => void): () => void {
  let on = true;
  const own = async (w: OwnWall) => { const store = new OwnStore(w), info = await store.load(); if (on) setAt({ is: "wall", wall: new Wall(store, info) }); };
  const go = async () => {
    try {
      if (!(await WebStore.signedIn())) { if (on) setAt({ is: "signin" }); return; }
      const want = location.hash.slice(1), [walls, mine] = await Promise.all([WebStore.walls(), ownWalls()]), w = mine.find((q) => `own:${q.id}` === want);
      if (!on) return;
      if (w) { if (await OwnStore.needsClick(w)) setAt({ is: "allow", wall: w, go: () => void OwnStore.allow(w).then(() => own(w)).catch((e) => setAt({ is: "broken", text: e instanceof Error ? e.message : String(e) })) }); else await own(w); return; }
      const id = walls.find((q) => q.id === want)?.id ?? (want !== "all" && walls.length === 1 && !mine.length ? walls[0]!.id : null);
      if (!id) { setAt({ is: "walls", list: walls, own: mine }); return; }
      if (location.hash.slice(1) !== id) history.replaceState(null, "", `#${id}`);
      const store = new WebStore(id), info = await store.load();
      if (on) setAt({ is: "wall", wall: new Wall(store, info) });
    } catch (e) {
      if (on) setAt(e instanceof SignInNeeded ? { is: "signin" } : { is: "broken", text: e instanceof Error ? e.message : String(e) });
    }
  };
  void go();
  const hop = () => location.reload();
  addEventListener("hashchange", hop);
  return () => { on = false; removeEventListener("hashchange", hop); };
}

function Room({ wall }: { wall: Wall }) {
  useWall(wall);
  const [slot, setSlot] = useState<HTMLElement | null>(null), [over, setOver] = useState(false), picker = useRef<HTMLInputElement>(null);
  const add = useCallback(() => picker.current?.click(), []);
  useEffect(() => { wall.bump(); }, [wall]);
  useEffect(() => { document.title = wall.name ? `${wall.name} – FileWall` : "FileWall"; wall.arrive(); }, [wall]);
  useEffect(() => wall.store.on((e) => {
    if (e.type === "vanished") wall.say(`${e.ids.length.toLocaleString()} files from ${wall.parts.get(e.part)?.name ?? "the folder"} aren’t there any more. They were deleted, they aren’t shared with you now, or a drive is unplugged. They stay on your wall until you say so.`, "warn", { label: "Take them off", run: () => wall.store.confirmVanished?.(e.part) });
    if (e.type === "apart") {
      const some = (list: string[]) => (list.length > 1 ? `${list[0]} and ${(list.length - 1).toLocaleString()} more` : list[0]!), { names, lost, none, cloud } = e, many = names.length > 1;
      const back = () => { wall.store.apart?.bringBack(e.part, e.ids).then((gone) => wall.say(gone.length ? `${some(gone)} ${gone.length > 1 ? "aren’t" : "isn’t"} in the cloud any more.` : `${some(names)} ${many ? "are" : "is"} back.`, gone.length ? "warn" : "calm"), (x) => wall.say(`That didn’t work: ${(x instanceof Error ? x.message : String(x)).replace(/\.$/, "")}.`, "warn", { label: "Try again", run: back })); };
      if (lost.length) wall.say(`${some(lost)} ${lost.length > 1 ? "were" : "was"} deleted on this computer, and the cloud never got ${lost.length > 1 ? "their" : "its"} last changes. Look in the trash of this computer.`, "warn");
      if (none.length) wall.say(`${some(none)} ${none.length > 1 ? "were" : "was"} deleted on this computer, and the cloud doesn’t have ${none.length > 1 ? "them" : "it"}. Look in the trash of this computer.`, "warn");
      if (names.length) wall.say(`${some(names)} ${many ? "aren’t" : "isn’t"} on this computer any more. ${cloud === "sure" ? `The cloud keeps ${many ? "them" : "it"}.` : `The cloud had ${many ? "them" : "it"} when the two were last in step.`}`, "calm", cloud === "off" ? undefined : { label: many ? "Bring them back" : "Bring it back", run: back });
    }
    if (e.type === "command") wall.command(e.name, add);
  }), [wall, add]);
  // Others have arranged this storage before. Only the person here knows whether one of them is theirs.
  const asks = [...wall.parts.values()].find((p) => p.people?.length)?.id;
  useEffect(() => { if (asks && !wall.panel && !wall.open) { wall.panel = { kind: "people", part: asks }; wall.bump(); } }, [wall, asks]);
  useEffect(() => {
    // Leaving for another tab or app is a good moment to have everything saved.
    const away = () => { if (document.hidden) void wall.flush(); }, warn = (e: BeforeUnloadEvent) => { if (wall.saving !== "saved" && wall.store.kind === "web") { void wall.flush(); e.preventDefault(); } };
    document.addEventListener("visibilitychange", away); addEventListener("beforeunload", warn);
    return () => { document.removeEventListener("visibilitychange", away); removeEventListener("beforeunload", warn); };
  }, [wall]);

  const bring = async (list: { path: string; file: File }[], at: { x: number; y: number } | null) => {
    // A few at a time, so that a folder of films doesn't have to fit in memory all at once.
    const lost: string[] = [];
    for (let i = 0; i < list.length;) {
      const files: { path: string; bytes: Uint8Array; at: number }[] = [];
      for (let size = 0; i < list.length && files.length < 40 && size < 60e6; i++) { const { path, file } = list[i]!; try { files.push({ path, bytes: new Uint8Array(await file.arrayBuffer()), at: file.lastModified }); size += file.size; } catch { lost.push(file.name); } }
      if (list.length > 80) wall.say(`Adding ${list.length.toLocaleString()} files. They go up a few at a time.`);
      await wall.add(files, list.length > 40 ? null : at);
    }
    if (lost.length) wall.say(`${lost.length === 1 ? `${lost[0]} couldn't be read, so it wasn't added.` : `${lost.length.toLocaleString()} files couldn't be read, so they weren't added: ${lost.slice(0, 3).join(", ")}${lost.length > 3 ? " and others" : ""}.`}`, "warn");
  };
  const drop = async (e: React.DragEvent) => {
    e.preventDefault(); setOver(false);
    const at = wall.camera.toWorld(e.clientX, e.clientY), entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry()).filter((q) => q !== null), out: { path: string; file: File }[] = [], most = 5000;
    let left = 0;
    const walk = async (q: FileSystemEntry): Promise<void> => {
      if (q.name.startsWith(".")) return;
      if (q.isFile && out.length >= most) { left++; return; }
      if (q.isFile) out.push({ path: q.fullPath.replace(/^\//, ""), file: await new Promise<File>((ok, no) => (q as FileSystemFileEntry).file(ok, no)) });
      else { const r = (q as FileSystemDirectoryEntry).createReader(); for (;;) { const some = await new Promise<FileSystemEntry[]>((ok, no) => r.readEntries(ok, no)); if (!some.length) break; for (const s of some) await walk(s); } }
    };
    try { for (const q of entries) await walk(q); } catch (e) { wall.say(`Part of that couldn't be read: ${e instanceof Error ? e.message : e}`, "warn"); }
    if (left) wall.say(`That was more than ${most.toLocaleString()} files. The first ${most.toLocaleString()} are being added, ${left.toLocaleString()} are not. For a large folder, open it as storage instead.`, "warn");
    if (out.length) await bring(out, out.some((f) => f.path.includes("/")) ? null : at);
  };
  const files = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  return (
    <div className={`room${over ? " over" : ""}${wall.listing ? " listing" : ""}${wall.sel.size > 1 && wall.chosen().length > 1 && !wall.open && !wall.reading ? " choosing" : ""}`} onDragOver={(e) => { if (files(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setOver(true); } }} onDragLeave={(e) => { if (!e.relatedTarget) setOver(false); }} onDrop={(e) => { if (files(e)) void drop(e); }}>
      <Board wall={wall} bar={slot} />
      {wall.listing && <Safe what="The list" close={() => wall.turnList(false)}><List wall={wall} /></Safe>}
      <Bar wall={wall} slot={setSlot} add={add} />
      {!wall.docs.size && <Empty wall={wall} add={add} />}
      <Minimap wall={wall} />
      <Safe what="The selection" close={() => { wall.sel = new Set(); }}><Chosen wall={wall} /></Safe>
      <Notices wall={wall} />
      <Safe what="This panel" close={() => { wall.panel = null; wall.bump(); }}><Panel wall={wall} /></Safe>
      <WallMenu wall={wall} add={add} />
      <input ref={picker} type="file" multiple hidden onChange={(e) => { const list = [...(e.target.files ?? [])].map((file) => ({ path: file.name, file })); e.target.value = ""; if (list.length) void bring(list, null); }} />
    </div>
  );
}

function Empty({ wall, add }: { wall: Wall; add: () => void }) {
  const parts = [...wall.parts.values()], busy = parts.find((p) => p.state === "looking"), out = parts.find((p) => p.state === "away" || p.state === "shut");
  if (busy) return <div className="empty"><h1>Looking through {busy.name}</h1><p>{busy.found ? `${busy.found.toLocaleString()} files so far. ` : ""}Everything goes up by itself in a moment.</p></div>;
  if (out) return <div className="empty"><h1>{out.name} can't be opened right now</h1><p>{out.why ? `${out.why[0]!.toUpperCase()}${out.why.slice(1)}. ` : ""}The wall comes back as soon as it is there again.</p><div className="row" data-ui><button type="button" className="main" onClick={() => { wall.panel = { kind: "storage" }; wall.bump(); }}>Look at the storage</button></div></div>;
  return (
    <div className="empty">
      <h1>Nothing on this wall yet</h1>
      <p>Drop Word documents, PDFs, Markdown, text, web pages or pictures anywhere here.</p>
      <div className="row" data-ui><button type="button" className="main" onClick={() => void wall.newDocument()}>New document</button><button type="button" onClick={add}>Add files</button></div>
    </div>
  );
}
