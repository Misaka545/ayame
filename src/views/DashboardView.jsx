import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { FocusRail } from '../components/FocusRail';
import MobileDiscover from '../components/MobileDiscover';
import { useIsMobile } from '../hooks/useLayout';
import { LayersIcon, PlusIcon } from '../components/icons';
import { pickRecommendations } from '../lib/items';

// Home tab: a carousel of random picks from the collection.
export default function DashboardView({ items, loading, onAdd, onOpenItem }) {
  const [shuffleSeed, setShuffleSeed] = useState(() => Math.floor(Math.random() * 1e9));
  const isMobile = useIsMobile();
  const shuffle = () => setShuffleSeed(Math.floor(Math.random() * 1e9));
  const picks = useMemo(() => pickRecommendations(items, shuffleSeed), [items, shuffleSeed]);

  const focusRailItems = useMemo(
    () => picks.map((rec) => ({
      id: rec.id,
      title: rec.title,
      cover: { coverUrl: rec.coverUrl || '', coverRef: rec.coverRef },
      meta: rec.type,
    })),
    [picks]
  );

  let content;
  if (picks.length > 0 && isMobile) {
    content = <MobileDiscover items={picks} onOpen={onOpenItem} onShuffle={shuffle} />;
  } else if (focusRailItems.length > 0) {
    content = (
      <section className="discovery-section" style={{ flex: 1, margin: 0, overflow: 'hidden' }}>
        <FocusRail
          items={focusRailItems}
          onItemClick={onOpenItem}
          onShuffle={shuffle}
          className="!h-full"
        />
      </section>
    );
  } else if (!loading) {
    content = (
      <div className="empty-dashboard" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2rem', textAlign: 'center' }}>
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}
        >
          <div style={{
            width: '80px', height: '80px', borderRadius: '50%', background: 'var(--bg-input)', border: '1px solid var(--border-light)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '1.5rem', color: 'var(--surface-cream)'
          }}>
            <LayersIcon size={40} strokeWidth={1.5} />
          </div>
          <h2 className="heading-serif" style={{ fontSize: 'clamp(2rem, 5vw, 2.5rem)', marginBottom: '1rem', color: 'var(--surface-cream)' }}>Welcome to Ayame</h2>
          <p style={{ color: 'var(--text-secondary)', maxWidth: '500px', marginBottom: '2.5rem', lineHeight: '1.6', fontSize: '1.1rem' }}>
            Your personal, aesthetically pleasing media tracker. Start building your collection of anime, manga, books, and more.
          </p>
          <button
            onClick={onAdd}
            className="discovery-start-btn"
            style={{ padding: '0.8rem 2rem', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
          >
            <PlusIcon size={20} />
            Add Your First Media
          </button>
        </motion.div>
      </div>
    );
  } else {
    content = (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        <div className="shimmer-loading" style={{ width: '200px', height: '20px', borderRadius: '8px' }} />
      </div>
    );
  }

  return (
    <div className="fade-in dashboard-viewport">
      {content}
    </div>
  );
}
