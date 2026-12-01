// URL of the server/ API. No secrets here.
// Local dev: separate server on :3000. Static Web Apps: App Service. VM (nginx) and Vercel (vercel.json rewrite) proxy /api: same origin.
const API_URL =
  ["localhost", "127.0.0.1"].includes(location.hostname) ? "http://localhost:3000"
  : location.hostname.endsWith(".azurestaticapps.net") ? "https://samrat-drive.azurewebsites.net"
  : "";
