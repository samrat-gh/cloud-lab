// Thin proxy to Azure Blob Storage. Holds the SAS token so the browser never sees it.
// No deps: node:http + fetch.
import http from "node:http";
import { Readable } from "node:stream";

const { AZURE_ACCOUNT, AZURE_CONTAINER, AZURE_SAS, PORT = 3000, CORS_ORIGIN = "*" } = process.env;
if (!AZURE_ACCOUNT || !AZURE_CONTAINER || !AZURE_SAS) {
  console.error("Set AZURE_ACCOUNT, AZURE_CONTAINER, AZURE_SAS (see .env.example)");
  process.exit(1);
}

const BASE_URL = `https://${AZURE_ACCOUNT}.blob.core.windows.net/${AZURE_CONTAINER}`;
const SAS = AZURE_SAS.replace(/^\?/, "");
const blobUrl = name => `${BASE_URL}/${encodeURIComponent(name)}?${SAS}`;

const unescapeXml = s => s.replace(/&(lt|gt|quot|apos|amp);/g, (_, e) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[e]));
const tag = (xml, name) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1] ?? "";

// ponytail: regex over Azure's fixed XML shape, single page (max 5000 blobs). Add NextMarker paging if container grows past that.
async function listBlobs() {
  const res = await fetch(`${BASE_URL}?restype=container&comp=list&${SAS}`);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const xml = await res.text();
  return [...xml.matchAll(/<Blob>([\s\S]*?)<\/Blob>/g)].map(([, b]) => ({
    name: unescapeXml(tag(b, "Name")),
    size: Number(tag(b, "Content-Length") || 0),
    lastModified: tag(b, "Last-Modified"),
  }));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks); // ponytail: buffers whole upload in memory; stream with Content-Length if files get large
}

async function handle(req, res) {
  res.setHeader("Access-Control-Allow-Origin", CORS_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "GET, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.writeHead(204).end();

  const { pathname } = new URL(req.url, "http://x");
  if (pathname === "/api/files" && req.method === "GET") {
    const blobs = await listBlobs();
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(blobs));
  }

  const m = pathname.match(/^\/api\/files\/(.+)$/);
  if (!m) return res.writeHead(404).end("Not found");
  const name = decodeURIComponent(m[1]);

  if (req.method === "GET") {
    const blob = await fetch(blobUrl(name));
    if (!blob.ok) return res.writeHead(blob.status).end(blob.statusText);
    res.writeHead(200, {
      "Content-Type": blob.headers.get("content-type") || "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    });
    return Readable.fromWeb(blob.body).pipe(res);
  }

  if (req.method === "PUT") {
    const blob = await fetch(blobUrl(name), {
      method: "PUT",
      headers: { "x-ms-blob-type": "BlockBlob", "Content-Type": req.headers["content-type"] || "application/octet-stream" },
      body: await readBody(req),
    });
    return res.writeHead(blob.ok ? 201 : blob.status).end(blob.ok ? "" : blob.statusText);
  }

  if (req.method === "DELETE") {
    const blob = await fetch(blobUrl(name), { method: "DELETE" });
    return res.writeHead(blob.ok ? 204 : blob.status).end(blob.ok ? "" : blob.statusText);
  }

  res.writeHead(405).end("Method not allowed");
}

http.createServer((req, res) =>
  handle(req, res).catch(err => {
    console.error(err);
    if (!res.headersSent) res.writeHead(502);
    res.end(err.message);
  })
).listen(PORT, () => console.log(`API on http://localhost:${PORT}`));
