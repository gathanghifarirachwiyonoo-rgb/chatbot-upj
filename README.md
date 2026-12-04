# Chatbot UPJ

Chatbot UPJ adalah purwarupa asisten tanya jawab berbahasa Indonesia untuk informasi publik Universitas Pembangunan Jaya (UPJ). Setiap pertanyaan diproses secara mandiri; jawaban model bukan sumber resmi universitas.

```mermaid
flowchart LR
    A["Browser · frontend statis di Vercel"] -->|POST /api/chat| B["FastAPI · Render"]
    B -->|POST /v1/chat/completions| C["vLLM · Modal"]
```

Layanan model menjalankan Qwen3-14B dengan adapter LoRA `upj-chatbot`. Hanya backend yang mengirim API key ke layanan model.

## Environment frontend dan backend

| Lokasi | Variabel | Kegunaan |
|---|---|---|
| Frontend / Vercel | `BACKEND_URL` | Origin publik backend Render, tanpa `/api`, path lain, atau query. Nilai ini terlihat oleh browser. |
| Backend / Render | `VLLM_API_KEY` | API key yang sama dengan Secret `vllm-secret` di Modal. Jangan taruh di frontend. |
| Backend / Render | `MODAL_ENDPOINT_URL` | URL HTTPS endpoint deployment Modal, tanpa `/v1` atau `/v1/chat/completions`. |
| Backend / Render | `MODEL_NAME` | `upj-chatbot` untuk adapter pada `models/deploy.py`. |
| Backend / Render | `ALLOWED_ORIGINS` | Daftar origin frontend yang diizinkan CORS, dipisah koma; tanpa path atau trailing slash. |

Contoh lokal tersedia di `frontend/.env.example` dan `backend/.env.example`. File `.env` asli tidak boleh di-commit. Jangan memasukkan kredensial ke environment frontend: file statis tidak memiliki tempat penyimpanan secret.

## Menjalankan lokal di Windows

Gunakan dua terminal dari root repository. Node.js 22.9+ diperlukan untuk build frontend; tidak ada dependensi npm atau bundler tambahan.

