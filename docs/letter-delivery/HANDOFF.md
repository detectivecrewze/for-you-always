# Handoff — add-on jasa kirim Letter dan demo Ribbon & Seal

Implementasi lokal dan pengujian sandbox telah dikerjakan sesuai keputusan Aldo, yang kemudian mengizinkan rilis produksi. Perubahan utama berada di worktree `codex/letter-delivery-addon`; perubahan frontend Letter berada di worktree `codex/letter-delivery-demos`. Checkout Desktop asli dan pekerjaan MP3 lainnya tidak digabungkan.

## Perilaku yang dihasilkan

- Satu Letter Terima Jadi per checkout. Checkbox **Tambah jasa kirim Rp10.000** kosong pada awalnya.
- Setelah dicentang, customer memilih Anonymous atau Perantara. Total Rp35.000 tanpa jasa dan Rp45.000 dengan jasa; harga diverifikasi server.
- Kontak penerima dan jadwal dilengkapi melalui WhatsApp admin setelah bayar. Jadwal dikonfirmasi admin; jika tidak dapat dilayani, tawarkan jadwal lain atau refund manual biaya jasa.
- Order Status, email, dan Atelier HQ menunjukkan jasa yang sudah dibayar. Template WhatsApp menyebut jasa lunas dan meminta rincian pengiriman, tanpa meminta pembayaran kedua.
- Self Edit dan produk lain tidak menampilkan add-on. Order lama tanpa metadata jasa tetap normal.
- Setiap template demo Letter menggunakan project showcase statis tersendiri pada ID `fya-demo-classic`, `fya-demo-airmail`, `fya-demo-ribbon`, dan `fya-demo-vintage`. Demo tidak membaca atau menulis KV customer. Gift customer tetap memakai jalur data dan renderer semula.

## Lokasi sumber

Storefront: `C:/Users/aldor/OneDrive/Desktop/Valentine-Platform/tmp/letter-delivery/storefront`.

Frontend Letter: `C:/Users/aldor/OneDrive/Desktop/letter-project/tmp/letter-delivery`.

Gateway pulihan dan tests: `integrations/doku-gateway/`. Baca README di folder tersebut untuk kontrak, baseline, serta batas pengujian. Repo asli gateway belum ditemukan; source pulihan mempunyai jejak versi Cloudflare dan tests parity terhadap bundle aktif.

## Verifikasi

- **75 tests gateway lulus**, meliputi parity katalog produksi/sandbox, nominal server, mode layanan, penolakan kombinasi tidak valid, idempotency, pembayaran, callback berulang, satu fulfillment, email, dan kompatibilitas order lama.
- **19 pemeriksaan browser checkout/demo lulus.** Browser Chrome: checkout desktop dan viewport 320, 390, 428, 768 px; checkbox aktif/nonaktif; validasi mode; ringkasan harga; Perantara/Anonymous; Self Edit; keranjang satu/dua Letter; dan produk DFY lain.
- Browser retry: mengganti layanan setelah error memakai key baru; retry dengan data yang sama mempertahankan key.
- Empat popup demo serta buka/tutup berulang dan Ribbon mobile diperiksa setelah loading/animasi selesai. URL customer pada empat renderer dan redirect lama dari Ribbon ke template tersimpan juga diperiksa dengan data fixture.
- Empat pemeriksaan API admin menggunakan schema D1 yang sama dan data fixture; UI admin serta pesan WhatsApp prepaid diperiksa tanpa mengirim pesan.
- DOKU sandbox menghasilkan tiga invoice: Rp35.000 tanpa jasa, Rp45.000 Anonymous, Rp45.000 Perantara. Status paid disimulasikan; tiga generator dan tiga email hanya ditangkap sebagai fixture. Bukan pembayaran nyata melalui kanal provider.
- Versi dan binding database produksi tetap baseline. Sandbox aktif sudah dikembalikan ke baseline setelah QA. Evidence ada pada JSON pendamping.
- Browser QA bukan pengujian pada iPhone/Safari fisik.

## Build dan rilis

Full production build dan TypeScript sudah lulus. Blocker baseline **`GIFT_BOX_ASSETS`** diperbaiki dengan menghapus satu kata `export` pada konstanta di halaman checkout Gift Box; tidak ada pemakai di luar file itu dan nilai aset/alur checkout tetap sama. Koreksi dicatat terpisah pada commit `8d8bc70`.

Gateway produksi telah dirilis pada versi `1ee44d78-109d-4b5d-bbf4-a0fc71a5c6af`; seluruh binding dan secret dipertahankan, tanpa migration atau perubahan data order. Hash bundle terpasang cocok dengan bundle hasil build yang diuji. Frontend Letter telah dirilis melalui commit `65eede2` sebelum storefront menunjuk URL demo baru.

Lint perubahan tidak mempunyai error. Ada warning lama pada halaman status dan dashboard yang tidak diubah di luar cakupan. Gateway pulihan dapat dibangun untuk entry produksi dan sandbox.

Layanan prepaid diproses melalui data order Atelier HQ. Studio Letter yang lama tetap mempertahankan fitur permintaan jasa mandiri untuk Self Edit; tidak ada flag lunas yang dipercaya hanya dari URL atau nilai total. Refund jasa manual tidak mengubah status seluruh invoice menjadi refunded.

## Screenshot

- [Checkbox Anonymous — desktop](screenshots/checkout-anonymous-desktop.png)
- [Checkbox Anonymous — mobile](screenshots/checkout-anonymous-mobile.png)
- [Ringkasan Rp45.000 — mobile](screenshots/checkout-review-mobile.png)
- [Status jasa sudah lunas](screenshots/order-status-prepaid-desktop.png)
- [Email konfirmasi prepaid](screenshots/email-prepaid.png)
- [Atelier HQ: Anonymous dan Perantara lunas](screenshots/admin-prepaid-desktop.png)
- [Popup Ribbon & Seal — desktop](screenshots/ribbon-demo-desktop.png)
- [Popup Ribbon & Seal — mobile](screenshots/ribbon-demo-mobile.png)

## Langkah rilis mendatang

Izin rilis sudah diberikan. Urutan rilis: gateway yang menerima metadata layanan, frontend Letter dengan demo khusus, lalu storefront. Verifikasi live tidak membuat order atau pembayaran nyata. Pemeriksaan admin terautentikasi yang membaca order customer belum dilakukan karena review persetujuan otomatis menolaknya; API admin dan UI prepaid sudah diuji terisolasi dengan fixture, sedangkan endpoint live dapat diperiksa tanpa credential untuk memastikan akses tetap ditolak.
