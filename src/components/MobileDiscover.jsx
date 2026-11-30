import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BlossomCarousel } from '@blossom-carousel/react';
import '@blossom-carousel/react/style.css';
import { Shuffle } from 'lucide-react';
import { progressInfo } from '../lib/items';
import './MobileDiscover.css';

const AUTOPLAY_MS = 4500;
const AUTOPLAY_IDLE_MS = 6000;
const READ_TYPES =['manga', 'magazine', 'book'];
const UNITS = { anime: 'ep', manga: 'ch', magazine: 'iss', book: 'vol', movie: '' };

function statusWord(item) {
  const isRead = READ_TYPES.includes(item.type);
  switch (item.status) {
    case 'planned': return isRead ? 'Plan to read' : 'Plan to watch';
    case 'completed': return 'Completed';
    case 'on-hold': return 'On hold';
    case 'dropped': return 'Dropped';
    default: return isRead ? 'Reading' : 'Watching';
  }
}

function progressText(item) {
  const info = progressInfo(item);
  const unit = UNITS[item.type] ?? 'ep';
  const of = info.denom ? ` / ${info.denom}${info.released ? '+' : ''}` : '';
  return `${item.current || 0}${of}${unit ? ` ${unit}` : ''}`;
}

/**
 * Home on phones: a native-scroll carousel of covers (Blossom), snapping to
 * the centre. Scale and fade of the side covers come from a CSS scroll-driven
 * animation, so they follow the finger on the compositor with no JS per frame.
 */
export default function MobileDiscover({ items, onOpen, onShuffle }) {
  const carousel = useRef(null);
  const count = items.length;
  // Endless loop on native scrolling: the list is laid out three times and,
  // once the rail comes to rest in an outer copy, it jumps by one copy's
  // width to the same cover in the middle one. Both look identical, so the
  // jump can't be seen, and a fling keeps its native momentum.
  const copies = count > 1 ? 3 : 1;
  const home = count > 1 ? count : 0;
  const [current, setCurrent] = useState(home);
  // The backdrop only follows once the rail comes to rest, so a fast fling
  // doesn't start a crossfade for every cover it passes
  const [settled, setSettled] = useState(0);
  const active = count ? current % count : 0;
  const activeItem = items[active];
  const backdropItem = items[settled % Math.max(count, 1)];

  // Which slide sits closest to the centre
  const measure = useCallback(() => {
    const el = carousel.current?.element;
    if (!el) return null;
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    el.querySelectorAll('[data-blossom-slide]').forEach((slide, i) => {
      const d = Math.abs(slide.offsetLeft + slide.offsetWidth / 2 - mid);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    setCurrent(best);
    return best;
  }, []);

  useEffect(() => {
    const el = carousel.current?.element;
    if (!el) return undefined;
    let frame = 0;
    let restTimer = 0;
    const rest = () => {
      const at = measure();
      if (at == null) return;
      setSettled(at);
      if (copies < 3 || (at >= count && at < 2 * count)) return;
      const slides = el.querySelectorAll('[data-blossom-slide]');
      const copyWidth = slides[count].offsetLeft - slides[0].offsetLeft;
      const shift = at < count ? copyWidth : -copyWidth;
      el.scrollTo({ left: el.scrollLeft + shift, behavior: 'instant' });
      setCurrent(at + (at < count ? count : -count));
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
      // fallback for WebViews without scrollend
      clearTimeout(restTimer);
      restTimer = setTimeout(rest, 200);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('scrollend', rest);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(restTimer);
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('scrollend', rest);
    };
  }, [measure, count, copies]);

  // Autoplay: the next cover every few seconds. A touch pauses it, and it
  // picks up again once the rail has been left alone for a while.
  useEffect(() => {
    const el = carousel.current?.element;
    if (!el || count < 2) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let lastTouch = 0;
    const touched = () => {
      lastTouch = Date.now();
    };
    el.addEventListener('touchstart', touched, { passive: true });
    el.addEventListener('pointerdown', touched);
    const timer = setInterval(() => {
      if (document.hidden || Date.now() - lastTouch < AUTOPLAY_IDLE_MS) return;
      const at = measure();
      if (at != null) carousel.current?.goTo(at + 1);
    }, AUTOPLAY_MS);
    return () => {
      clearInterval(timer);
      el.removeEventListener('touchstart', touched);
      el.removeEventListener('pointerdown', touched);
    };
  }, [count, measure]);

  // A new shuffle starts from the first cover (of the middle copy) again
  useEffect(() => {
    carousel.current?.goTo(home, { behavior: 'instant' });
  }, [items, home]);

  const tapCover = (i, item) => {
    if (i === current) onOpen(item);
    else carousel.current?.goTo(i);
  };

  const slides = Array.from({ length: copies }, (_, copy) =>
    items.map((item, j) => ({ item, index: copy * count + j })),
  ).flat();

  return (
    <div className="mdisc">
      {/* Soft wash of the current cover behind everything */}
      <div className="mdisc-backdrop" aria-hidden="true">
        <AnimatePresence initial={false}>
          {backdropItem?.coverUrl && (
            <motion.img
              key={backdropItem.id}
              src={backdropItem.coverUrl}
              alt=""
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
            />
          )}
        </AnimatePresence>
      </div>

      <header className="mdisc-header">
        <h2 className="page-title">Discover</h2>
        <button type="button" className="mdisc-shuffle" onClick={onShuffle} aria-label="Shuffle picks">
          <Shuffle size={18} strokeWidth={2} />
        </button>
      </header>

      <div className="mdisc-stage">
        <BlossomCarousel ref={carousel} className="mdisc-rail discovery-section" aria-label="Picks from your library">
          {slides.map(({ item, index: i }) => (
            <div key={i} className="mdisc-slide" data-blossom-slide aria-hidden={i === current ? undefined : true}>
              <button
                type="button"
                className="mdisc-cover"
                onClick={() => tapCover(i, item)}
                tabIndex={i === current ? 0 : -1}
                aria-label={i === current ? `Open ${item.title}` : `Show ${item.title}`}
              >
                {item.coverUrl ? (
                  <img src={item.coverUrl} alt="" decoding="async" draggable={false} />
                ) : (
                  <span className="mdisc-cover-empty">{item.title.charAt(0)}</span>
                )}
              </button>
            </div>
          ))}
        </BlossomCarousel>

        <div className="mdisc-info" aria-live="polite">
          {activeItem && (
              <motion.div
                key={activeItem.id}
                className="mdisc-info-inner"
                initial={{ opacity: 0.2 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              >
                <span className="mdisc-type">{activeItem.type}</span>
                <button type="button" className="mdisc-title" onClick={() => onOpen(activeItem)}>
                  {activeItem.title}
                </button>
                <span className="mdisc-meta">
                  {statusWord(activeItem)} · {progressText(activeItem)}
                </span>
              </motion.div>
          )}
        </div>

        <div className="mdisc-dots" aria-hidden="true">
          {items.map((item, i) => (
            <span key={item.id} className={i === active ? 'is-active' : ''} />
          ))}
        </div>
      </div>
    </div>
  );
}
