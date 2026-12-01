# Berwarna — engineering notes for Claude

Berwarna is an Android-first accessibility prototype that helps people with color vision deficiency
identify the color of everyday objects (SDG 10). The Product Owner has limited programming experience;
Claude owns technical decisions, implementation, testing and docs.

## Non-negotiable constraints
- All AI runs locally: Ollama + `qwen3-vl:2b` (configurable via `OLLAMA_MODEL`). No paid/cloud AI APIs.
- No auth, no cloud deployment, no Supabase/Firebase/remote DB. AsyncStorage + local JSON only.
- No model training or fine-tuning. Free and open-source dependencies only.
- All user-facing text in natural Indonesian.
- Color identification must keep working when Ollama/the model is unavailable (deterministic fallback).
- The Color Engine (`backend/color_engine.py`) is the source of truth for the measured color.
  The AI only names the object and explains; it must never override the measured color.
  `ai_engine.py` rejects model output whose explanation doesn't mention the measured color.
- Fallback text must be labelled as a template, never presented as AI output.
- Screening is a labelled demonstration. Never classify users from it, never claim clinical accuracy.
  The disclaimer text in `mobile/constants/profiles.ts` is required verbatim.
- No fabricated confidence percentages; use quality levels `good | uncertain | poor`.
- Do not store captured images permanently (backend or phone). History stores metadata only.
- Ollama stays bound to 127.0.0.1; only FastAPI talks to it. Don't hardcode the dev IP in source.
- Never report mocked AI responses as real inference.

## Layout
- `backend/` FastAPI (`main.py`), Color Engine, AI engine, `colors.json` palette (62 colors), `tests/`.
- `mobile/` Expo SDK 58 + Expo Router (routes in `mobile/app/`), TypeScript strict.
- `docs/` product scope, architecture, API spec, test report. `PROGRESS.md` tracks phase status.

## Commands (Windows, PowerShell)
- Backend tests: `cd backend; .\.venv\Scripts\python -m pytest`
- Backend run: `cd backend; .\.venv\Scripts\python -m uvicorn main:app --host 0.0.0.0 --port 8000`
- Mobile typecheck: `cd mobile; npx tsc --noEmit`  · lint: `npx expo lint`
- Mobile run: `cd mobile; npx expo start` then scan the QR code with Expo Go.
- Add Expo packages with `npx expo install <pkg>` (SDK-compatible versions), never plain npm install.

## Expo SDK 58 notes (verified against docs, Dec 2026)
- Image manipulation: `ImageManipulator.manipulate(uri).resize(...).renderAsync()` then `saveAsync(...)`.
  `manipulateAsync` is deprecated.
- `useCameraPermissions()` returns a tuple; wait for `onCameraReady` before `takePictureAsync`.
- `Stack` no longer accepts `initialRouteName`; route files use `useRouter()`.
- `EXPO_PUBLIC_*` vars must be read with dot notation (`process.env.EXPO_PUBLIC_API_BASE_URL`).

Keep `PROGRESS.md` and `docs/` in sync with the code after each phase.
