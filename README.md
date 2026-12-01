# CloudDrive — Google Drive clone (Azure Blob Storage)

Static HTML/CSS/JS frontend, talks directly to Azure Blob Storage over its REST API using a container SAS token. No backend server.

## Setup

1. **Storage account + container**: already have these (per assignment). Note the account name and container name.

2. **Generate a container SAS token** (Azure Portal → Storage Account → Containers → your container → *Generate SAS*):
   - Permissions: **Read, Write, Delete, List**
   - Expiry: whatever your lab window needs
   - Copy the generated **query string** (starts with `?sv=...`)

3. **Enable CORS** on the storage account (Portal → Storage Account → Resource sharing (CORS) → Blob service):
   - Allowed origins: `*` (or your specific origin, e.g. `http://localhost:5500`)
   - Allowed methods: `GET, PUT, DELETE, HEAD, OPTIONS`
   - Allowed headers: `*`
   - Exposed headers: `*`
   - Max age: `3600`

   Without this the browser's PUT/DELETE calls will fail with CORS errors.

4. **Fill in `config.js`**:
   ```js
   const AZURE_CONFIG = {
     accountName: "yourstorageaccount",
     containerName: "yourcontainer",
     sasToken: "?sv=...&sig=...", // from step 2, keep the leading "?"
   };
   ```

5. Serve the folder over HTTP (opening `index.html` via `file://` won't work for fetch calls):
   ```bash
   python3 -m http.server 5500
   ```
   Open `http://localhost:5500`.

## Notes

- `config.js` contains a SAS token — don't commit real credentials or push this publicly. It's already gitignored.
- SAS tokens expire; regenerate in the Portal when yours does.
- Flat file list only (Azure Blob has no real folders — matches this scope).
