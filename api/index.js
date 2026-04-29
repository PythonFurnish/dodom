// Configuration for the Edge Runtime
export const config = { runtime: "edge" };

// Retrieve and sanitize the target domain from environment variables
const TARGET_BASE = (process.env.TARGET_DOMAIN || "").replace(/\/$/, "");

// Headers that should not be forwarded to the target (Hop-by-hop)
const STRIP_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "forwarded",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
]);

export default async function handler(req) {
  // Check if the target domain is properly configured
  if (!TARGET_BASE) {
    return new Response("Misconfigured: TARGET_DOMAIN is not set", { status: 500 });
  }

  try {
    // Parse the incoming URL to reconstruct the target destination
    const pathStart = req.url.indexOf("/", 8);
    const targetUrl = pathStart === -1 
      ? `${TARGET_BASE}/` 
      : `${TARGET_BASE}${req.url.slice(pathStart)}`;

    const outHeaders = new Headers();
    let clientIp = null;

    // Iterate through original headers to filter and map them
    for (const [key, value] of req.headers) {
      const lowerKey = key.toLowerCase();

      // Skip restricted headers and Vercel internal headers
      if (STRIP_HEADERS.has(lowerKey)) continue;
      if (lowerKey.startsWith("x-vercel-")) continue;

      // Capture the client IP from standard proxy headers
      if (lowerKey === "x-real-ip") {
        clientIp = value;
        continue;
      }
      if (lowerKey === "x-forwarded-for") {
        if (!clientIp) clientIp = value;
        continue;
      }

      outHeaders.set(key, value);
    }

    // Set the forwarded IP if it was captured
    if (clientIp) {
      outHeaders.set("x-forwarded-for", clientIp);
    }

    // Prepare request parameters
    const { method, body } = req;
    const hasBody = method !== "GET" && method !== "HEAD";

    // Perform the fetch request to the target server
    return await fetch(targetUrl, {
      method,
      headers: outHeaders,
      body: hasBody ? body : undefined,
      duplex: "half",    // Necessary for streaming request bodies in Edge
      redirect: "manual", // Prevent automatic following of redirects
    });

  } catch (err) {
    // Log the error and return a gateway error response
    console.error("Relay error:", err);
    return new Response("Bad Gateway: Tunnel Failed", { status: 502 });
  }
}