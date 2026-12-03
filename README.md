# 🧇 Waffleman Legian — Static Website

Website statis (HTML5 + CSS3 + Vanilla JS) untuk **Waffleman Legian, Bali** dengan pencatatan order & booking tur otomatis ke **Google Spreadsheets** via Google Apps Script. Siap di-hosting di **GitHub Pages** / **Cloudflare Pages** — tanpa backend.

## 📁 Struktur

```
waffleman/
├── index.html            # Home: hero, best sellers, tourist banner, map, reviews
├── menu.html             # Menu lengkap + Add to Order
├── tours.html            # Paket tur Bali + modal booking + tourist info
├── contact.html          # Alamat, jam buka, map, WhatsApp, email, FAQ
├── components/
│   ├── header.html       # ✏️ Edit sekali → berlaku di semua halaman
│   └── footer.html       # ✏️ Edit sekali → berlaku di semua halaman
├── css/style.css
├── js/
│   ├── components.js     # Memuat header/footer via fetch()
│   ├── order-handler.js  # ⚙️ Konfigurasi + keranjang + checkout + booking
│   └── main.js           # Animasi, menu scrollspy, fallback gambar
└── google-apps-script/
    └── Code.gs           # Backend Google Sheets (Web App)
```

## ⚙️ Konfigurasi (bagian atas `js/order-handler.js`)

```js
const GOOGLE_SCRIPT_URL = "MASUKKAN_URL_WEB_APP_DISINI";
const WHATSAPP_NUMBER   = "6281234567890";           // tanpa + / spasi
const BUSINESS_EMAIL    = "hello@waffleman-bali.com";
```

Ganti juga nomor WhatsApp / email / alamat di `components/header.html`, `components/footer.html`, dan `contact.html`. Harga tur ada di objek `TOUR_PACKAGES`.

## 📊 Deploy Google Apps Script

1. Buat Google Spreadsheet baru → **Extensions › Apps Script**.
2. Paste isi `google-apps-script/Code.gs` → **Save**.
3. Pilih fungsi **`setup`** → **Run** → *Authorize* (membuat tab `Waffle_Orders` & `Tour_Bookings`).
4. **Deploy › New deployment** → tipe **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Salin **Web app URL** (`https://script.google.com/macros/s/.../exec`) → tempel ke `GOOGLE_SCRIPT_URL`.
6. Tes: buka URL tersebut di browser → muncul `{"status":"ok", ...}`.

> Setelah mengubah `Code.gs`: **Deploy › Manage deployments › Edit › Version: New version › Deploy**.

## 🔄 Alur Order

1. Pelanggan menambah item (tersimpan di `localStorage`) → isi checkout.
2. Klik **Order via WhatsApp/Email** → tombol loading → `POST` ke Apps Script.
3. Apps Script membuat ID (`WM-1001`, `TR-1001`…) dan mengembalikan `{ status: "success", orderId }`.
4. Jika gagal/timeout (6 dtk)/offline → kirim ulang via `no-cors` (server de-duplikasi via `clientRef`) dan pakai ID cadangan `WM-Wxxxxxx` — **pelanggan tidak pernah terblokir**.
5. WhatsApp / Email terbuka dengan pesan rapi → keranjang dikosongkan.

## 💻 Tes Lokal

Browser memblokir `fetch()` di `file://`, jadi saat HTML dibuka dengan double-click, header/footer diambil dari salinan cadangan yang tertanam di `js/components.js`. Setelah mengedit `components/header.html` atau `footer.html`, perbarui salinan itu dengan:

```bash
python3 tools/sync-components.py
```

Di hosting (GitHub Pages / Cloudflare) file `components/*.html` selalu dimuat langsung, jadi sync ini hanya untuk preview lokal. Alternatif terbaik: jalankan server lokal:

```bash
python3 -m http.server 8080
# buka http://localhost:8080
```

## 🖼️ Upload Foto (Format WebP)

Karena website ini statis (tanpa backend), foto disimpan di folder `images/` (`images/waffles/`, `images/tours/`, `images/hero/`) dalam format `.webp`.

**Cara termudah (tanpa install apa-apa):**
1. Buka `tools/webp-converter.html` di browser (cukup double-click).
2. Seret/pilih foto JPG atau PNG Anda → otomatis diubah ke `.webp` dan dikecilkan ukurannya.
3. Simpan hasil `.webp` ke folder `images/waffles/` (atau `images/tours/` / `images/hero/`).
4. Ganti `src="..."` pada `<img>` di HTML dengan path yang ditampilkan (misalnya `images/waffles/strawberry-waffle.webp`).

**Alternatif via Terminal** (jika sudah install `pip3 install pillow` atau `cwebp`):
```bash
python3 tools/convert-to-webp.py --delete-originals
```

## 🚀 Hosting

- **GitHub Pages:** push ke repo → Settings › Pages › Branch `main` / root.
- **Cloudflare Pages:** Connect repo → Framework: *None* → Build command kosong → Output: `/`.
