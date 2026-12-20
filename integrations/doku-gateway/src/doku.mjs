import { __name } from './helpers.mjs';
// src/doku.mjs
var API_ORIGIN = "https://api.doku.com";
var encoder = new TextEncoder();
var timestamp = /* @__PURE__ */ __name(() => (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d{3}Z$/, "Z"), "timestamp");
var base64 = /* @__PURE__ */ __name((bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))), "base64");
async function digest(body2) {
  return base64(await crypto.subtle.digest("SHA-256", encoder.encode(body2)));
}
__name(digest, "digest");
function components({ clientId, requestId, requestTimestamp, target, bodyDigest }) {
  const values = [
    `Client-Id:${clientId}`,
    `Request-Id:${requestId}`,
    `Request-Timestamp:${requestTimestamp}`,
    `Request-Target:${target}`
  ];
  if (bodyDigest !== void 0) values.push(`Digest:${bodyDigest}`);
  return values.join("\n");
}
__name(components, "components");
async function signature(secret, fields) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return `HMACSHA256=${base64(await crypto.subtle.sign("HMAC", key, encoder.encode(components(fields))))}`;
}
__name(signature, "signature");
function equal(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
__name(equal, "equal");
async function verifyNotification(request, rawBody, env) {
  const clientId = request.headers.get("Client-Id");
  const requestId = request.headers.get("Request-Id");
  const requestTimestamp = request.headers.get("Request-Timestamp");
  if (clientId !== env.DOKU_CLIENT_ID?.trim() || !requestId || requestId.length > 128 || !requestTimestamp || !Number.isFinite(Date.parse(requestTimestamp)) || Date.parse(requestTimestamp) > Date.now() + 3e5) return false;
  const expected = await signature(env.DOKU_SECRET_KEY.trim(), {
    clientId,
    requestId,
    requestTimestamp,
    target: new URL(request.url).pathname,
    bodyDigest: await digest(rawBody)
  });
  return equal(expected, request.headers.get("Signature"));
}
__name(verifyNotification, "verifyNotification");
async function dokuRequest(env, target, { body: body2, requestId = crypto.randomUUID() } = {}, fetchImpl = fetch) {
  if (env.DOKU_ENV !== "production") throw new Error("Production environment required");
  const fields = {
    clientId: env.DOKU_CLIENT_ID.trim(),
    requestId,
    requestTimestamp: timestamp(),
    target
  };
  if (body2 !== void 0) fields.bodyDigest = await digest(body2);
  const response = await fetchImpl(`${API_ORIGIN}${target}`, {
    method: body2 === void 0 ? "GET" : "POST",
    headers: {
      "Client-Id": fields.clientId,
      "Request-Id": requestId,
      "Request-Timestamp": fields.requestTimestamp,
      Signature: await signature(env.DOKU_SECRET_KEY.trim(), fields),
      ...body2 === void 0 ? {} : { "Content-Type": "application/json" }
    },
    ...body2 === void 0 ? {} : { body: body2 },
    // Workerd accepts manual/follow; never follow provider redirects to another host.
    redirect: "manual",
    signal: AbortSignal.timeout(15e3)
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}
__name(dokuRequest, "dokuRequest");
function validatePaymentUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".doku.com") && !["sandbox.doku.com", "staging.doku.com", "api-sandbox.doku.com"].includes(url.hostname) && !url.username && !url.password && (!url.port || url.port === "443");
  } catch {
    return false;
  }
}
__name(validatePaymentUrl, "validatePaymentUrl");


export { API_ORIGIN, encoder, timestamp, base64, digest, components, signature, equal, verifyNotification, dokuRequest, validatePaymentUrl };
