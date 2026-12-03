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
  projects: {
    get: () => call('cc:projects.get'),
    create: ({ baseVersion, name, folder, deadline }) => call('cc:projects.create', { baseVersion, name, folder, deadline }),
    update: ({ baseVersion, id, patch }) => call('cc:projects.update', { baseVersion, id, patch }),
    remove: ({ baseVersion, id }) => call('cc:projects.delete', { baseVersion, id }),
    ignore: ({ baseVersion, folder }) => call('cc:projects.ignore', { baseVersion, folder }),
    suggestions: () => call('cc:suggestions.get'),
  },
  project: {
    info: (id) => call('cc:project.info', id),
    openFolder: (id) => call('cc:project.openFolder', id),
  },
  docs: {
    read: ({ id, relPath }) => call('cc:docs.read', { id, relPath }),
    open: ({ id, relPath }) => call('cc:docs.open', { id, relPath }),
  },
  pickFolder: (title) => call('cc:dialog.pickFolder', { title }),
  decide: ({ root, dir, decision }) => call('cc:decide', { root, dir, decision }),
  undo: ({ root, dir }) => call('cc:undo', { root, dir }),
  setup: {
    status: () => call('cc:setup.status'),
    choose: () => call('cc:setup.choose'),
  },
});
