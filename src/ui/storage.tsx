// Bringing in the places where people keep their files, and seeing how each of them is doing.
import { useEffect, useMemo, useState } from "react";
import { onlineOf } from "../../shared/paths.ts";
import type { Part, PickSpot, StorageDesk } from "../stores/store.ts";
import type { Wall } from "../wall.ts";
import { Icon } from "./icons.tsx";

export interface Recent { id: string; name: string; where: string; there: boolean }

const SERVICES = {
  r2: { name: "Cloudflare R2", address: "Account ID or address", hint: "https://….r2.cloudflarestorage.com" },
  s3: { name: "Amazon S3", address: "Region", hint: "us-east-1" },
  b2: { name: "Backblaze B2", address: "Endpoint", hint: "s3.us-west-004.backblazeb2.com" },
  other: { name: "Something else that speaks S3", address: "Address", hint: "https://minio.example.com" },
} as const;

/** Every way to bring files in. */
export function AddStorage({ desk, done }: { desk: StorageDesk; done?: () => void }) {
  const [spots, setSpots] = useState<PickSpot[] | null>(null), [form, setForm] = useState<"bucket" | "server" | null>(null), [wrong, setWrong] = useState(""), [busy, setBusy] = useState(""), [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { void desk.spots().then(setSpots, () => setSpots([])); }, [desk]);
  const go = async (what: string, call: Promise<unknown>) => { setBusy(what); setWrong(""); try { const r = (await call) as { error?: string } | undefined; if (r?.error) setWrong(r.error); else done?.(); } catch (e) { setWrong(e instanceof Error ? e.message : String(e)); } setBusy(""); };
  if (form) return <Connect kind={form} back={() => { setForm(null); setWrong(""); }} wrong={wrong} busy={!!busy} send={(f) => void go(form, desk.connect(form, f))} />;
  const row = (key: string, name: string, note: string, run: () => void) => <li key={key}><button type="button" disabled={!!busy} onClick={run}><b>{name}</b><small>{busy === key ? "Opening" : note}</small></button></li>;
  const tick = (path: string) => setTicked((t) => { const n = new Set(t); if (!n.delete(path)) n.add(path); return n; }), many = desk.openMany && (spots?.length ?? 0) > 1 ? desk.openMany : null;
  return (
    <>
      {many && spots && (
        <>
          <ul className="ticks">{spots.map((s) => <li key={s.path}><label><input type="checkbox" checked={ticked.has(s.path)} disabled={!!busy} onChange={() => tick(s.path)} /><span><b>{s.name}</b><small>{s.note}</small></span></label></li>)}</ul>
          <button type="button" className="main" disabled={!ticked.size || !!busy} onClick={() => void go("many", many(spots.filter((s) => ticked.has(s.path))))}>{busy === "many" ? "Opening" : ticked.size > 1 ? `Put these ${ticked.size} on one wall` : ticked.size ? "Put it on a wall" : "Tick what goes on the wall"}</button>
          <h2>Or somewhere else</h2>
        </>
      )}
      <ul className="recent places">
        {!many && spots?.map((s) => row(s.path, s.name, s.note, () => void go(s.path, desk.openSpot(s.path, s.name))))}
        {desk.picks && row("folder", spots?.length && !many ? "Another folder" : "A folder", window.wallDesktop ? "Any folder, drive or network share" : "On this computer", () => void go("folder", desk.chooseFolder()))}
        {row("bucket", "A bucket", "Amazon S3, Cloudflare R2, Backblaze B2", () => setForm("bucket"))}
        {row("server", "A server", "Nextcloud, Synology, anything with WebDAV", () => setForm("server"))}
      </ul>
      {!desk.picks && <p className="fine">To open a folder on this computer, use Chrome or Edge, or the desktop app.</p>}
      {wrong && <p className="wrong" role="alert">{wrong}</p>}
    </>
  );
}

function Connect({ kind, back, wrong, busy, send }: { kind: "bucket" | "server"; back: () => void; wrong: string; busy: boolean; send: (f: Record<string, string>) => void }) {
  const [service, setService] = useState<keyof typeof SERVICES>("r2"), s = SERVICES[service];
  const field = (name: string, label: string, o: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label>{label}<input name={name} autoCapitalize="off" autoComplete="off" spellCheck={false} required {...o} /></label>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v)]))); }}>
      <button type="button" className="back" onClick={back}><Icon name="left" />Back</button>
      {kind === "bucket" ? (
        <>
          <label>Service<select value={service} onChange={(e) => setService(e.target.value as keyof typeof SERVICES)}>{Object.entries(SERVICES).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select></label>
          {field("address", s.address, { placeholder: s.hint })}
          {field("bucket", "Bucket, or bucket and folder", { placeholder: "documents" })}
          {field("id", "Access key ID")}
          {field("secret", "Secret access key", { type: "password" })}
          {service === "other" && field("region", "Region, if it has one", { required: false })}
        </>
      ) : (
        <>
          {field("address", "Address", { placeholder: "cloud.example.com", autoFocus: true })}
          {field("user", "User name")}
          {field("password", "Password", { type: "password" })}
          <p className="fine">With Nextcloud, make an app password for the wall under Settings, Security.</p>
        </>
      )}
      {field("name", "What to call it here", { required: false, placeholder: "Optional" })}
      {wrong && <p className="wrong" role="alert">{wrong}</p>}
      <button type="submit" className="main" disabled={busy}>{busy ? "Connecting" : "Connect"}</button>
      <p className="fine">{window.wallDesktop ? "The key is locked with this computer's keychain. Without one, as on some Linux computers, it is only kept until you quit. The wall talks to your storage directly, with nobody in between." : "The key is locked in your own cloud and isn't kept in this browser. Your files stay where they are. Those up to 8 MB are read in the background for Find, and this browser keeps their words and pictures of their pages."}</p>
    </form>
  );
}

