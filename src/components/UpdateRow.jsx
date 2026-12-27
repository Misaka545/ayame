import { useEffect, useState } from 'react';
import { checkForUpdate, getUpdateState, installUpdate, newerRelease, updatesAvailable } from '../lib/updates';
import { isDesktopApp, openExternal } from '../lib/platform';

// Settings › About: whether a newer Ayame is out, and a button that
// downloads and installs it (or the release page, if that fails).
export default function UpdateRow() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null); // percent while downloading

  useEffect(() => {
    if (updatesAvailable()) getUpdateState().then(setState);
  }, []);

  if (!updatesAvailable() || !state) return null;

  const release = newerRelease(state);
  const check = async () => {
    setBusy(true);
    setError('');
    try {
      setState(await checkForUpdate({ force: true }));
    } catch (err) {
      setError(err.busy ? 'GitHub is busy, try later' : "Couldn't reach GitHub");
    } finally {
      setBusy(false);
    }
  };

  const install = async () => {
    setBusy(true);
    setError('');
    setProgress(0);
    try {
      await installUpdate(release.version, setProgress);
    } catch (err) {
      setError(err.needsPermission ? 'Allow installing, then try again' : err.message || "Couldn't update");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const status = progress !== null
    ? progress >= 0 ? `Downloading… ${progress}%` : 'Downloading…'
    : error;

  return (
    <div className="about-row about-update">
      <span className="about-label">Updates</span>
      <span className="about-value">
        {release ? (
          <>
            <span>
              {status || (
                <button type="button" className="about-link update-available" onClick={() => openExternal(release.url)}>
                  Version {release.version} is out
                </button>
              )}
            </span>
            <button type="button" className="settings-btn update-check-btn" onClick={install} disabled={busy}>
              {isDesktopApp() ? 'Update now' : 'Download and install'}
            </button>
          </>
        ) : (
          <>
            <span>{error || (state.checkedAt ? 'Up to date' : 'Not checked yet')}</span>
            <button type="button" className="settings-btn update-check-btn" onClick={check} disabled={busy}>
              {busy ? 'Checking…' : 'Check'}
            </button>
          </>
        )}
      </span>
    </div>
  );
}
