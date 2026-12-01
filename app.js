// Talks directly to Azure Blob Storage's REST API using a container SAS token.
// No SDK, no backend — fetch() + native XML parsing is enough for list/upload/download/delete.

const BASE_URL = `https://${AZURE_CONFIG.accountName}.blob.core.windows.net/${AZURE_CONFIG.containerName}`;
const SAS = AZURE_CONFIG.sasToken; // includes leading "?"

const fileListEl = document.getElementById("fileList");
const emptyMsgEl = document.getElementById("emptyMsg");
const statusEl = document.getElementById("status");
const searchInput = document.getElementById("searchInput");
const fileInput = document.getElementById("fileInput");
const uploadBtn = document.getElementById("uploadBtn");

let allBlobs = [];

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.className = isError ? "status" : "status info";
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let i = -1;
  do { bytes /= 1024; i++; } while (bytes >= 1024 && i < units.length - 1);
  return `${bytes.toFixed(1)} ${units[i]}`;
}

async function listBlobs() {
  setStatus("Loading...");
  try {
    const res = await fetch(`${BASE_URL}?restype=container&comp=list${SAS.replace("?", "&")}`);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const xml = new DOMParser().parseFromString(await res.text(), "application/xml");
    allBlobs = [...xml.querySelectorAll("Blobs > Blob")].map(b => ({
      name: b.querySelector("Name").textContent,
      size: Number(b.querySelector("Properties > Content-Length")?.textContent || 0),
      lastModified: b.querySelector("Properties > Last-Modified")?.textContent || "",
    }));
    setStatus("");
    render(allBlobs);
  } catch (err) {
    setStatus(`Failed to load files: ${err.message}`, true);
  }
}

function render(blobs) {
  fileListEl.innerHTML = "";
  emptyMsgEl.hidden = blobs.length > 0;
  for (const blob of blobs) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="file-name">📄 ${escapeHtml(blob.name)}</td>
      <td>${formatBytes(blob.size)}</td>
      <td>${blob.lastModified ? new Date(blob.lastModified).toLocaleString() : ""}</td>
      <td class="row-actions">
        <button class="download">Download</button>
        <button class="delete">Delete</button>
      </td>`;
    tr.querySelector(".download").onclick = () => downloadBlob(blob.name);
    tr.querySelector(".delete").onclick = () => deleteBlob(blob.name);
    fileListEl.appendChild(tr);
  }
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function downloadBlob(name) {
  const a = document.createElement("a");
  a.href = `${BASE_URL}/${encodeURIComponent(name)}${SAS}`;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function deleteBlob(name) {
  if (!confirm(`Delete "${name}"?`)) return;
  try {
    const res = await fetch(`${BASE_URL}/${encodeURIComponent(name)}${SAS}`, { method: "DELETE" });
    if (!res.ok && res.status !== 202) throw new Error(`${res.status} ${res.statusText}`);
    await listBlobs();
  } catch (err) {
    setStatus(`Delete failed: ${err.message}`, true);
  }
}

async function uploadFile(file) {
  uploadBtn.disabled = true;
  setStatus(`Uploading ${file.name}...`);
  try {
    const res = await fetch(`${BASE_URL}/${encodeURIComponent(file.name)}${SAS}`, {
      method: "PUT",
      headers: {
        "x-ms-blob-type": "BlockBlob",
        "Content-Type": file.type || "application/octet-stream",
      },
      body: file,
    });
    if (!res.ok && res.status !== 201) throw new Error(`${res.status} ${res.statusText}`);
    setStatus("");
    await listBlobs();
  } catch (err) {
    setStatus(`Upload failed: ${err.message}`, true);
  } finally {
    uploadBtn.disabled = false;
  }
}

uploadBtn.onclick = () => fileInput.click();
fileInput.onchange = () => {
  if (fileInput.files[0]) uploadFile(fileInput.files[0]);
  fileInput.value = "";
};
searchInput.oninput = () => {
  const q = searchInput.value.toLowerCase();
  render(allBlobs.filter(b => b.name.toLowerCase().includes(q)));
};

listBlobs();
