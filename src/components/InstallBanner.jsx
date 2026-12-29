import { useEffect, useState } from 'react';
import { CloseIcon, DownloadIcon } from './Icons.jsx';

const DISMISS_KEY = 'cek_bs_install_dismissed_v1';

function detectStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator?.standalone === true
  );
}

export default function InstallBanner() {
  const [isStandalone, setIsStandalone] = useState(detectStandalone);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showManualGuide, setShowManualGuide] = useState(false);

  useEffect(() => {
    const media = window.matchMedia?.('(display-mode: standalone)');
    const handleMediaChange = () => setIsStandalone(detectStandalone());
    media?.addEventListener?.('change', handleMediaChange);

    const handleBeforeInstall = (event) => {
      event.preventDefault();
      setDeferredPrompt(event);
    };

    const handleAppInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      media?.removeEventListener?.('change', handleMediaChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  if (isStandalone || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage failures
    }
  };

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try {
        const choice = await deferredPrompt.userChoice;
        if (choice?.outcome === 'accepted') {
          setIsStandalone(true);
        }
      } catch {
        // Ignore prompt errors
      }
      setDeferredPrompt(null);
    } else {
      setShowManualGuide((prev) => !prev);
    }
  };

  return (
    <aside className="install-banner" aria-label="Pasang aplikasi">
      <div className="install-banner-top">
        <div className="install-banner-text">
          <strong>Install Aplikasi Cek BS</strong>
          <span>Buka lebih cepat dari layar utama Android tanpa bar browser.</span>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-icon"
          onClick={handleDismiss}
          aria-label="Tutup banner install"
        >
          <CloseIcon size={18} />
        </button>
      </div>

      <div className="install-banner-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleInstallClick}
        >
          <DownloadIcon size={18} />
          {deferredPrompt ? 'Install Aplikasi' : 'Cara Pasang di HP'}
        </button>
      </div>

      {showManualGuide && !deferredPrompt && (
        <div className="alert alert-info">
          <span>
            <strong>Chrome Android:</strong> ketuk ikon menu titik tiga di pojok kanan atas, lalu pilih{' '}
            <strong>Tambahkan ke layar utama</strong> atau <strong>Install aplikasi</strong>.
          </span>
          <span>
            <strong>Safari iPhone:</strong> ketuk tombol Bagikan (kotak panah ke atas), lalu pilih{' '}
            <strong>Tambah ke Layar Utama</strong>.
          </span>
        </div>
      )}
    </aside>
  );
}
