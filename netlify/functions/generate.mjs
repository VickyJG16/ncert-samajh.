const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const MAX_BODY_BYTES = 5.7 * 1024 * 1024;

function response(statusCode, body) {
  return new Response(JSON.stringify(body), {
    status: statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

function normalizePart(part) {
  if (!part || typeof part !== "object") throw new Error("Invalid AI request part.");
  if (typeof part.text === "string") return { text: part.text.slice(0, 200000) };

  const inline = part.inline_data || part.inlineData;
  if (inline && typeof inline.data === "string") {
    const mimeType = inline.mime_type || inline.mimeType || "";
    const allowed = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(mimeType)) throw new Error("Only PDF, JPEG, PNG, and WebP uploads are supported.");
    if (!/^[A-Za-z0-9+/=\s]+$/.test(inline.data)) throw new Error("Invalid file data.");
    return { inlineData: { mimeType, data: inline.data.replace(/\s/g, "") } };
  }

  throw new Error("Unsupported AI request part.");
}

export default async (request) => {
  const method = request.method;
  if (method !== "POST") return response(405, { error: "Method not allowed." });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return response(503, { error: "GEMINI_API_KEY is not configured in Netlify environment variables." });

  const rawBody = await request.text();
  if (!rawBody) return response(400, { error: "Request body is required." });
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
    return response(413, { error: "The upload is too large for a Netlify Function. Keep the combined file size below 3.5 MB." });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return response(400, { error: "Request body must be valid JSON." });
  }

  if (typeof payload.prompt !== "string" || !payload.prompt.trim() || payload.prompt.length > 200000) {
    return response(400, { error: "A valid prompt is required." });
  }

  const requestedModel = typeof payload.model === "string" ? payload.model : DEFAULT_MODEL;
  if (!/^gemini-[a-z0-9.-]{2,80}$/i.test(requestedModel)) {
    return response(400, { error: "Invalid Gemini model name." });
  }

  let parts;
  try {
    const supplied = Array.isArray(payload.parts) ? payload.parts : [];
    if (supplied.length > 20) return response(413, { error: "Too many file parts in one request." });
    parts = supplied.map(normalizePart);
    parts.push({ text: payload.prompt });
  } catch (error) {
    return response(400, { error: error.message });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55000);

  try {
    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(requestedModel)}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.4,
            maxOutputTokens: 16000
          }
        }),
        signal: controller.signal
      }
    );

    const result = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const message = result?.error?.message || "Gemini request failed.";
      const status = [400, 401, 403, 404, 429, 503].includes(upstream.status) ? upstream.status : 502;
      return response(status, { error: { message } });
    }

    return response(200, result);
  } catch (error) {
    console.error("generate function error:", error);
    if (error.name === "AbortError") return response(504, { error: { message: "Gemini took too long to respond. Please retry." } });
    return response(502, { error: { message: "Could not connect to the Gemini API." } });
  } finally {
    clearTimeout(timeout);
  }
};

// Edge-enforced per-IP protection for the paid/quota-bearing AI endpoint.
export const config = {
  rateLimit: {
    action: "rate_limit",
    aggregateBy: "ip",
    windowSize: 60,
    windowLimit: 30
  }
};
