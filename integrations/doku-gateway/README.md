# DOKU — Letter delivery add-on

Source gateway ini dipulihkan dari bundle Cloudflare aktif, lalu dipisah kembali menjadi modul tanpa mengubah kontrak lama. Repo asal/full Git SHA dan source map asli tidak tersedia. Salinan runtime sebelum perubahan disimpan di `baseline/`; sumber yang dapat dibangun berada di `src/` dan `sandbox-src/`.

Baseline produksi: Worker `fya-doku-gateway`, versi `92473824-4f91-4aab-a981-e50a3c01626f`. Baseline sandbox: `fya-doku-sandbox`, versi `b40bd3b0-6909-4035-a6b6-173867044bd7`.

## Kontrak

```json
{
  "idempotency_key": "UUID",
  "items": [{"id":"letter_dfy","quantity":1,"delivery_mode":"anonymous"}],
  "customer": {"name":"Nama pembeli","email":"buyer@example.com","phone":"081234567890"}
}
```

`delivery_mode` opsional, hanya menerima string `anonymous` atau `courier`, dan hanya berlaku untuk satu `letter_dfy` per checkout. Tanpa field ini, kontrak/harga lama tetap berlaku. Field biaya dari client ditolak. Server menghitung harga Letter Rp35.000 dan jasa Rp10.000, menyimpan `delivery_service:{mode,fee:10000}` di satu item snapshot, serta memasukkan pilihan ke fingerprint idempotency.

Item provider terpisah untuk jasa hanya dipakai pada receipt pembayaran. `items_json` tetap berisi satu Letter sehingga fulfillment tidak menghasilkan gift kedua. Public view menandai layanan lunas hanya setelah status pembayaran `paid`. Nilai total saja tidak pernah menjadi bukti pembelian jasa.

Metadata admin dibaca dari snapshot dengan invoice yang sama; tidak memakai `shipping_details`. Order lama tanpa metadata layanan tetap tanpa layanan. Customer Terima Jadi menggunakan WhatsApp intake; Studio internal tidak diberikan kepada customer. Admin memakai badge lunas dan template WhatsApp di Atelier HQ untuk layanan prepaid, bukan membuat permintaan pembayaran baru melalui fitur jasa mandiri Studio. Fitur jasa mandiri Self Edit tetap seperti sebelumnya.

Refund Rp10.000 ditangani manual dan dicatat pada catatan operasional/chat order terkait. Jangan menandai seluruh invoice Rp45.000 sebagai `refunded` untuk refund jasa saja. Tidak ada refund atau pengiriman otomatis dalam perubahan ini.

## Build dan test

```powershell
npm ci
npm test
npm run build
```

Node 24 digunakan untuk tests; fixture D1 memakai `node:sqlite`. Schema di `schema.sql` adalah snapshot struktur yang dibaca dari database aktif, bukan migration produksi baru. Jangan menjalankannya pada database produksi yang sudah ada.

`sandbox-qa.mjs` hanya untuk pengujian terisolasi: generator Letter dan pengiriman email diganti fixture, database QA terpisah, dan hanya API DOKU sandbox yang boleh dihubungi. Route `/__qa/*` tidak termasuk entry produksi. Entry ini tidak boleh di-deploy ke Worker produksi.

Remote QA membuat invoice DOKU sandbox sungguhan, lalu mensimulasikan status paid melalui hook QA terautentikasi. Tidak ada pembayaran uang nyata atau pengiriman email/customer gift produksi. Signature callback dan retry diuji terpisah menggunakan fixture lokal. Setelah QA, deployment sandbox dikembalikan ke versi baseline; verifikasi memakai binding pada versi aktif, karena `/settings` dapat menunjuk konfigurasi upload yang lebih baru dan tidak aktif.

Rilis gateway, storefront, dan frontend Letter sudah diizinkan oleh Aldo. Versi gateway produksi rilis ini: `1ee44d78-109d-4b5d-bbf4-a0fc71a5c6af`; baseline sebelumnya tetap tersedia untuk rollback. Simpan metadata order yang sudah terbayar saat rollback. Tidak ada migration atau transaksi produksi baru dalam proses verifikasi.
