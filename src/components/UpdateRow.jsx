import { useEffect, useState } from 'react';
import { checkForUpdate, getUpdateState, newerRelease, updatesAvailable } from '../lib/updates';
import { openExternal } from '../lib/platform';

// Settings › About: whether a newer Ayame is out, with a link to it.
export default function UpdateRow() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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

  return (
    <div className="about-row about-update">
      <span className="about-label">Updates</span>
      <span className="about-value">
        {release ? (
          <button type="button" className="about-link update-available" onClick={() => openExternal(release.url)}>
            Version {release.version} is out
          </button>
        ) : (
          <span>{error || (state.checkedAt ? 'Up to date' : 'Not checked yet')}</span>
        )}
        <button type="button" className="settings-btn update-check-btn" onClick={check} disabled={busy}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </span>
    </div>
  );
}
