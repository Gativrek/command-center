// The renderer's only door to the app (SPECS 2.2). CommonJS because sandboxed
// preloads can't be ESM. Exposes window.cc; every call is an IPC invoke whose
// arguments main validates.

const { contextBridge, ipcRenderer } = require('electron');

// Returns main's { ok, value } / { ok: false, error, code } as plain data.
// An Error thrown across contextBridge keeps only its message, so the code
// would be lost; public/cc.js turns failures into errors on the page side.
function call(channel, args) {
  return ipcRenderer.invoke(channel, args);
}

contextBridge.exposeInMainWorld('cc', {
  state: {
    get: () => call('cc:state.get'),
  },
  heatmap: {
    get: () => call('cc:heatmap.get'),
  },
  since: {
    get: () => call('cc:since.get'),
  },
  /** cb(names) runs when config.json or projects.json changes on disk. Returns an unsubscribe. */
  onChanged: (cb) => {
    const listener = (_event, names) => cb(Array.isArray(names) ? names.filter((n) => typeof n === 'string') : []);
    ipcRenderer.on('cc:changed', listener);
    return () => ipcRenderer.removeListener('cc:changed', listener);
  },
  projects: {
    get: () => call('cc:projects.get'),
    create: ({ baseVersion, name, folder, deadline }) => call('cc:projects.create', { baseVersion, name, folder, deadline }),
    update: ({ baseVersion, id, patch }) => call('cc:projects.update', { baseVersion, id, patch }),
    remove: ({ baseVersion, id }) => call('cc:projects.delete', { baseVersion, id }),
    move: ({ baseVersion, id, beforeId }) => call('cc:projects.move', { baseVersion, id, beforeId }),
    ignore: ({ baseVersion, folder }) => call('cc:projects.ignore', { baseVersion, folder }),
    suggestions: () => call('cc:suggestions.get'),
  },
  milestones: {
    add: ({ baseVersion, id, title, start, end, note }) => call('cc:milestones.add', { baseVersion, id, title, start, end, note }),
    update: ({ baseVersion, id, milestoneId, patch }) => call('cc:milestones.update', { baseVersion, id, milestoneId, patch }),
    remove: ({ baseVersion, id, milestoneId }) => call('cc:milestones.delete', { baseVersion, id, milestoneId }),
    setDone: ({ baseVersion, id, milestoneId, done }) => call('cc:milestones.setDone', { baseVersion, id, milestoneId, done }),
  },
  project: {
    info: (id) => call('cc:project.info', id),
    openFolder: (id) => call('cc:project.openFolder', id),
  },
  claude: {
    status: () => call('cc:claude.status'),
    send: ({ text, useCc }) => call('cc:claude.send', { text, useCc }),
    stop: () => call('cc:claude.stop'),
    undo: (turnId) => call('cc:claude.undo', { turnId }),
    reset: () => call('cc:claude.reset'),
  },
  settings: {
    get: () => call('cc:settings.get'),
    save: (patch) => call('cc:settings.save', patch),
    checkClaude: (command) => call('cc:settings.checkClaude', { command }),
  },
  overview: {
    get: () => call('cc:overview.get'),
    workload: ({ start, end }) => call('cc:overview.workload', { start, end }),
    calendar: (month) => call('cc:overview.calendar', { month }),
  },
  roadmap: {
    get: (id) => call('cc:roadmap.get', id),
  },
  docs: {
    read: ({ id, relPath }) => call('cc:docs.read', { id, relPath }),
    open: ({ id, relPath }) => call('cc:docs.open', { id, relPath }),
  },
  art: {
    list: () => call('cc:art.list'),
    openFolder: () => call('cc:art.openFolder'),
  },
  pickFolder: (title) => call('cc:dialog.pickFolder', { title }),
  decide: ({ root, dir, decision }) => call('cc:decide', { root, dir, decision }),
  undo: ({ root, dir }) => call('cc:undo', { root, dir }),
  setup: {
    status: () => call('cc:setup.status'),
    choose: () => call('cc:setup.choose'),
    create: () => call('cc:setup.create'),
  },
});
