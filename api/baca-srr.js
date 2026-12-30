import {
  MAX_IMAGE_PAYLOAD_BYTES,
  SRR_OCR_PROMPT,
  parseGeminiSrrResponse,
  validateScanRequestPayload,
} from '../src/lib/srrOcr.js';

const GEMINI_MODEL = 'gemini-2.5-flash-lite';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const GEMINI_TIMEOUT_MS = 25_000;

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
  res.end(JSON.stringify(payload));
}

function getHeader(req, name) {
  const headers = req?.headers;
  if (!headers || typeof headers !== 'object') return '';
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) {
      const value = headers[key];
      return Array.isArray(value) ? value.join(', ') : String(value ?? '');
    }
  }
  return '';
}

async function readJsonBody(req, maxBytes) {
  const contentLengthRaw = getHeader(req, 'content-length');
  if (contentLengthRaw) {
    const contentLength = Number(contentLengthRaw);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: 'Ukuran foto terlalu besar (maksimal 4 MB).',
      };
    }
  }

  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.byteLength > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: 'Ukuran foto terlalu besar (maksimal 4 MB).',
        };
      }
      try {
        return { ok: true, body: JSON.parse(req.body.toString('utf8')) };
      } catch {
        return { ok: false, status: 400, error: 'Body JSON tidak valid.' };
      }
    }

    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: 'Ukuran foto terlalu besar (maksimal 4 MB).',
        };
      }
      try {
        return { ok: true, body: JSON.parse(req.body) };
      } catch {
        return { ok: false, status: 400, error: 'Body JSON tidak valid.' };
      }
    }

    if (typeof req.body === 'object') {
      const approxBytes = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (approxBytes > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: 'Ukuran foto terlalu besar (maksimal 4 MB).',
        };
      }
      return { ok: true, body: req.body };
    }

    return { ok: false, status: 400, error: 'Body JSON tidak valid.' };
  }

  if (typeof req?.[Symbol.asyncIterator] !== 'function') {
    return { ok: false, status: 400, error: 'Body JSON kosong.' };
  }

  const chunks = [];
  let totalBytes = 0;

  try {
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: 'Ukuran foto terlalu besar (maksimal 4 MB).',
        };
      }
      chunks.push(buf);
    }
  } catch {
    return { ok: false, status: 400, error: 'Gagal membaca body request.' };
  }

  const rawText = Buffer.concat(chunks).toString('utf8').trim();
  if (!rawText) {
    return { ok: false, status: 400, error: 'Body JSON kosong.' };
  }

  try {
    return { ok: true, body: JSON.parse(rawText) };
  } catch {
    return { ok: false, status: 400, error: 'Body JSON tidak valid.' };
  }
}

export default async function handler(req, res) {
  if (req?.method !== 'POST') {
    return sendJson(
      res,
      405,
      { error: 'Method tidak diizinkan. Gunakan POST.' },
      { Allow: 'POST' }
    );
  }

  const contentType = getHeader(req, 'content-type').toLowerCase();
  if (!contentType.includes('application/json')) {
    return sendJson(res, 415, {
      error: 'Content-Type harus application/json.',
    });
  }

  const bodyResult = await readJsonBody(req, MAX_IMAGE_PAYLOAD_BYTES);
  if (!bodyResult.ok) {
    return sendJson(res, bodyResult.status, { error: bodyResult.error });
  }

  const validation = validateScanRequestPayload(bodyResult.body, {
    maxBytes: MAX_IMAGE_PAYLOAD_BYTES,
  });
  if (!validation.ok) {
    return sendJson(res, validation.status, { error: validation.error });
  }

  const apiKey =
    typeof process.env.GEMINI_API_KEY === 'string'
      ? process.env.GEMINI_API_KEY.trim()
      : '';
  if (!apiKey) {
    return sendJson(res, 503, { error: 'fitur baca otomatis belum aktif' });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  let geminiResponse;
  try {
    geminiResponse = await fetch(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: SRR_OCR_PROMPT },
              {
                inline_data: {
                  mime_type: validation.mime_type,
                  data: validation.image_base64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeoutId);
    const isTimeout = err?.name === 'AbortError';
    return sendJson(res, 502, {
      error: isTimeout
        ? 'Waktu baca otomatis habis. Coba lagi atau isi manual.'
        : 'Gagal menghubungi layanan baca otomatis. Silakan isi manual.',
    });
  } finally {
    clearTimeout(timeoutId);
  }

  if (geminiResponse.status === 429) {
    return sendJson(res, 429, {
      error: 'kuota baca otomatis habis, isi manual saja',
    });
  }

  if (!geminiResponse.ok) {
    let errBody = null;
    try {
      errBody = await geminiResponse.json();
    } catch {
      errBody = null;
    }

    if (errBody?.error?.status === 'RESOURCE_EXHAUSTED') {
      return sendJson(res, 429, {
        error: 'kuota baca otomatis habis, isi manual saja',
      });
    }

    return sendJson(res, 502, {
      error: `Layanan baca otomatis bermasalah (${geminiResponse.status} ${errBody?.error?.status || ''}). Silakan isi manual.`,
    });
  }

  let geminiPayload;
  try {
    geminiPayload = await geminiResponse.json();
  } catch {
    return sendJson(res, 502, {
      error: 'Respons layanan baca otomatis bukan JSON valid. Silakan isi manual.',
    });
  }

  const parsed = parseGeminiSrrResponse(geminiPayload);
  if (!parsed.ok) {
    return sendJson(res, 502, { error: parsed.error });
  }

  return sendJson(res, 200, parsed.data);
}
