// desktop/main.cjs -- Electron main process for Clothing POS.
// Boots the Next.js standalone server as a hidden child process (Electron's
// own binary acting as plain Node via ELECTRON_RUN_AS_NODE) and opens a
// native desktop window on it. Shops need no Node.js and no commands.
//
// Per-shop config lives in pos-config.json NEXT TO THE EXE (created on
// first run), so ONE exe works for every shop:
//   { "SHOP_ID": "SHOP02",
//     "DB_JSON_URL": "https://pos-db-three.vercel.app/data/db.json",
//     "CONTROL_URL": "https://your-app.vercel.app" }
// No secrets are ever needed here -- the exe only reads the public db.json
// and asks the control server for first-time activation.
const { app, BrowserWindow, dialog, shell } = require("electron");
const { fork, spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const crypto = require("node:crypto");

const PRODUCT = "Clothing POS";
const PREFERRED_PORT = 3456;

const isDev = !app.isPackaged;
const projectRoot = isDev ? path.join(__dirname, "..") : null;
const serverJs = isDev
  ? path.join(projectRoot, ".next", "standalone", "server.js")
  : path.join(process.resourcesPath, "app", "server.js");

let win = null;
let child = null;
let quitting = false;
let restarts = 0;
let serverEnv = null;
let serverPort = 0;
let configBootInfo = null; // { cfg, from } — logged on every boot

app.setAppUserModelId("com.clothingpos.app");

/* -- shop configuration (pos-config.json) -------------------------------- */

const DEFAULT_CONFIG = {
  SHOP_ID: "",
  DB_JSON_URL: "https://pos-db-three.vercel.app/data/db.json",
  CONTROL_URL: "",
};

function readConfigFile(p) {
  try {
    // strip a UTF-8 BOM so configs saved by Windows Notepad still parse
    return JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
  } catch (e) {
    // a file that EXISTS but won't parse is worth shouting about — it is
    // silently replaced by the defaults otherwise (the "my edits do
    // nothing" mystery). Logged to pos-server.log on boot.
    try {
      if (fs.existsSync(p))
        console.error(`[config] WARNING: ${p} exists but could not be parsed (${e.message}) — check for missing commas/quotes`);
    } catch {}
    return null;
  }
}

function configCandidates() {
  const exeDir = path.dirname(process.execPath);
  const list = isDev
    ? [path.join(projectRoot, "pos-config.json")]
    : [path.join(exeDir, "pos-config.json")];
  // Read-only install dirs (e.g. Program Files) can't hold the config, so the
  // copy in userData is a FIRST-CLASS location: it must be READ too. It used
  // to be write-only, which made every launch overwrite the user's edits
  // with the defaults (SHOP_ID/CONTROL_URL mysteriously emptied).
  list.push(path.join(app.getPath("userData"), "pos-config.json"));
  return list;
}

function ensureConfig() {
  const candidates = configCandidates();
  // 1) use the first config that exists (next to the exe wins if both do)
  for (const p of candidates) {
    const cfg = readConfigFile(p);
    if (cfg) return { cfg, from: p };
  }
  // 2) first run anywhere: create one to edit — exe dir if writable,
  //    otherwise userData (always writable, so this always succeeds)
  for (const p of candidates) {
    try {
      fs.writeFileSync(p, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n");
      firstRunDialog(p);
      return { cfg: { ...DEFAULT_CONFIG }, from: `${p} (new defaults)` };
    } catch {
      /* read-only location — try the next candidate */
    }
  }
  return { cfg: { ...DEFAULT_CONFIG }, from: "built-in defaults" };
}

function firstRunDialog(file) {
  const open =
    dialog.showMessageBoxSync({
      type: "info",
      title: PRODUCT,
      message: "First run -- configuration created",
      detail:
        `A config file was created at:\n${file}\n\n` +
        "Open it, set SHOP_ID (e.g. SHOP02), save, then start the app again.",
      buttons: ["Open folder", "Continue"],
    }) === 0;
  if (open) shell.openPath(path.dirname(file));
}

/** signs the local shop login session -- generated once per machine, not a
 *  real secret (the shop owner owns this machine and their own session) */
function ensureSecret() {
  const f = path.join(app.getPath("userData"), "pos-secret.json");
  const j = readConfigFile(f);
  if (j?.ADMIN_JWT_SECRET) return j.ADMIN_JWT_SECRET;
  const s = crypto.randomBytes(32).toString("hex");
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ ADMIN_JWT_SECRET: s }, null, 2));
  } catch {
    /* if this fails the session just won't survive a restart */
  }
  return s;
}

