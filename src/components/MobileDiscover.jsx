import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BlossomCarousel } from '@blossom-carousel/react';
import '@blossom-carousel/react/style.css';
import { Shuffle } from 'lucide-react';
import { progressInfo } from '../lib/items';
import './MobileDiscover.css';

const READ_TYPES = ['manga', 'magazine', 'book'];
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
  const [active, setActive] = useState(0);
  const activeItem = items[Math.min(active, items.length - 1)];

  // Which cover sits closest to the centre
  const measure = useCallback(() => {
    const el = carousel.current?.element;
    if (!el) return;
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
    setActive(best);
  }, []);

  useEffect(() => {
    const el = carousel.current?.element;
    if (!el) return undefined;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', onScroll);
    };
  }, [measure]);

  // A new shuffle starts from the first cover again
  useEffect(() => {
    carousel.current?.goTo(0, { behavior: 'instant' });
  }, [items]);

  const tapCover = (i, item) => {
    if (i === active) onOpen(item);
    else carousel.current?.goTo(i);
  };

  return (
    <div className="mdisc">
      {/* Soft wash of the current cover behind everything */}
      <div className="mdisc-backdrop" aria-hidden="true">
        <AnimatePresence initial={false}>
          {activeItem?.coverUrl && (
            <motion.img
              key={activeItem.id}
              src={activeItem.coverUrl}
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
        <div>
          <h2 className="page-title">Discover</h2>
          <p className="mdisc-sub">{items.length} picks from your library</p>
        </div>
        <button type="button" className="mdisc-shuffle" onClick={onShuffle} aria-label="Shuffle picks">
          <Shuffle size={18} strokeWidth={2} />
        </button>
      </header>

      <div className="mdisc-stage">
        <BlossomCarousel ref={carousel} className="mdisc-rail discovery-section" aria-label="Picks from your library">
          {items.map((item, i) => (
            <div key={item.id} className="mdisc-slide" data-blossom-slide>
              <button
                type="button"
                className="mdisc-cover"
                onClick={() => tapCover(i, item)}
                aria-label={i === active ? `Open ${item.title}` : `Show ${item.title}`}
              >
                {item.coverUrl ? (
                  <img src={item.coverUrl} alt="" loading={i < 3 ? 'eager' : 'lazy'} draggable={false} />
                ) : (
                  <span className="mdisc-cover-empty">{item.title.charAt(0)}</span>
                )}
              </button>
            </div>
          ))}
        </BlossomCarousel>

        <div className="mdisc-info" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            {activeItem && (
              <motion.div
                key={activeItem.id}
                className="mdisc-info-inner"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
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
          </AnimatePresence>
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
