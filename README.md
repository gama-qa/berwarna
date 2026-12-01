# Berwarna

Berwarna is an Android-first prototype that helps people with color vision deficiency identify
the colors of everyday objects. Everything runs locally:

- an **Expo Go** app on the phone,
- a **FastAPI** backend on the laptop,
- a deterministic **Color Engine**,
- the **Qwen3-VL 2B** vision model through **Ollama**.

No cloud services or paid APIs are used.

The app's user interface is in Indonesian. These docs are in English.

## What you need (Windows)

| Tool | Version used | Check |
|---|---|---|
| Node.js | 24.x (SDK 58 needs ≥ 22.13) | `node --version` |
| Python | 3.12 | `python --version` |
| Ollama | 0.40.x | `ollama --version` |
| Expo Go | latest from the Play Store (must support SDK 58) | on the phone |

The phone and the laptop must be on the **same Wi-Fi network**.

## First-time setup

Open PowerShell in the project folder (`berwarna`).

```powershell
# 1. Local AI model (about 1.9 GB, needed once)
ollama pull qwen3-vl:2b

# 2. Backend
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
cd ..

# 3. Mobile app
cd mobile
npm install
cd ..
```

### Set the laptop's IP address for the phone

1. In PowerShell, run `ipconfig`.
2. Find the **IPv4 Address** of your Wi-Fi or Ethernet adapter, for example `192.168.1.68`.
3. Create `mobile\.env.local` (start by copying `mobile\.env.example`) with this line:

   ```
   EXPO_PUBLIC_API_BASE_URL=http://192.168.1.68:8000
   ```

If the IP address changes later, for example on another Wi-Fi network, you have two options:

- Edit `.env.local` and reload the app.
- In the app, go to **Beranda → Status server → Ubah alamat** and enter the new address.

## Run the demo

Use three PowerShell windows.

**Window 1: Ollama.** Ollama usually runs already in the system tray. Check it with:

```powershell
ollama list        # qwen3-vl:2b should appear
```

**Window 2: Backend**

```powershell
cd backend
.\.venv\Scripts\python -m uvicorn main:app --host 0.0.0.0 --port 8000
```

The first time this runs, Windows Firewall may ask whether to allow Python. Allow it on
**Private networks** only. To check the backend, open `http://<laptop-ip>:8000/health` in the
phone's browser. You should see `"status":"ok"`.

**Window 3: Mobile app**

```powershell
cd mobile
npx expo start
```

Open **Expo Go** on the Android phone and scan the QR code.

### First AI request

The first scan after starting loads the model into memory, which takes extra time. This laptop
has no usable GPU, so the model runs on the CPU. Expect roughly 20–90 seconds per explanation.
The color name itself appears within about a second, because it doesn't wait for the AI.

## Build an installable APK (no Expo Go needed)

This uses the local Android Studio SDK and JDK. No Expo account or cloud build is needed.

```powershell
cd mobile
powershell -ExecutionPolicy Bypass -File .\build-apk.ps1
```

The script writes **`Berwarna.apk`** to the project folder. Copy it to the phone (USB, Google
Drive, or WhatsApp to yourself), open it, and allow "install unknown apps". With USB debugging
on, `adb install -r Berwarna.apk` also works.

Notes:

- **Why a script:** this project lives in a long folder path. The C++ parts of the build go over
  Windows' 260-character path limit (`ninja: error: mkdir(...): No such file or directory`). The
  script temporarily maps a short drive letter (for example `B:`) to the project with `subst`,
  builds from there, and removes the mapping afterwards.
- The first build downloads Gradle and the Android libraries, which took about 30 minutes here.
  Later builds are much faster.
- The server address is read from `mobile\.env.local` **at build time**. If the laptop's IP
  changes, either rebuild, or change it in the app under **Beranda → Status server → Ubah alamat**.
- The backend must still be running on the laptop, and the phone must be on the same Wi-Fi.
- `app.json` enables `usesCleartextTraffic` through `expo-build-properties`. Without it, Android
  blocks `http://192.168.x.x` in installed apps; Expo Go allows it.
- The build is arm64 only (`buildArchs`), which covers virtually all phones from about 2017 on.
- The APK is signed with the debug key from the Expo template. That's fine for demos, but not
  for the Play Store.
- The app is Android-only. `npx expo start` → `w` (web) is not supported and shows a blank page.

## Tests

```powershell
cd backend
.\.venv\Scripts\python -m pytest          # unit and API tests (Ollama is mocked)
.\.venv\Scripts\python -m pytest -m live  # real-model test, needs Ollama and qwen3-vl:2b

cd ..\mobile
npx tsc --noEmit                          # TypeScript strict check
```

Actual results are recorded in [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Configuration

| Variable | Where | Default |
|---|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | `mobile/.env.local` | none (required) |
| `OLLAMA_BASE_URL` | `backend/.env` | `http://127.0.0.1:11434` |
| `OLLAMA_MODEL` | `backend/.env` | `qwen3-vl:2b` |
| `OLLAMA_TIMEOUT_SECONDS` | `backend/.env` | `120` |
| `OLLAMA_KEEP_ALIVE`, `OLLAMA_MAX_TOKENS`, `MAX_UPLOAD_MB`, `AI_IMAGE_MAX_SIDE` | `backend/.env` | see `backend/.env.example` |

## Troubleshooting

| Problem | What to do |
|---|---|
| The app says "Tidak dapat terhubung ke server" | Check that the backend is running with `--host 0.0.0.0`, that both devices are on the same Wi-Fi, and that the IP is correct. Also check Windows Firewall, and that the network is set to *Private*. |
| "AI lokal belum tersedia" | Run `ollama list`. If the model is missing, run `ollama pull qwen3-vl:2b`. Color identification still works in the meantime. |
| The explanation is labelled "Templat otomatis" | The AI timed out or failed. The measured color is still valid. You can raise `OLLAMA_TIMEOUT_SECONDS`. |
| "Kualitas gambar buruk" | Improve the lighting, avoid reflections, and keep a single color inside the box. |

## Project docs

- [docs/PRODUCT_SCOPE.md](docs/PRODUCT_SCOPE.md)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/API_SPEC.md](docs/API_SPEC.md)
- [docs/TEST_REPORT.md](docs/TEST_REPORT.md)
- [PROGRESS.md](PROGRESS.md)

Berwarna's screening is a demonstration and is **not** a medical diagnosis. Color names are
approximate, and camera colors depend on lighting.
