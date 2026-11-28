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

function StatTile({ label, value, sub }) {
  return (
    <div className="stat-tile">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

function Card({ title, note, children }) {
  return (
    <section className="stats-card">
      <header className="stats-card-header">
        <h3 className="stats-card-title">{title}</h3>
        {note && <span className="stats-card-note">{note}</span>}
      </header>
      {children}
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
  const grid = useMemo(() => activityGrid(history, 26), [history]);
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

      <div className="stat-tiles">
        <StatTile label="Entries" value={NUMBER_FMT.format(summary.entries)} sub={`${summary.completed} completed`} />
        <StatTile label="Episodes watched" value={NUMBER_FMT.format(summary.episodes)} sub="anime" />
        <StatTile label="Chapters read" value={NUMBER_FMT.format(summary.chapters)} sub="manga" />
        <StatTile
          label="Current streak"
          value={`${streak.count} day${streak.count === 1 ? '' : 's'}`}
          sub={`Longest: ${streak.longest} day${streak.longest === 1 ? '' : 's'}`}
        />
      </div>

      <Card title="Activity" note="Last 26 weeks · from logged progress">
        <ActivityHeatmap grid={grid} tooltip={tooltip} />
      </Card>

      <Card
        title="Completed per month"
        note={monthlyTotal === 0 ? 'Completion dates are recorded from now on' : `${monthlyTotal} in the last 12 months`}
      >
        <MonthlyChart data={monthly} tooltip={tooltip} />
      </Card>

      <div className="stats-columns">
        <Card title="By status">
          <BarList rows={byStatus} total={items.length} tooltip={tooltip} />
        </Card>
        <Card title="By type">
          <BarList rows={byType} total={items.length} tooltip={tooltip} />
        </Card>
        <Card
          title="Ratings"
          note={summary.averageRating ? `Average ${summary.averageRating.toFixed(1)} ★ · ${summary.ratedCount} rated` : 'No ratings yet'}
        >
          <BarList rows={ratings} total={items.length} tooltip={tooltip} />
        </Card>
        <Card title="Top tags" note={topTags.length ? `${collectTags(items).length} tags in use` : null}>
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