const count = (n: number, what: string) => `${n.toLocaleString()} ${what}${n === 1 ? "" : "s"}`;
function stateOf(p: Part): string {
  if (p.state === "looking" && !p.count) return p.found ? `Looking through it: ${count(p.found, "file")} so far` : "Looking through it";
  if (p.state === "shut") return `Not on the wall right now: ${p.why}`;
  if (p.state === "away") return `Can't be reached right now${p.why ? `: ${p.why}` : ""}. ${count(p.count, "file")} from last time.`;
  const [done, all] = p.read;
  return `${count(p.count, "file")}${p.full ? ", and there are more than fit on a wall" : ""}${p.distant ? `, ${p.distant.toLocaleString()} of them still in the cloud` : ""}${all && done < all ? `, ${done.toLocaleString()} of ${all.toLocaleString()} read for Find` : ""}`;
}
/** Everything is meant to be on the wall, so it says what isn't. */
const closed = (blind: string[]) => `${blind.length === 1 ? "One folder isn’t" : `${blind.length} folders aren’t`} open to you: ${blind.slice(0, 4).join(", ")}${blind.length > 4 ? ` and ${blind.length - 4} more` : ""}.`;

export function StoragePanel({ wall }: { wall: Wall }) {
  const { desk } = wall.store, [adding, setAdding] = useState(false), [sure, setSure] = useState("");
  const google = useMemo(() => {
  const google = new Map<string, number>();
  for (const d of wall.docs.values()) if (/^Google (Doc|Sheet|Slides)$/.test(onlineOf(d.path))) google.set(d.part ?? "", (google.get(d.part ?? "") ?? 0) + 1);
  return google; }, [wall, wall.l.rev, wall.docs.size]);
  return (
    <>
      <p>Everything in these places is on this wall. The files stay where they are.</p>
      <ul className="storages">
        {[...wall.parts.values()].map((p) => (
          <li key={p.id}>
            <button type="button" className="plain" title="Show it on the wall" onClick={() => { const r = wall.around((d) => (d.part ?? "") === p.id); if (r) wall.zoomTo(r); }}><b>{p.name}</b><small>{p.where}</small></button>
            <p className={`state ${p.state === "looking" ? "busy" : p.state === "away" || p.state === "shut" ? "offline" : "ok"}`}><i />{stateOf(p)}</p>
            {!!p.blind?.length && <p className="fine">{closed(p.blind)}</p>}
            {p.shutOut && <p className="fine">You can look at this storage but not add anything to it, so the way it hangs is only remembered on this computer.{/Google ?Drive/i.test(p.where) ? " Google Drive lets contributors of a shared drive only read on a computer, even if they can add files in the browser." : ""}</p>}
            {!!p.apart && <button type="button" className="link" onClick={() => { wall.panel = { kind: "sync" }; wall.bump(); }}>{count(p.apart, "file")} in the cloud and not here</button>}
            {!!p.people?.length && <button type="button" className="link" onClick={() => { wall.panel = { kind: "people", part: p.id }; wall.bump(); }}>Others have arranged this. Is one of them you?</button>}
            {!!google.get(p.id) && <p className="fine">{count(google.get(p.id)!, "Google document")} in here {google.get(p.id) === 1 ? "is" : "are"} only a link, because Google keeps the text itself. To have the pages on the wall, open Google Drive in the browser, download the folder, and add what you get. Google turns everything into Word, Excel and PowerPoint files on the way.</p>}
            {desk?.drop && (sure === p.id
              ? <>{!!p.apart && <p className="fine">{count(p.apart, "file")} in its cloud {p.apart === 1 ? "isn’t" : "aren’t"} on this computer. {p.apart === 1 ? "It stays" : "They stay"} there.</p>}<div className="row"><button type="button" onClick={() => { setSure(""); void desk.drop?.(p.id); }}>Take it off this wall</button><button type="button" onClick={() => setSure("")}>Keep it</button></div></>
              : <p className="links">{desk.show && p.kind === "folder" && p.state !== "shut" && <button type="button" className="link" onClick={() => desk.show!(p.id)}>Show the folder</button>}<button type="button" className="link" onClick={() => setSure(p.id)}>Take off</button></p>)}
          </li>
        ))}
      </ul>
      {desk && (adding ? <><h3>Add storage</h3><AddStorage desk={desk} done={() => setAdding(false)} /></> : <div className="row"><button type="button" className="main" onClick={() => setAdding(true)}>Add storage</button></div>)}
    </>
  );
}
