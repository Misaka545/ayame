import { motion } from 'framer-motion';
import { GoogleIcon } from '../components/icons';

// Splash shown while Firebase restores the session.
export function LoadingScreen() {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
      height: '100vh', width: '100vw', backgroundColor: 'var(--bg-main)'
    }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem', animation: 'fadeIn 0.8s ease forwards' }}>
        <img
          src="/icon.png"
          alt="Loading Ayame..."
          style={{ width: '72px', height: '72px', objectFit: 'contain', animation: 'float 3s ease-in-out infinite' }}
        />
        <h1 className="app-title" style={{ fontSize: '1.8rem' }}>AyaMe</h1>
        <div className="shimmer-loading" style={{ width: '80px', height: '4px', borderRadius: '4px', marginTop: '1rem', opacity: 0.6 }} />
      </div>
    </div>
  );
}

export function LoginScreen({ onLogin }) {
  return (
    <div className="auth-screen">
      <div className="auth-background">
        <div className="auth-glow-1" />
        <div className="auth-glow-2" />
        <div className="auth-glow-3" />
        <div className="auth-grid" />
      </div>
      <motion.div
        className="auth-card"
        initial={{ opacity: 0, y: 30, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="auth-logo-wrapper">
          <img src="/icon.png" alt="Ayame Logo" className="auth-logo-img" />
        </div>
        <h1 className="auth-title heading-serif">Ayame</h1>
        <p className="auth-subtitle">Your personal space to track, discover, and organize your favorite anime and manga collections.</p>

        <div className="auth-divider">
          <span>Get Started</span>
        </div>

        <button className="auth-google-btn" onClick={onLogin}>
          <GoogleIcon />
          Continue with Google
        </button>

        <p className="auth-footer">
          By continuing, you agree to our Terms of Service and Privacy Policy.
        </p>
      </motion.div>
    </div>
  );
}
