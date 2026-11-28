import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { FocusRail } from '../components/FocusRail';
import ContinueStrip from '../components/ContinueStrip';
import { LayersIcon, PlusIcon } from '../components/icons';
import { pickRecommendations } from '../lib/items';

// Home tab: in-progress entries and streak, then a carousel of random picks.
export default function DashboardView({ items, history, loading, onAdd, onOpenItem, onUpdate }) {
  const [shuffleSeed, setShuffleSeed] = useState(() => Math.floor(Math.random() * 1e9));

  const focusRailItems = useMemo(
    () => pickRecommendations(items, shuffleSeed).map((rec) => ({
      id: rec.id,
      title: rec.title,
      imageSrc: rec.coverUrl || '',
      meta: rec.type,
    })),
    [items, shuffleSeed]
  );

  let content;
  if (focusRailItems.length > 0) {
    content = (
      <section className="discovery-section" style={{ flex: 1, margin: 0, overflow: 'hidden' }}>
        <FocusRail
          items={focusRailItems}
          onAddClick={onAdd}
          onItemClick={onOpenItem}
          onShuffle={() => setShuffleSeed(Math.floor(Math.random() * 1e9))}
          topSlot={<ContinueStrip items={items} history={history} onUpdate={onUpdate} onOpenItem={onOpenItem} />}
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
    <div className="fade-in" style={{ height: 'calc(100vh - 60px)', display: 'flex', flexDirection: 'column', margin: '0 -0.75rem', paddingBottom: 0 }}>
      {content}
    </div>
  );
}
