import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  STATUS_ORDER,
  TYPE_ORDER,
  summarize,
  countBy,
  ratingDistribution,
  activityGrid,
  streakSummary,
  leftToFinish,
  weeklyPace,
  weeklyProgress,
  weeksToFinish,
} from '../lib/stats';
import { BookOpen, Clapperboard, Library, Tv } from 'lucide-react';
import { formatRuntime } from '../lib/mediaTypes';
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
    const anchor = e.currentTarget.querySelector('.bar-fill') || e.currentTarget;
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

// One icon family (Lucide), one size and stroke, so tiles look alike
const ICONS = { play: Tv, book: BookOpen, books: Library, movie: Clapperboard };

// A single-number tile: icon, label, headline value, one line of context
function KpiTile({ area, icon, label, value, sub }) {
  const Icon = ICONS[icon];
  return (
    <section className={`bento-tile bento-kpi area-${area}`}>
      <div className="bento-kpi-top">
        <span className="bento-icon" aria-hidden="true"><Icon size={16} strokeWidth={1.9} absoluteStrokeWidth /></span>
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

  return (
    <section className="bento-tile bento-hero area-hero">
      <span className="bento-label">Your library</span>
      <div className="bento-hero-number">
        <span className="bento-hero-value">{NUMBER_FMT.format(summary.entries)}</span>
        <span className="bento-hero-unit">entr{summary.entries === 1 ? 'y' : 'ies'}</span>
      </div>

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

const plural = (n, one, many = `${one}s`) => `${NUMBER_FMT.format(n)} ${n === 1 ? one : many}`;

function etaText(weeks) {
  if (weeks === null) return 'no pace yet to tell';
  if (weeks <= 1) return 'about a week at your pace';
  return `about ${weeks} weeks at your pace`;
}

// What's left of the shows and manga in progress, and when they'd be done.
function LeftToFinish({ left, pace }) {
  const lines = [
    ['episodes', 'episode', 'show', left.episodes, pace.episodes],
    ['chapters', 'chapter', 'title', left.chapters, pace.chapters],
    ['pages', 'page', 'book', left.pages, pace.pages],
    ['volumes', 'volume', 'book', left.volumes, pace.volumes],
  ].filter(([, , , k]) => k.entries > 0);

  if (lines.length === 0) {
    return <p className="stats-empty-note">Nothing in progress with a known length. Shows, manga and books with a total, or airing ones from AniList, are counted here.</p>;
  }
  return (
    <>
      <ul className="finish-summary">
        {lines.map(([key, unit, thing, k, perWeek]) => (
          <li key={key}>
            <span className="finish-amount">{plural(k.left, unit)}</span>
            <span className="finish-detail">
              in {plural(k.entries, thing)} · {etaText(weeksToFinish(k.left, perWeek))}
            </span>
          </li>
        ))}
      </ul>
      {left.closest.length > 0 && (
        <>
          <h4 className="finish-subhead">Closest to done</h4>
          <ul className="finish-list">
            {left.closest.map((e) => (
              <li key={e.id}>
                <span className="finish-title">{e.title}</span>
                <span className="finish-left">{NUMBER_FMT.format(e.left)} {e.unit} left{e.airing ? ' so far' : ''}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const HEAT_LEVELS = 4;

// "3 ep · 40 pg · 1 movie"
const countsText = (counts) =>
  ['ep', 'ch', 'pg', 'vol', 'movie']
    .filter((kind) => counts[kind])
    .map((kind) => (kind === 'movie' ? plural(counts.movie, 'movie') : `${NUMBER_FMT.format(counts[kind])} ${kind}`))
    .join(' · ');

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
                            ? `${countsText(cell.counts)} across ${cell.entries} entr${cell.entries === 1 ? 'y' : 'ies'}`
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
  const grid = useMemo(() => activityGrid(history, items, 40), [history, items]);
  const weeks = useMemo(() => weeklyProgress(history, items, 12), [history, items]);
  const pace = useMemo(() => weeklyPace(weeks), [weeks]);
  const left = useMemo(() => leftToFinish(items), [items]);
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
        <h2 className="stats-heading page-title">Stats</h2>
        <div className="empty-state">
          <h3 className="empty-title heading-serif">Nothing to count yet</h3>
          <p className="empty-text">Add a few entries and log some progress — your stats will show up here.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fade-in content-container stats-view">
      <h2 className="stats-heading page-title">Stats</h2>

      <div className="bento">
        <LibraryHero summary={summary} byStatus={byStatus} tooltip={tooltip} />

        <KpiTile area="ep" icon="play" label="Episodes watched" value={NUMBER_FMT.format(summary.episodes)} sub="across anime" />
        <KpiTile area="ch" icon="book" label="Chapters read" value={NUMBER_FMT.format(summary.chapters)} sub="across manga" />
        <KpiTile
          area="bk"
          icon="books"
          label="Books read"
          value={NUMBER_FMT.format(summary.booksRead)}
          sub={summary.pagesRead ? `${NUMBER_FMT.format(summary.pagesRead)} pages` : 'finished'}
        />
        <KpiTile
          area="mv"
          icon="movie"
          label="Movies watched"
          value={NUMBER_FMT.format(summary.moviesWatched)}
          sub={summary.movieMinutes ? `${formatRuntime(summary.movieMinutes)} in all` : 'watched'}
        />

        <Card
          area="act"
          title="Activity"
          note={
            streak.count
              ? `${plural(streak.count, 'day')} in a row · longest ${plural(streak.longest, 'day')}`
              : `Last ${grid.columns.length} weeks${streak.longest ? ` · longest streak ${plural(streak.longest, 'day')}` : ''}`
          }
        >
          <ActivityHeatmap grid={grid} tooltip={tooltip} />
        </Card>

        <Card area="next" title="Left to finish" note="Entries in progress">
          <LeftToFinish left={left} pace={pace} />
        </Card>

        <Card area="type" title="By type">
          <BarList rows={byType} total={items.length} tooltip={tooltip} />
        </Card>

        <Card
          area="rate"
          title="Ratings"
          note={summary.ratedCount ? `Average ${summary.averageRating.toFixed(1)} · ${summary.ratedCount} rated` : 'No ratings yet'}
        >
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
