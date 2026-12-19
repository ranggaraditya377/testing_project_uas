# NODE-MART Kiosk — Pengujian Sistem (Vitest)

**Nama:** I Putu Arya Dipta Yudistira  
**NIM:** 2455011002  

Repository ini berisi implementasi **unit testing**, **parametrized testing**, **edge/boundary testing**, dan **mocking** menggunakan [Vitest](https://vitest.dev) untuk aplikasi kasir/kiosk **NODE-MART**.

> **Catatan pola uang:** Nilai uang direpresentasikan dalam satuan sen (integer) untuk menghindari masalah presisi floating-point JavaScript (misalnya `350` berarti `$3.50`).

## Struktur Project

```text
src/                              Kode sumber aplikasi yang diuji
├── products.js                   Katalog produk & validasi checksum barcode EAN-13
├── cart.js                       Keranjang belanja, batas qty, cek usia, subtotal
├── pricing.js                    Promo/kupon (termasuk tanggal expired), BOGO, pajak, poin loyalitas
├── payment.js                    Pembayaran tunai/kartu, kembalian, split payment, konversi toCents
├── terminal.js                   Simulasi terminal kartu + retry/idempotency
├── inventory.js                  Pencatatan stok barang (StockLedger)
├── receipt.js                    Pemformatan uang, paginasi, ID transaksi, cetak struk
└── errors.js                     Hierarki custom error (KioskError)

test/                             Kumpulan file pengujian
├── fixtures.js                   Data & helper bersama untuk pengujian
├── all-functions.test.js         Test case baru yang menguji seluruh function di src/
├── cart.demo.test.js             Demo unit test keranjang belanja
├── pricing.param.test.js         Demo parametrized test (it.each) & pembulatan
├── payment.edge.test.js          Demo edge/boundary testing pembayaran
├── receipt.demo.test.js          Demo golden-output struk & alur checkout
├── terminal.mock.demo.test.js    Demo mocking & spying (vi.fn / vi.spyOn)
├── inventory.bughunt.test.js     Pengujian batas stok (StockLedger)
└── practice/                     Test latihan yang sudah dilengkapi seluruhnya
    ├── products.practice.test.js
    ├── pricing.practice.test.js
    ├── receipt.practice.test.js
    └── terminal.practice.test.js
```

## Ringkasan Pengerjaan

1. **Perbaikan Bug Stok (`src/inventory.js`):**
   Memperbaiki kondisi batas pada `StockLedger.reserve` dari `qty >= available` menjadi `qty > available` agar pemesanan sejumlah tepat seluruh stok yang tersedia tetap berhasil.
2. **Melengkapi 37 Test Case di `test/practice/`:**
   Mengisi seluruh `it.todo(...)` pada `products.practice.test.js`, `pricing.practice.test.js`, `receipt.practice.test.js`, dan `terminal.practice.test.js`.
3. **Menambahkan Test Case Baru (`test/all-functions.test.js`):**
   Menguji seluruh class dan function yang diekspor di semua modul `src/`, termasuk:
   * Validasi promo/kupon sebelum, tepat pada, dan sesudah tanggal kedaluwarsa (`SUMMER`, `EXPIRED1`, `SAVE5`, `WELCOME10`, `HALFOFF`).
   * Validasi barcode EAN-13, manajemen keranjang, cek usia, dan batas maksimal per transaksi.
   * Perhitungan BOGO, pajak, poin loyalitas, konversi sen, pecahan kembalian, split payment, manajemen stok, format struk, serta retry/refund terminal kartu.

## Cara Menjalankan

1. **Install dependensi:**
   ```bash
   npm install
   ```
2. **Jalankan seluruh test:**
   ```bash
   npm test
   ```
   *(Di Windows PowerShell apabila `npm.ps1` diblokir Execution Policy, gunakan `npm.cmd test`.)*

3. **Hasil pengujian saat ini:**
   * **11 Test Files passed**
   * **252 Tests passed** (0 failed, 0 todo)

## Menjalankan Aplikasi CLI (Opsional)

```bash
npm run cli
```
Ketik `help` di dalam aplikasi untuk melihat daftar perintah kasir interaktif (`menu`, `scan`, `id`, `coupon`, `show`, `pay cash`, `pay card`, `refund`).
