import { useMemo } from 'react';
import { computeStreak, lastActivityByItem } from '../lib/history';
import { PlusIcon } from './icons';
import './ContinueStrip.css';

const MAX_ITEMS = 8;

function progressLabel(item) {
  const unit = item.type === 'anime' || item.type === 'movie' ? 'Ep' : item.type === 'manga' ? 'Ch' : '';
  const total = item.total ? ` / ${item.total}` : '';
  return `${unit ? `${unit} ` : ''}${item.current || 0}${total}`;
}

/**
 * "Continue" row for the dashboard: in-progress entries ordered by most recent
 * activity, each with a quick +1, plus the current daily streak.
 */
export default function ContinueStrip({ items, history, onUpdate, onOpenItem }) {
  const streak = useMemo(() => computeStreak(history), [history]);

  const inProgress = useMemo(() => {
    const lastActivity = lastActivityByItem(history);
    const lastTouched = (i) => lastActivity.get(i.id) || i.updatedAt || '';
    return items
      .filter((i) => i.status === 'watching' && !(i.total && i.current >= i.total))
      .sort((a, b) => lastTouched(b).localeCompare(lastTouched(a)))
      .slice(0, MAX_ITEMS);
  }, [items, history]);

  if (inProgress.length === 0 && streak.count === 0) return null;

  return (
    <section className="continue-strip" aria-label="Continue watching">
      <div className="continue-header">
        <h2 className="continue-title">Continue</h2>
        {streak.count > 0 && (
          <span
            className={`streak-chip ${streak.activeToday ? 'active' : ''}`}
            title={streak.activeToday ? 'You made progress today' : 'Log progress today to keep your streak'}
          >
            🔥 {streak.count}-day streak
          </span>
        )}
      </div>

      {inProgress.length > 0 && (
        <div className="continue-row">
          {inProgress.map((item) => (
            <div key={item.id} className="continue-card">
              <button className="continue-open" onClick={() => onOpenItem(item)} title={`Open ${item.title} in Library`}>
                {item.coverUrl ? (
                  <img src={item.coverUrl} alt="" className="continue-cover" loading="lazy" />
                ) : (
                  <div className="continue-cover continue-cover-empty heading-serif">{item.title.charAt(0).toUpperCase()}</div>
                )}
                <span className="continue-text">
                  <span className="continue-name">{item.title}</span>
                  <span className="continue-progress">{progressLabel(item)}</span>
                </span>
              </button>
              <button
                className="continue-plus"
                onClick={() => onUpdate({ ...item, current: (item.current || 0) + 1 })}
                aria-label={`Add one to ${item.title}`}
              >
                <PlusIcon size={16} strokeWidth={2.5} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