Siapkan Python, Node.js, dan endpoint Modal yang aktif. Jika belum memiliki endpoint, ikuti bagian [Deploy model di Modal](#deploy-model-di-modal) sebelum menjalankan backend.

### Terminal backend

```powershell
# Hanya jika virtual environment belum tersedia:
python -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt

# Hanya jika backend/.env belum tersedia; jangan menimpa kredensial yang sudah ada:
Copy-Item backend/.env.example backend/.env
# Isi VLLM_API_KEY dan MODAL_ENDPOINT_URL dengan konfigurasi Modal milikmu.

.\backend\.venv\Scripts\python.exe -m uvicorn backend.app:app --host 127.0.0.1 --port 8000 --reload
```

Backend: **http://127.0.0.1:8000/api/health**. Dokumentasi API: **http://127.0.0.1:8000/docs**. `/` pada backend bukan halaman chat dan mengembalikan 404.

Untuk lokal, gunakan `ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173` di `backend/.env`; kedua origin ini juga menjadi default jika variabel tidak diatur.

### Terminal frontend

```powershell
cd frontend
# Hanya jika frontend/.env belum tersedia:
Copy-Item .env.example .env
# BACKEND_URL=http://127.0.0.1:8000
npm run build
python -m http.server 5173 --bind 127.0.0.1 --directory dist
```

Buka **http://127.0.0.1:5173/**. Jalankan ulang `npm run build` dan muat ulang halaman setiap kali mengubah frontend atau URL backend. Layani hanya `dist/`, bukan direktori source yang berisi `.env`.

Build membaca `frontend/.env`; environment proses/hosting memiliki prioritas lebih tinggi. Hanya `BACKEND_URL` yang ditulis ke `dist/config.js`. Build menolak URL kosong, protokol selain HTTP(S), path selain `/`, kredensial, query, atau fragment; tidak ada fallback ke API Vercel lama.

## Deploy backend di Render

Gunakan Blueprint dari `render.yaml` di root repository, atau buat **Web Service** secara manual dengan pengaturan berikut:

| Pengaturan | Nilai |
|---|---|
| Root Directory | `backend` |
| Runtime | Python |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn app:app --host 0.0.0.0 --port $PORT` |
| Health Check Path | `/api/health` |

Di **Environment** Render, atur `VLLM_API_KEY`, `MODAL_ENDPOINT_URL`, `MODEL_NAME=upj-chatbot`, dan `ALLOWED_ORIGINS=https://jay-ai-smoky.vercel.app` jika domain frontend tersebut masih digunakan. Gunakan domain frontend milikmu yang sebenarnya. Untuk beberapa origin, pisahkan dengan koma; tambahkan domain preview satu per satu jika memang perlu diizinkan. Wildcard tidak diizinkan.

Render memasang dependensi langsung dari `backend/requirements.txt`, termasuk paket `python-dotenv` yang menyediakan import `dotenv`. Tidak ada `pyproject.toml` atau manifest dependensi backend di root yang bersaing dengan daftar tersebut.

Setelah deployment siap, simpan URL HTTPS service Render dan buka URL itu dengan `/api/health`. Respons `ok` hanya membuktikan backend berjalan, bukan model tersambung. Periksa `/docs` untuk kontrak API. Perubahan environment backend memerlukan deployment/restart service.

## Deploy frontend di Vercel

Pada project Vercel yang digunakan untuk frontend:

| Pengaturan | Nilai |
|---|---|
| Root Directory | `frontend` |
| Framework Preset | Other |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Node.js | 22.x |

`frontend/vercel.json` sudah menyimpan konfigurasi build statis. Hapus override lama untuk FastAPI, install command Python, atau routing backend pada dashboard. Frontend tidak membutuhkan Vercel Function atau rewrite `/api/chat`.

Di **Environment Variables**, isi `BACKEND_URL` dengan URL origin HTTPS service Render yang sudah dibuat. Jangan tambahkan `/api/chat`. Pilih scope Production/Preview yang sesuai dan deploy commit terbaru. File `.env` lokal tidak diunggah; Vercel menyediakan nilainya lewat environment saat build.

Tidak perlu menyimpan `VLLM_API_KEY`, `MODAL_ENDPOINT_URL`, atau `MODEL_NAME` di project frontend Vercel. Hapus konfigurasi secret backend lama dari project itu setelah backend dipindahkan ke Render. Nilai `BACKEND_URL` berubah hanya setelah frontend dibangun dan di-deploy ulang.

Pastikan domain frontend Vercel ada dalam `ALLOWED_ORIGINS` Render. Untuk menguji deployment, kirim satu pertanyaan lalu periksa DevTools → Network: request harus menuju **domain Render** pada `/api/chat`, bukan domain Vercel atau Modal. API key Modal tidak dikirim oleh browser.

## Menggunakan antarmuka

- Pilih contoh untuk mengisi input, atau tulis pertanyaan sendiri.
- Enter mengirim; Shift+Enter membuat baris baru. Pesan hanya whitespace tidak dapat dikirim.
- Batas 2.000 karakter Unicode; input tidak dipotong otomatis.
- Saat menunggu, input hanya-baca dan pengiriman ganda dinonaktifkan.
- Jawaban ditampilkan sebagai teks biasa, bukan HTML. Tidak ada streaming atau render Markdown.
- Salin jawaban memakai clipboard browser; gunakan HTTPS atau localhost.
- Jika request gagal, draft dipertahankan. Coba kirim lagi mengirim draft saat ini, tanpa retry otomatis.
- Bersihkan chat menghapus riwayat tampilan, tetapi mempertahankan draft.
- Tidak ada penyimpanan riwayat di browser atau server. Muat ulang halaman menghapus percakapan.
- Setiap request hanya membawa `{"message":"..."}`. Pertanyaan diproses mandiri, bukan percakapan multi-turn.

Backend menunggu model hingga 300 detik; frontend hingga 315 detik. Cold start Render dan Modal dapat menambah waktu tunggu. Periksa batas waktu dan kebijakan idle paket hosting yang digunakan. Jangan memasukkan data pribadi.

## Diagnosis dan batas keamanan

- `BACKEND_URL` kosong/tidak valid: build frontend gagal dengan pesan konfigurasi; perbaiki environment lalu build ulang.
- Error CORS: cocokkan scheme, hostname, dan port frontend dengan `ALLOWED_ORIGINS`; origin tidak memakai trailing slash. Restart backend setelah perubahan.
- `ModuleNotFoundError: dotenv`: periksa Build Command Render dan pastikan instalasi `backend/requirements.txt` selesai.
- HTTP 422: payload kosong, whitespace, terlalu panjang, atau field tidak sesuai kontrak.
- HTTP 502/503/504 atau 500: periksa Logs Render, lalu Logs Modal jika request sudah mencapai model. Pesan frontend tidak menampilkan traceback atau secret.
- Health check bukan pengujian inferensi. Jawaban nyata, ketepatan informasi UPJ, serta cold start harus diverifikasi terhadap model yang aktif setelah deployment.

CORS membatasi akses JavaScript browser, **bukan autentikasi atau rate limit**. Backend publik masih bisa dipanggil klien non-browser dan memakai kuota model. PoC ini belum menyediakan perlindungan tersebut; jangan menganggap allowlist CORS sebagai pengamanan layanan produksi.

## Struktur

- `backend/app.py`: API FastAPI, CORS allowlist, dan klien model; tidak bergantung pada file frontend.
- `backend/requirements.txt`: dependensi Python untuk lokal dan Render.
- `backend/.env.example`: contoh konfigurasi backend tanpa secret asli.
- `render.yaml`: Blueprint service backend Render.
- `frontend/app.js`: state chat dan request ke URL backend hasil build.
- `frontend/build.mjs`: build statis dan konfigurasi URL backend publik.
- `frontend/.env.example`: contoh URL backend lokal.
- `frontend/vercel.json`: deployment frontend statis Vercel.
- `frontend/index.html`, `styles.css`, dan `assets/`: UI, font, dan ikon lokal.
- `models/deploy.py`: deployment model Modal yang terpisah.

Referensi: [Render FastAPI](https://render.com/docs/deploy-fastapi), [Blueprint Render](https://render.com/docs/blueprint-spec), [CORS FastAPI](https://fastapi.tiangolo.com/tutorial/cors/), [environment Node.js](https://nodejs.org/api/cli.html#--env-filefile).

## Uji API lokal

Setelah backend berjalan, jalankan dari PowerShell:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health

$body = @{ message = 'Apa saja program studi di UPJ?' } | ConvertTo-Json -Compress
Invoke-RestMethod http://127.0.0.1:8000/api/chat `
  -Method Post -ContentType 'application/json' -Body $body
```

`/api/health` mengembalikan `status: ok` tanpa memanggil model. `/api/chat` membutuhkan endpoint Modal aktif dan mengembalikan `answer`, `model`, `duration_seconds`, dan `truncated`.

## Deploy model di Modal

Untuk deployment pertama, pasang SDK dan login dari root repository:

```powershell
python -m pip install -r models/requirements.txt
python -m modal setup
```

Buat Secret bernama `vllm-secret` di dashboard Modal dengan key `VLLM_API_KEY`. Gunakan nilai yang sama di backend. Deploy model dengan:

```powershell
python -m modal deploy models/deploy.py
```

Salin URL HTTPS yang ditampilkan Modal ke `MODAL_ENDPOINT_URL` pada konfigurasi backend, tanpa `/v1`.

`--max-model-len` adalah batas gabungan prompt dan output, bukan jatah output saja. Model sekarang dikonfigurasi 32.768 token; backend tetap meminta maksimal 1.024 token output dan menerima maksimal 2.000 karakter Unicode. Batas lama 1.024 menyisakan nol ruang prompt ketika backend meminta 1.024 token output, sehingga bahkan pertanyaan pendek bisa ditolak HTTP 400.

Redeploy **model di Modal** diperlukan setelah mengubah `models/deploy.py`; restart backend saja tidak mengganti konfigurasi vLLM. Jika URL endpoint dan API key tetap sama, environment backend tidak perlu diubah. Periksa log startup Modal untuk kapasitas KV cache; konteks lebih panjang membutuhkan kapasitas cache GPU, dan kecukupan VRAM L40S belum diuji dari lingkungan lokal ini.

Referensi: [batas konteks vLLM](https://docs.vllm.ai/en/stable/cli/serve/#--max-model-len), [konfigurasi Qwen3-14B](https://huggingface.co/Qwen/Qwen3-14B/blob/main/config.json).
