'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ALLOWED_ORIGINS = (process.env.FRONTEND_ORIGIN || 'https://talabax-ai.onrender.com').split(',').map(x => x.trim()).filter(Boolean);
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const XAI_API_KEY = process.env.XAI_API_KEY || '';
const XAI_MODEL = process.env.XAI_MODEL || 'grok-4.7';
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const REQUIRE_TELEGRAM_AUTH = String(process.env.REQUIRE_TELEGRAM_AUTH || 'false').toLowerCase() === 'true';

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!origin || ALLOWED_ORIGINS.includes(origin)) {
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Telegram-Init-Data');
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 7 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      return cb(new Error('Faqat JPG, PNG yoki WEBP rasm yuborish mumkin.'));
    }
    cb(null, true);
  }
});
const aiLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'So‘rovlar limiti tugadi. 10 daqiqadan keyin qayta urinib ko‘ring.' }
});

const GEMINI_MODULES = new Set(['HandWrite AI','SlideMaker','SessionMaster','DocMaker','TestMaster','FlashCard','TranslateX','Summarizer','CitationAI','CV Maker']);
const GROK_MODULES = new Set(['AskAI','QuizAI','MathSolver','GrammarAI','OCR Scanner','ScheduleAI','Deadline','StudyPlanner','EssayWriter']);
const DUAL_MODULES = new Set(['Homework AI']);
const MODULE_HINTS = {
  'Homework AI': 'Solve the task step by step and check calculations carefully.',
  'OCR Scanner': 'Read and accurately transcribe all visible text in the image.',
  'MathSolver': 'Solve step by step and check the final result.',
  'QuizAI': 'Create a useful quiz with answers and short explanations.',
  'TranslateX': 'Translate naturally and faithfully, preserving meaning.',
  'Summarizer': 'Summarize only what is supported by the supplied material.'
};
const langName = code => ({ uz: 'Uzbek', ru: 'Russian', en: 'English' })[code] || 'Uzbek';
function makePrompt(moduleName, message, lang) {
  return 'You are TALABAX AI, a careful educational assistant. ' +
    (MODULE_HINTS[moduleName] || 'Help the student learn clearly and accurately; explain important steps.') +
    '\nReply in ' + langName(lang) +
    '. For unreadable image text, state that it is unreadable instead of guessing.\n\nStudent request:\n' +
    (message || 'Please analyze the attached image and explain it.');
}
async function providerError(response, provider) {
  const body = await response.text();
  let detail = body;
  try { const j = JSON.parse(body); detail = j.error?.message || j.message || body; } catch {}
  const err = new Error(provider + ' API error (' + response.status + '): ' + String(detail).slice(0, 400));
  err.status = response.status >= 400 && response.status < 500 ? 502 : 503;
  throw err;
}
async function askGemini(prompt, file) {
  if (!GEMINI_API_KEY) throw new Error('Gemini kaliti kiritilmagan. Render Environment’da GEMINI_API_KEY sozlang.');
  const parts = [{ text: prompt }];
  if (file) parts.push({ inline_data: { mime_type: file.mimetype, data: file.buffer.toString('base64') } });
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(GEMINI_MODEL) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.25, maxOutputTokens: 4096 } }),
      signal: AbortSignal.timeout(90000)
    });
  if (!response.ok) await providerError(response, 'Gemini');
  const data = await response.json();
  const answer = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('\n').trim();
  if (!answer) throw new Error('Gemini bo‘sh javob qaytardi. Model yoki API limitini tekshiring.');
  return answer;
}
async function askGrok(prompt, file) {
  if (!XAI_API_KEY) throw new Error('Grok kaliti kiritilmagan. Render Environment’da XAI_API_KEY sozlang.');
  let content = prompt;
  if (file) content = [
    { type: 'text', text: prompt },
    { type: 'image_url', image_url: { url: 'data:' + file.mimetype + ';base64,' + file.buffer.toString('base64'), detail: 'high' } }
  ];
  const response = await fetch('https://api.x.ai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + XAI_API_KEY },
    body: JSON.stringify({ model: XAI_MODEL, messages: [{ role: 'user', content }], temperature: 0.25, max_tokens: 4096 }),
    signal: AbortSignal.timeout(90000)
  });
  if (!response.ok) await providerError(response, 'Grok');
  const data = await response.json();
  const answer = data.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Grok bo‘sh javob qaytardi. Model yoki API limitini tekshiring.');
  return answer.trim();
}
function verifyTelegramInitData(initData) {
  if (!BOT_TOKEN || !initData) return false;
  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  if (!receivedHash) return false;
  params.delete('hash');
  const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k,v]) => k + '=' + v).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const hash = crypto.createHmac('sha256', secret).update(check).digest('hex');
  const a = Buffer.from(hash, 'hex'), b = Buffer.from(receivedHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  const authDate = Number(params.get('auth_date') || 0);
  return authDate > 0 && Math.abs(Date.now() / 1000 - authDate) < 86400;
}

