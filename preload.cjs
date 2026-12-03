// The renderer's only door to the app (SPECS 2.2). CommonJS because sandboxed
// preloads can't be ESM. Exposes window.cc; every call is an IPC invoke whose
// arguments main validates.

const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, args) {
  const r = await ipcRenderer.invoke(channel, args);
  if (r && r.ok) return r.value;
  // contextBridge copies only an Error's message, so carry the code in it too.
  const err = new Error(r ? r.error : 'No answer from the app.');
  err.code = r ? r.code : 'ERROR';
  throw err;
}

contextBridge.exposeInMainWorld('cc', {
  state: {
    get: () => call('cc:state.get'),
  },
  heatmap: {
    get: () => call('cc:heatmap.get'),
  },
  /** cb() runs when config.json or projects.json changes on disk. Returns an unsubscribe. */
  onChanged: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('cc:changed', listener);
    return () => ipcRenderer.removeListener('cc:changed', listener);
  },
  decide: ({ root, dir, decision }) => call('cc:decide', { root, dir, decision }),
  undo: ({ root, dir }) => call('cc:undo', { root, dir }),
  setup: {
    status: () => call('cc:setup.status'),
    choose: () => call('cc:setup.choose'),
  },
});
