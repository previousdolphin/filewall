// The only door between the wall's window and this computer. The window can ask for the things listed in
// main.ts by name, and nothing else.
import { contextBridge, ipcRenderer, webUtils } from "electron";

contextBridge.exposeInMainWorld("wallDesktop", {
  platform: process.platform,
  async call(name: string, ...args: unknown[]) {
    const r = (await ipcRenderer.invoke("wall", name, ...args)) as { value?: unknown; error?: string };
    if (r.error) throw new Error(r.error);
    return r.value;
  },
  on(fn: (e: unknown) => void) {
    const hear = (_: unknown, e: unknown) => fn(e);
    ipcRenderer.on("wall", hear);
    return () => { ipcRenderer.off("wall", hear); };
  },
  pathOf: (file: File) => webUtils.getPathForFile(file),
});
