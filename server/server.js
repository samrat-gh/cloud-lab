// File bytes live in Azure Blob Storage (SAS token stays server-side);
// file metadata lives in PostgreSQL when DATABASE_URL is set, else the list comes from Blob.
import http from "node:http";
import { Readable } from "node:stream";
import pg from "pg";

const { AZURE_ACCOUNT, AZURE_CONTAINER, AZURE_SAS, DATABASE_URL, PORT = 3000, CORS_ORIGIN = "*" } = process.env;
if (!AZURE_ACCOUNT || !AZURE_CONTAINER || !AZURE_SAS) {
  console.error("Set AZURE_ACCOUNT, AZURE_CONTAINER, AZURE_SAS (see .env.example)");
  process.exit(1);
}

const db = DATABASE_URL ? new pg.Pool({ connectionString: DATABASE_URL }) : null;
await db?.query(`CREATE TABLE IF NOT EXISTS files (
  name TEXT PRIMARY KEY,
  size BIGINT NOT NULL,
  content_type TEXT,
  last_modified TIMESTAMPTZ NOT NULL DEFAULT now()
)`);
console.log(db ? "Metadata: PostgreSQL" : "Metadata: Blob listing (no DATABASE_URL)");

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

async function listFiles() {
  if (!db) return listBlobs();
  const { rows } = await db.query(
    `SELECT name, size::float8 AS size, last_modified AS "lastModified" FROM files ORDER BY last_modified DESC`
  );
  return rows;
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
    const files = await listFiles();
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(files));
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
    const body = await readBody(req);
    const contentType = req.headers["content-type"] || "application/octet-stream";
    const blob = await fetch(blobUrl(name), {
      method: "PUT",
      headers: { "x-ms-blob-type": "BlockBlob", "Content-Type": contentType },
      body,
    });
    if (!blob.ok) return res.writeHead(blob.status).end(blob.statusText);
    await db?.query(
      `INSERT INTO files (name, size, content_type) VALUES ($1, $2, $3)
       ON CONFLICT (name) DO UPDATE SET size = $2, content_type = $3, last_modified = now()`,
      [name, body.length, contentType]
    );
    return res.writeHead(201).end();
  }

  if (req.method === "DELETE") {
    const blob = await fetch(blobUrl(name), { method: "DELETE" });
    if (!blob.ok && blob.status !== 404) return res.writeHead(blob.status).end(blob.statusText);
    await db?.query("DELETE FROM files WHERE name = $1", [name]); // 404 blob: still drop stale row
    return res.writeHead(204).end();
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
