# TALABAX AI — Mobile PWA + API

- Frontend: mobile-first interface, installable PWA, Telegram Mini App compatible.
- Images: camera/gallery upload (JPEG, PNG, WEBP), max 7 MB; processed in memory, not stored.
- API: Node.js + Express on Render.
- Homework AI: Grok produces a solution; Gemini independently checks it.
- API keys are server-side only.

## Render Web Service
Build: npm install
Start: npm start
Health: /api/health
Region: Frankfurt

## Environment variables
Set in Render Dashboard -> TALABAX AI Core -> Environment:
- GEMINI_API_KEY = Google Gemini API key
- GEMINI_MODEL = gemini-3.8-flash
- XAI_API_KEY = xAI API key
- XAI_MODEL = grok-4.7
- FRONTEND_ORIGIN = https://talabax-ai.onrender.com
- TELEGRAM_BOT_TOKEN = (optional, if enabling Telegram initData verification)
- REQUIRE_TELEGRAM_AUTH = false for first test; set true only after TELEGRAM_BOT_TOKEN is configured.

Never commit API keys to GitHub or enter them in frontend JavaScript.

PRO button is currently a UI placeholder; real payments are not enabled. Use guardian-approved merchant onboarding and verified server-side payment webhooks before accepting payments.
