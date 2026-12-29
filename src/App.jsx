import { useCallback, useEffect, useState } from 'react';
import {
  fetchSrrWithItems,
  isSupabaseConfigured,
  mapSupabaseError,
  supabase,
} from './lib/supabase.js';
import AddSrrTab from './components/AddSrrTab.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import {
  BoxCheckIcon,
  ListIcon,
  LogoutIcon,
  PlusBoxIcon,
  RefreshIcon,
  ReportIcon,
} from './components/Icons.jsx';
import InstallBanner from './components/InstallBanner.jsx';
import ReportTab from './components/ReportTab.jsx';
import SrrDetailModal from './components/SrrDetailModal.jsx';
import SrrListTab from './components/SrrListTab.jsx';

export default function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [session, setSession] = useState(null);

  const [activeTab, setActiveTab] = useState('srr');
  const [srrList, setSrrList] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const [selectedSrrId, setSelectedSrrId] = useState(null);
  const [toastMsg, setToastMsg] = useState('');

  const showToast = useCallback((message) => {
    setToastMsg(message);
  }, []);

  useEffect(() => {
    if (!toastMsg) return undefined;
    const timer = setTimeout(() => setToastMsg(''), 3400);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthLoading(false);
      return undefined;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data?.session || null);
        setAuthLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) {
        setSession(nextSession || null);
        setAuthLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  const userId = session?.user?.id || null;

  const loadData = useCallback(async () => {
    if (!userId) {
      setSrrList([]);
      return;
    }
    setDataLoading(true);
    setDataError('');
    try {
      const rows = await fetchSrrWithItems(userId);
      setSrrList(rows);
    } catch (err) {
      setDataError(mapSupabaseError(err, 'Gagal memuat daftar SRR.'));
    } finally {
      setDataLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (userId) {
      loadData();
    } else {
      setSrrList([]);
      setSelectedSrrId(null);
    }
  }, [userId, loadData]);

  const handleLogout = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setActiveTab('srr');
    setSelectedSrrId(null);
  };

  const handleSrrCreated = (createdSrr) => {
    setSrrList((prev) => [createdSrr, ...prev]);
    setActiveTab('srr');
  };

  const handleSrrUpdated = (updatedSrr) => {
    setSrrList((prev) =>
      prev.map((row) => (row.id === updatedSrr.id ? updatedSrr : row))
    );
  };

  const handleSrrDeleted = (deletedId) => {
    setSrrList((prev) => prev.filter((row) => row.id !== deletedId));
    setSelectedSrrId(null);
  };

  if (authLoading) {
    return (
      <main className="auth-page">
        <div className="state-box" role="status">
          <div className="spinner" aria-hidden="true" />
          <p className="state-title">Memuat Cek BS...</p>
        </div>
      </main>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  const selectedSrr =
    selectedSrrId ? srrList.find((row) => row.id === selectedSrrId) || null : null;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-mark">
          <BoxCheckIcon size={22} />
          <div style={{ minWidth: 0 }}>
            <h1 className="brand-title">Cek BS</h1>
          </div>
          {session.user?.email ? (
            <span className="brand-user" title={session.user.email}>
              {session.user.email}
            </span>
          ) : null}
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="header-btn"
            onClick={loadData}
            disabled={dataLoading}
            aria-label="Muat ulang data SRR"
          >
            <RefreshIcon size={17} />
          </button>
          <button
            type="button"
            className="header-btn"
            onClick={handleLogout}
          >
            <LogoutIcon size={16} />
            <span>Keluar</span>
          </button>
        </div>
      </header>

      <InstallBanner />

      <main className="app-main">
        {activeTab === 'srr' && (
          <SrrListTab
            srrList={srrList}
            loading={dataLoading}
            error={dataError}
            onReload={loadData}
            onSelectSrr={(row) => setSelectedSrrId(row.id)}
            onGoToAdd={() => setActiveTab('tambah')}
          />
        )}

        {/* Keep AddSrrTab mounted while logged in so unsaved form drafts are never lost when switching tabs */}
        <div hidden={activeTab !== 'tambah'}>
          <AddSrrTab
            userId={userId}
            existingSrr={srrList}
            onSaved={handleSrrCreated}
            onShowToast={showToast}
          />
        </div>

        {activeTab === 'laporan' && (
          <ReportTab srrList={srrList} onShowToast={showToast} />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Navigasi utama">
        <button
          type="button"
          className={`nav-tab ${activeTab === 'srr' ? 'active' : ''}`}
          aria-current={activeTab === 'srr' ? 'page' : undefined}
          onClick={() => setActiveTab('srr')}
        >
          <ListIcon size={21} />
          <span>SRR</span>
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'tambah' ? 'active' : ''}`}
          aria-current={activeTab === 'tambah' ? 'page' : undefined}
          onClick={() => setActiveTab('tambah')}
        >
          <PlusBoxIcon size={21} />
          <span>Tambah</span>
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'laporan' ? 'active' : ''}`}
          aria-current={activeTab === 'laporan' ? 'page' : undefined}
          onClick={() => setActiveTab('laporan')}
        >
          <ReportIcon size={21} />
          <span>Laporan</span>
        </button>
      </nav>

      {selectedSrr && (
        <SrrDetailModal
          srr={selectedSrr}
          userId={userId}
          onClose={() => setSelectedSrrId(null)}
          onUpdated={handleSrrUpdated}
          onDeleted={handleSrrDeleted}
          onShowToast={showToast}
        />
      )}

      {toastMsg && (
        <div className="toast-bar" role="status" aria-live="polite">
          <span>{toastMsg}</span>
          <button type="button" onClick={() => setToastMsg('')}>
            Tutup
          </button>
        </div>
      )}
    </div>
  );
}