app.get('/api/health', (_req, res) => res.json({
  ok: true,
  service: 'TALABAX AI API',
  providers: { gemini: Boolean(GEMINI_API_KEY), grok: Boolean(XAI_API_KEY) },
  imageUpload: true,
  telegramAuthRequired: REQUIRE_TELEGRAM_AUTH
}));
app.post('/api/ai/run', aiLimiter, upload.single('image'), async (req, res, next) => {
  try {
    const moduleName = String(req.body.module || '').trim();
    const message = String(req.body.message || '').trim().slice(0, 12000);
    const language = ['uz','ru','en'].includes(req.body.language) ? req.body.language : 'uz';
    const valid = GEMINI_MODULES.has(moduleName) || GROK_MODULES.has(moduleName) || DUAL_MODULES.has(moduleName);
    if (!valid) return res.status(400).json({ error: 'AI moduli topilmadi.' });
    if (!message && !req.file) return res.status(400).json({ error: 'Savol yozing yoki rasm yuboring.' });
    if (REQUIRE_TELEGRAM_AUTH && !verifyTelegramInitData(req.get('X-Telegram-Init-Data'))) {
      return res.status(401).json({ error: 'Telegram sessiyasi tasdiqlanmadi. Bot ichidan qayta oching.' });
    }
    const prompt = makePrompt(moduleName, message, language);
    let answer, provider;
    if (DUAL_MODULES.has(moduleName)) {
      if (!GEMINI_API_KEY || !XAI_API_KEY) return res.status(503).json({ error: 'Homework AI uchun GEMINI_API_KEY va XAI_API_KEY ikkalasi ham kerak.' });
      const draft = await askGrok(prompt, req.file);
      const checkPrompt = 'Independently verify this educational solution. Correct mistakes; do not simply approve it. Reply in ' +
        langName(language) + '.\n\nOriginal task: ' + (message || 'See the attached image.') +
        '\n\nGrok draft:\n' + draft;
      const checked = await askGemini(checkPrompt, req.file);
      answer = '1-BOSQICH — GROK YECHIMI\n' + draft + '\n\n2-BOSQICH — GEMINI TEKSHIRUVI\n' + checked;
      provider = 'Grok + Gemini';
    } else if (GEMINI_MODULES.has(moduleName)) {
      answer = await askGemini(prompt, req.file); provider = 'Gemini';
    } else {
      answer = await askGrok(prompt, req.file); provider = 'Grok';
    }
    return res.json({ ok: true, module: moduleName, provider, answer });
  } catch (error) { return next(error); }
});

// Public assets only. Never expose server.js, .env or package files.
for (const asset of ['/', '/manifest.webmanifest', '/sw.js', '/icon.svg']) {
  app.get(asset, (_req, res) => res.sendFile(path.join(__dirname, asset === '/' ? 'index.html' : asset.slice(1))));
}
app.use((req, res) => req.path.startsWith('/api/')
  ? res.status(404).json({ error: 'API route topilmadi.' })
  : res.status(404).send('Sahifa topilmadi.'));
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Rasm 7 MB dan katta.' : 'Rasm yuklanmadi.' });
  }
  // Log diagnostic details on Render without ever logging API keys or request headers.
  console.error('[TALABAX_REQUEST_ERROR]', { name: err.name, message: String(err.message || 'Unknown error').slice(0, 500), status: err.status || 500 });
  const status = err.status || (err.name === 'TimeoutError' || err.name === 'AbortError' ? 504 : 500);
  const message = status === 500 ? 'Server ichki xatosi. Render loglarini tekshiring.' : String(err.message || 'AI provayderida xatolik.').slice(0, 500);
  return res.status(status).json({ error: message });
});
app.listen(PORT, '0.0.0.0', () => console.log('TALABAX API listening on port ' + PORT));
