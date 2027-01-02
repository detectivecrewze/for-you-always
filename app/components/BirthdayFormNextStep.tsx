"use client";
import { useState } from 'react';
import type { BirthdayFormAction } from '@/lib/birthday-form-action';

export default function BirthdayFormNextStep({
  action,
  invoice,
  sandbox,
  onRefresh
}: {
  action: BirthdayFormAction;
  invoice: string;
  sandbox: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function retry() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(sandbox ? '/api/doku-sandbox' : '/api/doku', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'fulfill', invoice })
      });
      if (!response.ok) throw Error('Form belum siap. Coba lagi sebentar.');
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Belum berhasil. Coba kembali.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      data-testid="birthday-form-next-step"
      style={{
        margin: '24px 0',
        padding: 25,
        border: '1px solid #ead4a8',
        borderRadius: 18,
        background: '#fffaf0'
      }}
    >
      <small style={{ letterSpacing: '.13em', fontSize: 10, color: '#9a6b24', fontWeight: 700 }}>
        BIRTHDAY SCRAPBOOK · TERIMA JADI
      </small>
      <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 30, color: '#382a24', margin: '12px 0' }}>
        Siapkan momen ulang tahunnya.
      </h2>
      <p style={{ fontSize: 13, lineHeight: 1.85, color: '#6e5c53' }}>
        {action.url
          ? 'Pilih tema, tulis pesan sendiri atau minta bantuan tim, unggah foto/video kenangan (minimal 1), lalu pilih lagu dari katalog atau unggah MP3.'
          : 'Pembayaran diterima. Kami sedang menyiapkan form privatmu. Kamu tidak perlu membayar ulang.'}
      </p>
      {action.url ? (
        <a
          href={action.url}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'block',
            padding: 15,
            textAlign: 'center',
            borderRadius: 99,
            background: '#bf7b19',
            color: 'white',
            fontSize: 13,
            fontWeight: 700,
            textDecoration: 'none'
          }}
        >
          Isi form Birthday Scrapbook →
        </a>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={retry}
          style={{
            padding: '13px 20px',
            background: 'white',
            border: '1px solid #dfc38e',
            borderRadius: 99,
            color: '#6e4e18',
            fontWeight: 600,
            cursor: busy ? 'not-allowed' : 'pointer'
          }}
        >
          {busy ? 'Memeriksa…' : 'Periksa kembali'}
        </button>
      )}
      {error && (
        <p role="status" style={{ fontSize: 12, color: '#a33143' }}>
          {error}
        </p>
      )}
      <p style={{ fontSize: 11, lineHeight: 1.8, color: '#8b7b73', marginBottom: 0 }}>
        Setelah bahan dikirim, kabari admin lewat tombol WhatsApp di form. Tim menyiapkan preview; link gift final dikirim setelah selesai.
      </p>
    </section>
  );
}
