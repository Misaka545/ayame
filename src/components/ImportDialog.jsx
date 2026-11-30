import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import WindowFrame from './WindowFrame';
import { lockScroll } from '../lib/smoothScroll';
import { fetchAniListUserLists, fetchMediaByMalIds } from '../lib/anilist';
import { enrichWithAniList, fromAniListEntries, parseMalXml, planImport, readMaybeGzipped } from '../lib/importers';
import './ImportDialog.css';

const SOURCES = {
  mal: {
    title: 'Import from MyAnimeList',
    help: 'On MyAnimeList open Profile → Export Lists (or myanimelist.net/panel.php?go=export), export your anime and/or manga list, then choose the downloaded .xml.gz file here. Import each list separately.',
  },
  anilist: {
    title: 'Import from AniList',
    help: 'Enter your AniList username. Your anime and manga lists must be public (AniList → Settings → Lists).',
  },
};

/**
 * Two-step import: pick a source (file / username) → preview what will
 * change → write. Nothing is saved until "Import" is pressed.
 */
export default function ImportDialog({ source, onClose, existingItems, importItems, onDone }) {
  const [step, setStep] = useState('choose'); // choose | loading | preview | saving
  const [file, setFile] = useState(null);
  const [userName, setUserName] = useState('');
  const [fetchCovers, setFetchCovers] = useState(true);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState(null);
  const [candidates, setCandidates] = useState(null);
  const [mode, setMode] = useState('update');
  const abortRef = useRef(null);
  const config = SOURCES[source];

  useEffect(() => lockScroll(), []);
  // Stop any in-flight AniList requests if the dialog closes
  useEffect(() => () => abortRef.current?.abort(), []);

  const plan = useMemo(
    () => (candidates ? planImport(existingItems, candidates, mode) : null),
    [candidates, existingItems, mode]
  );

  const load = async () => {
    setError(null);
    setStep('loading');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let list;
      if (source === 'mal') {
        setProgress('Reading file…');
        list = parseMalXml(await readMaybeGzipped(file));
        if (list.length === 0) throw new Error('The file has no list entries.');
        if (fetchCovers) {
          for (const mediaType of ['ANIME', 'MANGA']) {
            const ofType = list.filter((c) => c.mediaType === mediaType);
            if (!ofType.length) continue;
            const found = await fetchMediaByMalIds(ofType.map((c) => c.malId), mediaType, {
              signal: controller.signal,
              onProgress: (done, total) => setProgress(`Matching with AniList… ${done}/${total}`),
            });
            list = list.map((c) => (c.mediaType === mediaType ? enrichWithAniList(c, found.get(c.malId)) : c));
          }
        }
      } else {
        setProgress('Fetching lists from AniList…');
        list = fromAniListEntries(await fetchAniListUserLists(userName, { signal: controller.signal }));
        if (list.length === 0) throw new Error('That user has no public list entries.');
      }
      setCandidates(list);
      setStep('preview');
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error('Import failed:', err);
      setError(err.message || 'Something went wrong while reading the list.');
      setStep('choose');
    }
  };

  const save = async () => {
    setStep('saving');
    try {
      await importItems(plan.toWrite);
      onDone({ added: plan.added.length, updated: plan.updated.length, skipped: plan.skipped.length });
    } catch (err) {
      console.error('Import save failed:', err);
      setError('Could not save the imported entries. Nothing was changed.');
      setStep('preview');
    }
  };

  const canLoad = source === 'mal' ? !!file : userName.trim().length > 1;
  const busy = step === 'loading' || step === 'saving';

  return createPortal(
    <div className="modal-overlay" onClick={busy ? undefined : onClose}>
      <div className="modal-content fade-in import-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '520px' }}>
        <WindowFrame title={config.title}>
          {(step === 'choose' || step === 'loading') && (
            <form
              className="elegant-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (canLoad && !busy) load();
              }}
            >
              <p className="import-help">{config.help}</p>

              {source === 'mal' ? (
                <>
                  <label className={`import-file ${file ? 'has-file' : ''}`}>
                    <input
                      type="file"
                      accept=".xml,.gz,application/xml,text/xml,application/gzip"
                      onChange={(e) => setFile(e.target.files[0] || null)}
                      disabled={busy}
                    />
                    <span>{file ? file.name : 'Choose MyAnimeList export…'}</span>
                  </label>
                  <label className="import-check">
                    <input type="checkbox" checked={fetchCovers} onChange={(e) => setFetchCovers(e.target.checked)} disabled={busy} />
                    <span>Get covers, English titles and genres from AniList <em>(sends the list's MAL ids to AniList)</em></span>
                  </label>
                </>
              ) : (
                <div className="form-group">
                  <label className="elegant-label" htmlFor="anilist-username">AniList username</label>
                  <input
                    id="anilist-username"
                    className="elegant-input"
                    value={userName}
                    onChange={(e) => setUserName(e.target.value)}
                    placeholder="your-username"
                    autoComplete="off"
                    autoFocus
                    disabled={busy}
                  />
                </div>
              )}

              {error && <p className="import-error" role="alert">{error}</p>}
              {step === 'loading' && <p className="import-progress" aria-live="polite">{progress}</p>}

              <div className="form-actions">
                <button type="button" className="elegant-cancel-btn" onClick={onClose}>Cancel</button>
                <button type="submit" className="elegant-submit-btn" disabled={!canLoad || busy}>
                  {step === 'loading' ? 'Loading…' : 'Continue'}
                </button>
              </div>
            </form>
          )}

          {(step === 'preview' || step === 'saving') && plan && (
            <div className="elegant-form">
              <div className="import-summary">
                <div><strong>{candidates.length}</strong><span>found</span></div>
                <div><strong>{plan.added.length}</strong><span>new</span></div>
                <div>
                  <strong>{mode === 'update' ? plan.updated.length : plan.skipped.length}</strong>
                  <span>already in library</span>
                </div>
              </div>

              {(plan.updated.length > 0 || plan.skipped.length > 0) && (
                <fieldset className="import-mode">
                  <legend className="elegant-label">Entries you already have</legend>
                  <label className="import-check">
                    <input type="radio" name="import-mode" checked={mode === 'update'} onChange={() => setMode('update')} />
                    <span>Update progress, status and rating <em>(your notes and tags are kept)</em></span>
                  </label>
                  <label className="import-check">
                    <input type="radio" name="import-mode" checked={mode === 'skip'} onChange={() => setMode('skip')} />
                    <span>Leave them unchanged</span>
                  </label>
                </fieldset>
              )}

              {plan.added.length > 0 && (
                <div>
                  <span className="elegant-label">New entries</span>
                  <ul className="import-preview">
                    {plan.added.slice(0, 6).map((item) => (
                      <li key={item.id}>
                        {item.coverUrl ? <img src={item.coverUrl} alt="" loading="lazy" /> : <span className="import-cover-empty" />}
                        <span className="import-preview-title">{item.title}</span>
                        <span className="import-preview-meta">{item.current}{item.total ? ` / ${item.total}` : ''}</span>
                      </li>
                    ))}
                  </ul>
                  {plan.added.length > 6 && <p className="import-more">and {plan.added.length - 6} more</p>}
                </div>
              )}

              {error && <p className="import-error" role="alert">{error}</p>}

              <div className="form-actions">
                <button type="button" className="elegant-cancel-btn" onClick={() => setStep('choose')} disabled={step === 'saving'}>Back</button>
                <button type="button" className="elegant-submit-btn" onClick={save} disabled={plan.toWrite.length === 0 || step === 'saving'}>
                  {step === 'saving' ? 'Importing…' : plan.toWrite.length ? `Import ${plan.toWrite.length}` : 'Nothing to import'}
                </button>
              </div>
            </div>
          )}
        </WindowFrame>
      </div>
    </div>,
    document.body
  );
}
