// Arma frontend/prueba a partir de un commit del portal nuevo. Ver LEEME.md.
// Uso: node prueba/armar.js <commit>

const { execFileSync, execSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { build } = require("esbuild");

const commit = process.argv[2];
const RAIZ = path.join(__dirname, "..");
const SALIDA = path.join(RAIZ, "frontend", "prueba");
const SUSTITUTOS = path.join(__dirname, "sustitutos");

const temporal = fs.mkdtempSync(path.join(os.tmpdir(), "zona-de-prueba-"));
execSync(`git archive ${JSON.stringify(commit)} | tar x -C ${JSON.stringify(temporal)}`, { cwd: RAIZ });
const backend = path.join(temporal, "backend");
fs.symlinkSync(path.join(RAIZ, "backend", "node_modules"), path.join(backend, "node_modules"));

// ── Las pantallas ────────────────────────────────────────────────────────────

const VERSION = new Date().toISOString().replace(/\D/g, "").slice(0, 12);

/** Otras direcciones y otros nombres: nada se cruza con el portal real. */
const adaptar = (texto) =>
  texto
    .replaceAll("/v/__APP_VER__/", "/prueba/")
    .replaceAll("__APP_VER__", "prueba")
    .replaceAll('href="/web"', 'href="/prueba"')
    .replace(/(["'`])\/assets\//g, "$1/prueba/assets/")
    .replace(/(["'`])fmn([_-])/g, "$1prueba$2")
    .replaceAll('"portal-datos"', '"prueba-datos"')
    .replaceAll('"serviceWorker" in navigator', "false");

fs.rmSync(SALIDA, { recursive: true, force: true });
for (const carpeta of ["js", "css", "views", "assets"]) {
  fs.cpSync(path.join(temporal, "frontend", carpeta), path.join(SALIDA, carpeta), { recursive: true });
}
for (const nombre of fs.readdirSync(SALIDA, { recursive: true })) {
  if (/\.(js|css|html)$/.test(nombre)) {
    const archivo = path.join(SALIDA, nombre);
    fs.writeFileSync(archivo, adaptar(fs.readFileSync(archivo, "utf8")));
  }
}

const pagina = adaptar(fs.readFileSync(path.join(temporal, "frontend", "index.html"), "utf8"))
  .replace(/\n.*<link rel="manifest".*/, "")
  .replace(/\n.*<meta name="(mobile-web|apple-mobile-web)-app-capable".*/g, "")
  .replace(
    /<script type="module" src="[^"]*arranque\.js"><\/script>/,
    [
      `<link rel="stylesheet" href="/prueba/zona/zona.css?v=${VERSION}" />`,
      `<script defer src="/prueba/zona/servidor.js?v=${VERSION}"></script>`,
      `<script type="module" src="/prueba/zona/entrar.js?v=${VERSION}"></script>`,
    ].join("\n    ")
  )
  .replace("<body>", `<body>\n${fs.readFileSync(path.join(__dirname, "pagina", "zona.html"), "utf8")}`);
if (!pagina.includes("zona/entrar.js") || !pagina.includes("zona-barra")) {
  throw new Error("La página del portal cambió de forma: revisar armar.js");
}
fs.writeFileSync(path.join(SALIDA, "index.html"), pagina);

// ── El servidor y los datos ──────────────────────────────────────────────────

const zona = path.join(SALIDA, "zona");
fs.mkdirSync(zona);
for (const nombre of ["entrar.js", "zona.css"]) {
  fs.copyFileSync(path.join(__dirname, "pagina", nombre), path.join(zona, nombre));
}

const PROPIOS = ["express", "sqlite3", "jsonwebtoken", "path", "events"];
const NO_EXISTEN = ["pg", "web-push", "exceljs", "@anthropic-ai/sdk", "fs", "net", "crypto", "dotenv"];

build({
  entryPoints: [path.join(__dirname, "servidor.js")],
  outfile: path.join(zona, "servidor.js"),
  bundle: true,
  minify: true,
  platform: "browser",
  target: "es2020",
  legalComments: "none",
  nodePaths: [path.join(__dirname, "node_modules")],
  inject: [path.join(SUSTITUTOS, "global.js")],
  alias: { "http-error-del-portal": path.join(backend, "utils/httpError.js") },
  plugins: [
    {
      name: "sustitutos",
      setup({ onResolve }) {
        onResolve({ filter: /^portal\// }, ({ path: ruta }) => ({
          path: `${path.join(backend, ruta.slice("portal/".length))}.js`,
        }));
        onResolve({ filter: /config\/powerbiConfig$/ }, () => ({ path: path.join(SUSTITUTOS, "powerbi.js") }));
        onResolve({ filter: /^[@a-z]/ }, ({ path: ruta }) => {
          const nombre = ruta.replace(/^node:/, "");
          if (PROPIOS.includes(nombre)) {
            return { path: path.join(SUSTITUTOS, `${nombre}.js`) };
          }
          return NO_EXISTEN.some((n) => nombre === n || nombre.startsWith(`${n}/`))
            ? { path: path.join(SUSTITUTOS, "nada.js") }
            : undefined;
        });
      },
    },
  ],
})
  .then(() => {
    execFileSync(process.execPath, [path.join(__dirname, "sembrar.js"), temporal], {
      stdio: ["ignore", "ignore", "inherit"],
      env: { PATH: process.env.PATH, SQLITE_PATH: path.join(zona, "datos.bin") },
    });
    fs.rmSync(temporal, { recursive: true, force: true });
    console.log("Lista en frontend/prueba");
  })
  .catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
