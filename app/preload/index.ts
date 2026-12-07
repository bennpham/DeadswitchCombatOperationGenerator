// Exposes the IPC calls to the window as window.api (sandboxed: only contextBridge and ipcRenderer).

import { contextBridge, ipcRenderer } from "electron";
import type { RendererApi } from "../shared/ipc";

const api: RendererApi = {
  init: () => ipcRenderer.invoke("app:init"),
  pickGameFolder: () => ipcRenderer.invoke("game:pick"),
  loadMap: (id) => ipcRenderer.invoke("map:load", id),
  saveFile: (req) => ipcRenderer.invoke("file:save", req),
  showInFolder: (path) => ipcRenderer.invoke("file:show", path),
};

contextBridge.exposeInMainWorld("api", api);
