import { useState } from 'react';
import { isSupabaseConfigured, mapSupabaseError, supabase } from '../lib/supabase.js';
import { BoxCheckIcon } from './Icons.jsx';

export default function AuthScreen() {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('Email wajib diisi.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Kata sandi minimal 6 karakter.');
      return;
    }
    if (!supabase) {
      setErrorMsg('Konfigurasi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY belum diatur.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
        });
        if (error) throw error;

        if (!data.session) {
          // Try immediate sign-in if session was not returned automatically
          const { error: loginErr } = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password,
          });
          if (loginErr) {
            setInfoMsg(
              'Akun berhasil dibuat. Jika belum otomatis masuk, periksa verifikasi email lalu masuk kembali.'
            );
          }
        }
      }
    } catch (err) {
      setErrorMsg(mapSupabaseError(err, 'Gagal memproses autentikasi.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-heading">
        <div className="auth-header">
          <div className="auth-logo">
            <BoxCheckIcon size={24} />
          </div>
          <div>
            <h1 id="auth-heading" className="auth-title">
              Cek BS
            </h1>
            <p className="auth-subtitle">Pencatatan &amp; pemeriksaan Bad Stock (SRR)</p>
          </div>
        </div>

        {!isSupabaseConfigured && (
          <div className="alert alert-error" role="alert">
            Variabel lingkungan Supabase belum ditemukan. Lengkapi berkas <code>.env</code> terlebih dahulu.
          </div>
        )}

        <div className="auth-tabs" role="tablist" aria-label="Pilih mode akun">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => {
              setMode('login');
              setErrorMsg('');
              setInfoMsg('');
            }}
          >
            Masuk
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setMode('register');
              setErrorMsg('');
              setInfoMsg('');
            }}
          >
            Daftar Baru
          </button>
        </div>

        <form className="form-grid" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="auth-email" className="field-label">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              className="field-input"
              autoComplete="email"
              inputMode="email"
              placeholder="nama@contoh.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="auth-password" className="field-label">
              Kata Sandi
            </label>
            <input
              id="auth-password"
              type="password"
              className="field-input"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder="Minimal 6 karakter"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
              required
            />
          </div>

          {errorMsg && (
            <div className="alert alert-error" role="alert">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="alert alert-info" role="status">
              {infoMsg}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={busy || !isSupabaseConfigured}
          >
            {busy
              ? 'Memproses...'
              : mode === 'login'
              ? 'Masuk ke Cek BS'
              : 'Daftar & Masuk'}
          </button>
        </form>
      </section>
    </main>
  );
}
