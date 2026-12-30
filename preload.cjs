const { contextBridge, ipcRenderer } = require('electron');

// Only these channels are reachable from the web content.
// Add a channel here AND register its handler in electron.cjs.
const INVOKE = new Set([
  'library:list', 'library:add', 'library:remove', 'library:rescan',
  'files:list', 'files:get-thumbnail', 'files:get-preview', 'files:count', 'files:facets', 'files:set-date', 'files:rotate', 'retouch:open', 'retouch:preview', 'retouch:save', 'retouch:revert', 'files:update-metadata', 'files:bulk-update',
  'files:export', 'files:copy-to', 'files:rename-batch', 'files:rename-plan', 'files:rename-apply', 'files:rename-undo', 'files:rename-history', 'acts:add-files', 'files:pdf-data', 'documents:pdf-data', 'documents:preview', 'files:store-pdf-thumb', 'acts:counts', 'acts:get', 'acts:known', 'acts:set-aside', 'acts:remove', 'acts:save',
  'persons:list', 'persons:create', 'persons:rename', 'persons:delete', 'persons:update-gender',
  'tags:list', 'tags:rename', 'tags:delete',
  'valbums:list', 'valbums:create', 'valbums:rename', 'valbums:delete', 'valbums:update', 'valbums:preview', 'valbums:ideas', 'valbums:idea-dismiss', 'valbums:ideas-restore', 'files:index',
  'valbums:add-files', 'valbums:remove-files', 'valbums:get-files',
  'db:stats', 'app:open-support', 'select-files-for-import',
  'pg:persons:list', 'pg:persons:create',
  'pg:life-events:list', 'pg:life-events:create',
  'pg:media:list-with-links', 'pg:media:link-person',
  'pg:suggestions:list-pending', 'pg:suggestions:create',
  'pg:suggestions:accept', 'pg:suggestions:reject',
  'genealogy:status', 'genealogy:compare', 'genealogy:facts', 'genealogy:context', 'genealogy:fact-save', 'genealogy:fact-event', 'genealogy:proofs', 'genealogy:portraits', 'genealogy:issue-help', 'genealogy:replace-parent', 'genealogy:review', 'genealogy:review-counts', 'genealogy:review-clear', 'ai:status', 'ai:configure', 'ai:set-key', 'ai:clear-key', 'ai:consent', 'ai:reset-usage', 'ai:open-page', 'ai:test', 'ai:read-act', 'places:index', 'places:suggest', 'places:people', 'documents:list', 'documents:counts', 'documents:add', 'documents:open', 'documents:thumb', 'documents:remove', 'genealogy:record-act', 'genealogy:bulk-add', 'genealogy:search-people', 'privacy:status', 'group:preview', 'group:save', 'reports:generate', 'book:generate', 'book:album-sources', 'book:album-prepare', 'book:album-chapters', 'book:album-generate', 'book:generations-prepare', 'book:generations-generate', 'book:life-prepare', 'book:life-generate', 'archives:person', 'archives:tree', 'archives:open', 'search:links', 'search:open', 'genealogy:event-people', 'genealogy:event-person-add', 'genealogy:event-person-remove', 'genealogy:custom-list', 'genealogy:custom-save', 'genealogy:custom-delete', 'research:list', 'research:add', 'research:update', 'research:delete', 'genealogy:research-targets', 'genealogy:find-replace', 'dates:describe', 'dates:convert', 'genealogy:family-sheets', 'sources:list', 'sources:save', 'sources:delete', 'citations:list', 'citations:counts', 'citations:add', 'citations:update', 'citations:delete', 'files:people-info', 'genealogy:person-timeline', 'genealogy:event-info', 'genealogy:event-counts', 'genealogy:event-link-files', 'genealogy:event-unlink-file', 'home:todo', 'genealogy:check', 'genealogy:duplicates', 'genealogy:merge', 'genealogy:import-matches', 'genealogy:relatives', 'genealogy:life-timeline', 'history:list', 'ai:tree-chat', 'genealogy:life-map', 'places:geocode', 'places:set-coords', 'genealogy:kinship', 'genealogy:hidden-links', 'genealogy:implexe', 'genealogy:gedcom-preview', 'backup:status', 'backup:set-enabled', 'backup:run', 'backup:choose-folder', 'backup:clear-folder', 'history:undo', 'history:undo-from', 'genealogy:record-census', 'genealogy:lookalikes', 'genealogy:folder-counts', 'genealogy:merge-many', 'genealogy:birthdays', 'genealogy:add-relative', 'genealogy:import-legacy', 'genealogy:load', 'genealogy:add-relationship', 'genealogy:remove-relationship', 'genealogy:reverse-relationship', 'genealogy:sibling-candidates', 'genealogy:apply-parent',
  'genealogy:rename-person', 'genealogy:update-person', 'genealogy:detach-person', 'genealogy:delete-person',
  'genealogy:set-root', 'genealogy:export', 'chart:preview', 'chart:generate', 'genealogy:import-gedcom', 'genealogy:gedcom-media-folder',
  'genealogy:names-list', 'genealogy:name-add', 'genealogy:name-remove',
  'genealogy:events-list', 'genealogy:event-save', 'genealogy:event-delete',
  'genealogy:unions-list', 'genealogy:union-update',
  'xmp:get-settings', 'xmp:set-settings', 'xmp:write-all', 'xmp:read-all',
  'files:hash-status', 'files:hash-start', 'files:duplicates',
  'faces:state', 'faces:evolution', 'faces:evolution-frame', 'files:save-blob', 'faces:set-settings', 'faces:choose-models-dir', 'faces:scan-start', 'faces:scan-stop',
  'faces:retry-errors', 'faces:clusters', 'faces:cluster-faces', 'faces:name-cluster', 'faces:assign',
  'faces:unassign', 'faces:ignore', 'faces:suggestions', 'faces:review', 'faces:accept-above',
  'faces:people', 'faces:person-faces', 'faces:for-file', 'faces:delete-all',
  'app:get-language', 'app:set-language', 'app:get-update-settings', 'app:set-update-settings', 'app:check-update',
  'geneart:status', 'geneart:set-base-url', 'geneart:pair-start', 'geneart:pair-poll', 'geneart:disconnect',
  'geneart:preview', 'geneart:send', 'geneart:open', 'geneart:models', 'geneart:shop-preview', 'geneart:shop-url', 'geneart:projects', 'geneart:delete-project', 'geneart:orders',
]);
const LISTEN = new Set(['scan:progress', 'menu:add-library', 'hash:progress', 'xmp:progress', 'faces:progress', 'geneart:progress', 'places:geocode-progress', 'gedcom:progress']);

const deny = (channel) => new Error(`Canal IPC non autorisé : ${String(channel)}`);

const langArg = process.argv.find((a) => a.startsWith('--pw-lang='));

contextBridge.exposeInMainWorld('electronAPI', {
  lang: langArg ? langArg.slice(10) : 'fr',
  invoke: (channel, ...args) =>
    INVOKE.has(channel) ? ipcRenderer.invoke(channel, ...args) : Promise.reject(deny(channel)),

  // Returns an unsubscribe function.
  on: (channel, callback) => {
    if (!LISTEN.has(channel)) throw deny(channel);
    const listener = (event, ...args) => callback(event, ...args);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  removeAllListeners: (channel) => {
    if (!LISTEN.has(channel)) throw deny(channel);
    ipcRenderer.removeAllListeners(channel);
  },
});