/* -- server lifecycle ---------------------------------------------------- */

function freePort(preferred) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(0));
    srv.listen(preferred, "127.0.0.1", () => srv.close(() => resolve(preferred)));
  });
}
function anyPort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

function startServer() {
  const logFile = path.join(app.getPath("userData"), "pos-server.log");
  const log = fs.createWriteStream(logFile, { flags: "a" });
  log.write(`\n=== ${new Date().toISOString()} on 127.0.0.1:${serverPort} ===\n`);
  // effective config — the FIRST thing to check when activation misbehaves:
  // it shows WHICH pos-config.json was loaded and the values in force.
  if (configBootInfo) {
    log.write(`[config] loaded from: ${configBootInfo.from}\n`);
    log.write(
      `[config] SHOP_ID=${configBootInfo.cfg.SHOP_ID || "(empty)"}  ` +
        `DB_JSON_URL=${configBootInfo.cfg.DB_JSON_URL || "(not set)"}  ` +
        `CONTROL_URL=${configBootInfo.cfg.CONTROL_URL || "(not set)"}\n`,
    );
  }
  child = fork(serverJs, [], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      PORT: String(serverPort),
      HOSTNAME: "127.0.0.1",
      ...serverEnv,
    },
    silent: true,
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.on("exit", (code) => {
    child = null;
    if (quitting || code === 0) return;
    if (++restarts > 3) {
      dialog.showErrorBox(
        PRODUCT,
        `The POS server keeps stopping (code ${code}).\n` +
          `Log: ${logFile}`,
      );
      app.quit();
      return;
    }
    setTimeout(() => !quitting && startServer(), 1000);
  });
}

function killChild() {
  if (!child?.pid) return;
  if (process.platform === "win32") {
    // taskkill also ends any grandchild worker processes
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  } else {
    child.kill();
  }
}

function waitForServer(port, ms = 30000) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (Date.now() - t0 > ms) return reject(new Error("timeout"));
      const req = http.get(
        { host: "127.0.0.1", port, path: "/activation", timeout: 2000 },
        () => resolve(true),
      );
      req.on("timeout", () => req.destroy(() => retry()));
      req.on("error", retry);
    };
    const retry = () => setTimeout(attempt, 250);
    attempt();
  });
}

/* -- window --------------------------------------------------------------- */

function createWindow() {
  win = new BrowserWindow({
    width: 1366,
    height: 850,
    minWidth: 1024,
    minHeight: 700,
    autoHideMenuBar: true,
    show: false,
    title: PRODUCT,
    icon: path.join(__dirname, "icon.png"),
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.once("ready-to-show", () => win.show());
  win.loadURL(`http://127.0.0.1:${serverPort}/`);
  win.on("closed", () => {
    win = null;
  });
}

/* -- app bootstrap -------------------------------------------------------- */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    const { cfg, from } = ensureConfig();
    configBootInfo = { cfg, from };
    // string values from the config become server env (SHOP_ID, DB_JSON_URL,
    // CONTROL_URL ...); the generated session secret is the fallback.
    // Values are trimmed and stripped of stray quotes — the two classic
    // copy-paste accidents that break URLs in ways that are hard to see.
    serverEnv = {
      ADMIN_JWT_SECRET: ensureSecret(),
      ...Object.fromEntries(
        Object.entries(cfg)
          .map(([k, v]) => [
            k,
            typeof v === "string" ? v.trim().replace(/^"+|"+$/g, "") : v,
          ])
          .filter(([, v]) => typeof v === "string" && v),
      ),
    };
    serverPort = (await freePort(PREFERRED_PORT)) || (await anyPort());
    startServer();
    try {
      await waitForServer(serverPort);
    } catch {
      dialog.showErrorBox(
        PRODUCT,
        "The POS server did not start in time.\n" +
          `Log: ${path.join(app.getPath("userData"), "pos-server.log")}`,
      );
      app.quit();
      return;
    }
    createWindow();
  });

  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    quitting = true;
    killChild();
  });
}
