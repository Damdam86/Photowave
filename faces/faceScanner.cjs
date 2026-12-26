// Analyse en arrière-plan de toutes les photos non encore traitées.
// Le chargement d'image, la création des vignettes et le moteur sont injectés (testable sans Electron).
const yieldToUi = () => new Promise((resolve) => setImmediate(resolve));

function createFaceScanner({ store, getEngine, loadImage, encodeThumb, onProgress = () => {} }) {
  let running = false, stopRequested = false;
  const state = { running: false, processed: 0, total: 0, faces: 0, errors: 0, current: null, error: null };

  const publish = (extra = {}) => onProgress({ ...state, ...extra });

  async function run() {
    if (running) return { alreadyRunning: true };
    running = true; stopRequested = false;
    Object.assign(state, { running: true, processed: 0, total: store.pendingCount(), faces: 0, errors: 0, current: null, error: null });
    publish();
    try {
      const engine = await getEngine();
      for (;;) {
        if (stopRequested) break;
        const batch = store.pendingFiles(20);
        if (!batch.length) break;
        for (const file of batch) {
          if (stopRequested) break;
          state.current = file.name;
          try {
            const img = await loadImage(file);
            if (!img) { store.markScanned(file.id, 'error:illisible'); state.errors++; }
            else {
              const found = await engine.analyze(img);
              state.faces += store.saveFaces(file.id, found.map((f) => ({ ...f, thumb: encodeThumb(img, f.box) })));
            }
          } catch (err) {
            store.markScanned(file.id, `error:${String(err.message).slice(0, 80)}`);
            state.errors++;
          }
          state.processed++;
          if (state.processed % 5 === 0) publish();
          await yieldToUi();
        }
      }
      // Les nouveaux visages sont comparés aux personnes déjà identifiées, puis regroupés.
      await store.recomputeSuggestions();
      store.rebuildClusters();
    } catch (err) {
      state.error = err.message;
    } finally {
      running = false; state.running = false; state.current = null;
      publish({ done: true });
    }
    return { processed: state.processed, faces: state.faces, errors: state.errors, error: state.error, stopped: stopRequested };
  }

  return { run, stop: () => { stopRequested = true; }, isRunning: () => running, status: () => ({ ...state }) };
}

module.exports = createFaceScanner;
