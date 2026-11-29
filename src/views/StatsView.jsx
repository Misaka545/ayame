import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  STATUS_ORDER, TYPE_ORDER, summarize, countBy, ratingDistribution,
  completionsByMonth, activityGrid, streakSummary,
} from '../lib/stats';
import { collectTags } from '../lib/tags';
import './StatsView.css';

const DAY_FMT = new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric' });
const MONTH_LABEL_FMT = new Intl.DateTimeFormat('en', { month: 'short' });
const NUMBER_FMT = new Intl.NumberFormat('en');

// ---- shared hover tooltip ----

function useTooltip() {
  const [tip, setTip] = useState(null);
  const show = (e, content) => {
    // Anchor to the visible mark (e.g. the bar), not its taller hit area
    const anchor = e.currentTarget.querySelector('.month-bar, .bar-fill') || e.currentTarget;
    const r = anchor.getBoundingClientRect();
    // Flip below the mark when there's no room above (sticky header ~60px)
    const below = r.top < 140;
    setTip({ content, x: r.left + r.width / 2, y: below ? r.bottom : r.top, below });
  };
  const hide = () => setTip(null);
  const node = tip && createPortal(
    <div className={`chart-tooltip ${tip.below ? 'below' : ''}`} style={{ left: tip.x, top: tip.y }} role="tooltip">
      {tip.content}
    </div>,
    document.body
  );
  // Spread onto any mark: hover, keyboard focus and touch all show the tip
  const bind = (content) => ({
    onMouseEnter: (e) => show(e, content),
    onMouseLeave: hide,
    onFocus: (e) => show(e, content),
    onBlur: hide,
    tabIndex: 0,
  });
  return { bind, node };
}

// ---- building blocks ----

const TileIcon = ({ children }) => (
  <span className="bento-icon" aria-hidden="true">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  </span>
);

const ICONS = {
  play: <polygon points="6 4 20 12 6 20 6 4" />,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></>,
  flame: <path d="M12 2c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2-4.6.3 1.6 1.2 2.6 2.4 3C11 8 11.5 5 12 2z" />,
  star: <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26" />,
};

// A single-number tile: icon, label, headline value, one line of context
function KpiTile({ area, icon, label, value, sub }) {
  return (
    <section className={`bento-tile bento-kpi area-${area}`}>
      <div className="bento-kpi-top">
        <TileIcon>{ICONS[icon]}</TileIcon>
        <span className="bento-label">{label}</span>
      </div>
      <span className="bento-value">{value}</span>
      {sub && <span className="bento-sub">{sub}</span>}
    </section>
  );
}

function Card({ area, title, note, children }) {
  return (
    <section className={`bento-tile stats-card area-${area}`}>
      <header className="stats-card-header">
        <h3 className="stats-card-title">{title}</h3>
        {note && <span className="stats-card-note">{note}</span>}
      </header>
      {children}
    </section>
  );
}

