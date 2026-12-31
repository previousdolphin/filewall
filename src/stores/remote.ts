import { ask } from "../../shared/net.ts";
import type { Send } from "../../shared/s3.ts";

/** Sends a request for a bucket or a server by way of the cloud, which adds the key. */
export const sendBy = (id: string): Send => async (method, name, query, headers, body) => {
  const r = await ask(() => [`/api/storages/${id}`, { method: "POST", headers: { "x-wall-ask": encodeURIComponent(JSON.stringify({ method, name, query, headers })) }, body: body as BodyInit | undefined }], { wait: body ? 300_000 + body.length / 25 : method === "GET" ? 300_000 : 60_000, safe: /^(GET|HEAD|PROPFIND)$/.test(method) });
  const status = Number(r.headers.get("x-wall-status"));
  // An answer from the cloud itself, not from the storage behind it.
  if (!status) throw new Error(r.status === 401 ? "your sign-in has run out" : await r.json().then((j) => (j as { error?: string }).error ?? r.statusText, () => r.statusText));
  return new Response([101, 204, 205, 304].includes(status) || method === "HEAD" ? null : r.body, { status, headers: JSON.parse(decodeURIComponent(r.headers.get("x-wall-was") ?? "%7B%7D")) as Record<string, string> });
};
