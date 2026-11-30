import { useEffect, useEffectEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Flashlight, FlashlightOff } from 'lucide-react';
import { startQrScan } from '../lib/platform';
import './QrScanner.css';

const isPairingCode = (text) => text.trim().startsWith('ayame-sync:');

/**
 * Full-screen camera scanner for the pairing QR code. The camera is drawn
 * behind the WebView, so while this is open the rest of the app is hidden
 * and the page goes transparent; only this overlay is painted on top.
 */
export default function QrScanner({ onResult, onCancel, onError }) {
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState({ available: false, on: false, toggle: null });
  const [wrongCode, setWrongCode] = useState(false);

  const handleCodes = useEffectEvent((codes) => {
    const code = codes.find(isPairingCode);
    if (code) onResult(code.trim());
    else if (codes.length) setWrongCode(true);
  });
  const handleCancel = useEffectEvent(() => onCancel());
  const handleError = useEffectEvent((err) => onError(err));

  useEffect(() => {
    let session = null;
    let closed = false;
    let found = false;
    const root = document.documentElement;
    root.classList.add('qr-scanning');

    // The Android back button closes the scanner instead of leaving the page
    window.history.pushState({ qrScanner: true }, '');
    const onPop = () => handleCancel();
    window.addEventListener('popstate', onPop);

    startQrScan((codes) => {
      if (found) return;
      if (codes.some(isPairingCode)) found = true;
      handleCodes(codes);
    })
      .then((s) => {
        if (closed) {
          s.stop();
          return;
        }
        session = s;
        setReady(true);
        setTorch({ available: s.torch, on: false, toggle: s.toggleTorch });
      })
      .catch((err) => handleError(err));

    return () => {
      closed = true;
      window.removeEventListener('popstate', onPop);
      if (window.history.state?.qrScanner) window.history.back();
      session?.stop().catch(() => {});
      root.classList.remove('qr-scanning');
    };
  }, []);

  const toggleTorch = async () => {
    await torch.toggle?.();
    setTorch((t) => ({ ...t, on: !t.on }));
  };

  return createPortal(
    <div className="qr-scanner" role="dialog" aria-label="Scan pairing QR code">
      <div className="qr-scanner-top">
        <button type="button" className="qr-scanner-icon" onClick={onCancel} aria-label="Close scanner">
          <X size={22} strokeWidth={2} />
        </button>
        {torch.available && (
          <button
            type="button"
            className={`qr-scanner-icon ${torch.on ? 'is-on' : ''}`}
            onClick={toggleTorch}
            aria-label={torch.on ? 'Turn off flashlight' : 'Turn on flashlight'}
            aria-pressed={torch.on}
          >
            {torch.on ? <FlashlightOff size={20} strokeWidth={2} /> : <Flashlight size={20} strokeWidth={2} />}
          </button>
        )}
      </div>

      <div className={`qr-scanner-frame ${ready ? 'is-ready' : ''}`} aria-hidden="true">
        <span className="qr-corner tl" />
        <span className="qr-corner tr" />
        <span className="qr-corner bl" />
        <span className="qr-corner br" />
        {ready && <span className="qr-scanner-line" />}
      </div>

      <div className="qr-scanner-text">
        <p className="qr-scanner-title">{ready ? 'Scan the pairing code' : 'Starting camera…'}</p>
        <p className="qr-scanner-hint">
          {wrongCode
            ? "That isn't an Ayame pairing code. Use the one under Settings → Devices & Sync on your computer."
            : 'Point your camera at the QR code under Settings → Devices & Sync in Ayame on your computer.'}
        </p>
      </div>
    </div>,
    document.body,
  );
}