// Hero tile: library size plus one segmented bar of how it splits by status.
// Segments keep a 2px gap; the legend names every status with its count, so
// identity never rests on colour alone.
function LibraryHero({ summary, byStatus, tooltip }) {
  const total = byStatus.reduce((a, r) => a + r.value, 0);
  const shown = byStatus.filter((r) => r.value > 0);
  const pct = (v) => (total ? Math.round((v / total) * 100) : 0);
  const inProgress = byStatus.find((r) => r.key === 'watching')?.value || 0;

  return (
    <section className="bento-tile bento-hero area-hero">
      <span className="bento-label">Your library</span>
      <div className="bento-hero-number">
        <span className="bento-hero-value">{NUMBER_FMT.format(summary.entries)}</span>
        <span className="bento-hero-unit">entr{summary.entries === 1 ? 'y' : 'ies'}</span>
      </div>
      <p className="bento-sub">
        {summary.completed} completed · {inProgress} in progress
      </p>

      <div className="status-stack" role="img" aria-label={shown.map((r) => `${r.label} ${r.value}`).join(', ')}>
        {shown.map((r) => (
          <span
            key={r.key}
            className={`status-seg status-${r.key}`}
            style={{ flexGrow: r.value }}
            {...tooltip.bind(<><strong>{r.label}</strong><span>{r.value} · {pct(r.value)}%</span></>)}
            tabIndex={-1}
          />
        ))}
      </div>

      <ul className="status-legend">
        {byStatus.map((r) => (
          <li key={r.key} className={`status-${r.key} ${r.value ? '' : 'is-zero'}`}>
            <span className="status-dot" />
            <span className="status-legend-label">{r.label}</span>
            <span className="status-legend-value">{r.value}</span>
            <span className="status-legend-pct">{pct(r.value)}%</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Horizontal bars with the count as text: reads like a table, so it doubles as one.
function BarList({ rows, total, tooltip, unit = 'entries' }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="bar-list">
      {rows.map((r) => {
        const pct = total ? Math.round((r.value / total) * 100) : 0;
        return (
          <li key={r.key} className="bar-row">
            <span className="bar-label">{r.label}</span>
            <span
              className="bar-track"
              aria-label={`${r.label}: ${r.value} ${unit} (${pct}%)`}
              {...tooltip.bind(<><strong>{r.label}</strong><span>{r.value} {unit} · {pct}%</span></>)}
            >
              {r.value > 0 && <span className="bar-fill" style={{ width: `${(r.value / max) * 100}%` }} />}
            </span>
            <span className="bar-value">{r.value}</span>
          </li>
        );
      })}
    </ul>
  );
}

function MonthlyChart({ data, tooltip }) {
  const max = Math.max(...data.map((d) => d.value));
  const peak = max > 0 ? data.reduce((best, d) => (d.value > best.value ? d : best), data[0]) : null;
  const scaleMax = Math.max(1, max);

  return (
    <>
      <div className="month-chart" aria-hidden="true">
        <div className="month-grid">
          <span className="month-gridline" style={{ bottom: '100%' }}><em>{scaleMax}</em></span>
          <span className="month-gridline baseline" style={{ bottom: 0 }}><em>0</em></span>
        </div>
        <div className="month-bars">
          {data.map((d) => (
            <div key={d.key} className="month-col">
              <div
                className="month-hit"
                {...tooltip.bind(
                  <>
                    <strong>{d.label} {d.year}</strong>
                    <span>{d.value} completed</span>
                    {d.titles.slice(0, 3).map((t) => <span key={t} className="tip-muted">{t}</span>)}
                    {d.titles.length > 3 && <span className="tip-muted">+{d.titles.length - 3} more</span>}
                  </>
                )}
              >
                {d.value > 0 && (
                  <div className="month-bar" style={{ height: `${(d.value / scaleMax) * 100}%` }}>
                    {peak === d && <span className="month-peak">{d.value}</span>}
                  </div>
                )}
              </div>
              <span className="month-label">{d.label}</span>
            </div>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>Entries completed per month</caption>
        <thead><tr><th>Month</th><th>Completed</th></tr></thead>
        <tbody>
          {data.map((d) => <tr key={d.key}><td>{d.label} {d.year}</td><td>{d.value}</td></tr>)}
        </tbody>
      </table>
    </>
  );
}

const HEAT_LEVELS = 4;

function ActivityHeatmap({ grid, tooltip }) {
  // On narrow screens the grid scrolls sideways; start at the current week.
  const wrapRef = useRef(null);
  useEffect(() => {
    const el = wrapRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [grid]);

  const level = (units) => (units <= 0 ? 0 : Math.min(HEAT_LEVELS, Math.ceil((units / Math.max(1, grid.max)) * HEAT_LEVELS)));

  // Month labels above the first column of each month
  const monthLabels = grid.columns.map((col, i) => {
    const first = col[0].date;
    const prev = i > 0 ? grid.columns[i - 1][0].date : null;
    return !prev || prev.getMonth() !== first.getMonth() ? MONTH_LABEL_FMT.format(first) : '';
  });

  return (
    <div className="heatmap-wrap" ref={wrapRef}>
      <div className="heatmap" style={{ '--weeks': grid.columns.length }}>
        <div className="heatmap-months" aria-hidden="true">
          {monthLabels.map((m, i) => <span key={i}>{m}</span>)}
        </div>
        <div className="heatmap-days" aria-hidden="true">
          <span>Mon</span><span /><span>Wed</span><span /><span>Fri</span><span /><span />
        </div>
        <div className="heatmap-grid" role="img" aria-label={`Activity over the last ${grid.columns.length} weeks: ${grid.activeDays} active days`}>
          {grid.columns.map((col, w) => (
            <div key={w} className="heatmap-col">
              {col.map((cell) =>
                cell.future ? (
                  <span key={cell.key} className="heat-cell future" />
                ) : (
                  <span
                    key={cell.key}
                    className={`heat-cell level-${level(cell.units)}`}
                    {...tooltip.bind(
                      <>
                        <strong>{DAY_FMT.format(cell.date)}</strong>
                        <span>
                          {cell.units > 0
                            ? `+${cell.units} across ${cell.entries} entr${cell.entries === 1 ? 'y' : 'ies'}`
                            : 'No progress'}
                        </span>
                      </>
                    )}
                    // 180+ cells: keep them out of the tab order (summary is in aria-label)
                    tabIndex={-1}
                  />
                )
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="heatmap-legend" aria-hidden="true">
        <span>Less</span>
        {Array.from({ length: HEAT_LEVELS + 1 }, (_, i) => <span key={i} className={`heat-cell level-${i}`} />)}
        <span>More</span>
      </div>
    </div>
  );
}

// ---- the view ----

export default function StatsView({ items, history }) {
  const tooltip = useTooltip();

  const summary = useMemo(() => summarize(items), [items]);
  const streak = useMemo(() => streakSummary(history), [history]);
  const grid = useMemo(() => activityGrid(history, 40), [history]);
  const monthly = useMemo(() => completionsByMonth(items, 12), [items]);
  const byStatus = useMemo(() => countBy(items, STATUS_ORDER, 'status'), [items]);
  const byType = useMemo(() => countBy(items, TYPE_ORDER, 'type').filter((r) => r.value > 0), [items]);
  const ratings = useMemo(() => ratingDistribution(items), [items]);
  const topTags = useMemo(
    () => collectTags(items).slice(0, 8).map(({ tag, count }) => ({ key: tag, label: tag, value: count })),
    [items]
  );

  if (items.length === 0) {
    return (
      <div className="fade-in content-container stats-view">
        <h2 className="stats-heading heading-serif">Stats</h2>
        <div className="empty-state">
          <h3 className="empty-title heading-serif">Nothing to count yet</h3>
          <p className="empty-text">Add a few entries and log some progress — your stats will show up here.</p>
        </div>
      </div>
    );
  }

  const monthlyTotal = monthly.reduce((a, d) => a + d.value, 0);

  return (
    <div className="fade-in content-container stats-view">
      <h2 className="stats-heading heading-serif">Stats</h2>

      <div className="bento">
        <LibraryHero summary={summary} byStatus={byStatus} tooltip={tooltip} />

        <KpiTile area="ep" icon="play" label="Episodes watched" value={NUMBER_FMT.format(summary.episodes)} sub="across anime" />
        <KpiTile area="ch" icon="book" label="Chapters read" value={NUMBER_FMT.format(summary.chapters)} sub="across manga" />
        <KpiTile
          area="streak"
          icon="flame"
          label="Current streak"
          value={`${streak.count} day${streak.count === 1 ? '' : 's'}`}
          sub={`Longest ${streak.longest} day${streak.longest === 1 ? '' : 's'}`}
        />
        <KpiTile
          area="avg"
          icon="star"
          label="Average rating"
          value={summary.averageRating ? summary.averageRating.toFixed(1) : '—'}
          sub={summary.ratedCount ? `${summary.ratedCount} of ${summary.entries} rated` : 'Nothing rated yet'}
        />

        <Card area="act" title="Activity" note={`Last ${grid.columns.length} weeks · from logged progress`}>
          <ActivityHeatmap grid={grid} tooltip={tooltip} />
        </Card>

        <Card
          area="month"
          title="Completed per month"
          note={monthlyTotal === 0 ? 'Recorded from now on' : `${monthlyTotal} in 12 months`}
        >
          <MonthlyChart data={monthly} tooltip={tooltip} />
        </Card>

        <Card area="type" title="By type">
          <BarList rows={byType} total={items.length} tooltip={tooltip} />
        </Card>

        <Card area="rate" title="Ratings" note={summary.ratedCount ? `${summary.ratedCount} rated` : 'No ratings yet'}>
          <BarList rows={ratings} total={items.length} tooltip={tooltip} />
        </Card>

        <Card area="tags" title="Top tags" note={topTags.length ? `${collectTags(items).length} in use` : null}>
          {topTags.length > 0 ? (
            <BarList rows={topTags} total={items.length} tooltip={tooltip} />
          ) : (
            <p className="stats-empty-note">No tags yet. Add tags when creating or editing an entry.</p>
          )}
        </Card>
      </div>

      {tooltip.node}
    </div>
  );
}
