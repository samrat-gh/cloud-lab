# CloudDrive — Google Drive clone (Azure Blob Storage)

```
client/   static HTML/CSS/JS frontend
server/   Node API (no dependencies) that proxies to Azure Blob Storage
```

The browser talks only to `server/`. The SAS token stays on the server.

## API

| Method | Path | |
|---|---|---|
| GET | `/api/files` | list files (JSON) |
| GET | `/api/files/:name` | download |
| PUT | `/api/files/:name` | upload (raw body) |
| DELETE | `/api/files/:name` | delete |

## Setup

1. **Generate a container SAS token** (Azure Portal → Storage Account → Containers → your container → *Generate SAS*) with **Read, Write, Delete, List**.

2. **Server** (Node 20.6+):
   ```bash
   cd server
   cp .env.example .env   # fill in account, container, SAS
   npm run dev            # http://localhost:3000
   ```

3. **Client**: set `API_URL` in `client/config.js` to the server URL, then serve it:
   ```bash
   cd client
   python3 -m http.server 5500
   ```
   Open `http://localhost:5500`.

No CORS rule on the storage account is needed now; the server sets CORS for the client. Set `CORS_ORIGIN` in `.env` to your client URL in production.

## Notes

- `server/.env` holds the SAS token and is gitignored. SAS tokens expire; regenerate in the Portal.
- Uploads are buffered in server memory, fine for lab-size files.
- Flat file list only (Azure Blob has no real folders).
