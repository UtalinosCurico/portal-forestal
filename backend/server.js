const path = require("path");
const fs = require("fs");
const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const helmet = require("helmet");

const { esProduccion } = require("./config/entorno");
const { POWERBI_POR_EMPRESA } = require("./config/powerbiConfig");
const { initDatabase } = require("./database/init");
const { initUserStore } = require("./services/userStore");
const { initOperationalStore } = require("./services/operationalPgStore");
const { startStaleSolicitudesJob } = require("./services/staleSolicitudesJob");
const authRoutes = require("./routes/auth");
const dashboardRoutes = require("./routes/dashboard");
const solicitudesRoutes = require("./routes/solicitudes");
const inventarioRoutes = require("./routes/inventario");
const equiposRoutes = require("./routes/equipos");
const empresasRoutes = require("./routes/empresas");
const usuariosRoutes = require("./routes/usuarios");
const reportesRoutes = require("./routes/reportes");
const powerbiRoutes = require("./routes/powerbi");
const enviosRoutes = require("./routes/envios");
const notificacionesRoutes = require("./routes/notificaciones");
const pushRoutes = require("./routes/push");
const adminRoutes = require("./routes/admin");
const aiRoutes = require("./routes/ai");
const feedbackRoutes = require("./routes/feedback");
const fallosClienteRoutes = require("./routes/fallosCliente");
const novedadesRoutes = require("./routes/novedades");
const searchRoutes = require("./routes/search");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandlers");
const { getStorageState } = require("./utils/storageMode");

const FRONTEND_DIR = path.join(__dirname, "..", "frontend");
const REQUEST_BODY_LIMIT = "6mb";
let appInstance = null;
let appInitPromise = null;

// Sitios que el portal puede mostrar dentro de un iframe: los informes de
// Power BI. Se leen de config/powerbiConfig.js, asi que si se cambia un enlace
// alla la politica lo sigue sola.
function origenesPermitidosEnIframe() {
  const origenes = new Set();
  for (const informe of Object.values(POWERBI_POR_EMPRESA)) {
    try {
      origenes.add(new URL(informe.src).origin);
    } catch {
      // Un enlace mal escrito no debe tumbar el servidor; ese informe no carga.
    }
  }
  return [...origenes];
}

// Encabezados de seguridad. El frontend lo entrega este mismo Express (/web y
// los estaticos), asi que la politica cubre la pagina y la API por igual.
// HSTS y nosniff quedan con los valores por defecto de helmet.
function crearEncabezadosDeSeguridad() {
  return helmet({
    contentSecurityPolicy: {
      // Solo las directivas de aca: sin las que helmet agrega por su cuenta.
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        // Todo sale de este mismo servidor: ni scripts, ni estilos, ni letras de
        // otros sitios. index.html no lleva scripts en linea (la version viaja
        // en data-app-version); los estilos en linea son las medidas de los
        // graficos.
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'"],
        frameSrc: origenesPermitidosEnIframe(),
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
    // COEP exigiria que el iframe de Power BI mandara encabezados que no manda:
    // lo dejaria en blanco.
    crossOriginEmbedderPolicy: false,
    frameguard: { action: "sameorigin" },
    // No "no-referrer": Power BI y los enlaces externos necesitan el origen.
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  });
}

// La version desplegada: los primeros ocho caracteres del commit en Vercel. Si
// ese dato faltara se usa la fecha, porque lo publicado con un nombre queda
// guardado en los equipos: "local" para siempre los dejaria pegados.
function versionDelPortal() {
  const commit = (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 8);
  if (commit) {
    return commit;
  }
  return process.env.VERCEL || process.env.NODE_ENV === "production"
    ? new Date().toISOString().slice(0, 10).replaceAll("-", "")
    : "local";
}

function createApp() {
  const app = express();

  // Primero que todo, para que tambien lleven los encabezados las respuestas
  // de CORS, los errores y el 404.
  app.use(crearEncabezadosDeSeguridad());
  app.use(cors());
  app.use(express.json({ limit: REQUEST_BODY_LIMIT }));
  app.use(bodyParser.urlencoded({ extended: true, limit: REQUEST_BODY_LIMIT }));

  // Con esto una pestaña abierta hace dias se entera de que hay una version
  // nueva y ofrece actualizar, sin recargarse sola.
  app.use("/api", (req, res, next) => {
    res.set("X-Portal-Version", versionDelPortal());
    next();
  });

  // Endpoints públicos.
  // Quien escribe la direccion a mano, sin /web, tambien llega al portal.
  app.get("/", (req, res) => {
    res.redirect(302, "/web");
  });
  app.use("/api/auth", authRoutes);

  // Endpoints protegidos con JWT y RBAC por ruta.
  app.use("/api/dashboard", dashboardRoutes);
  app.use("/api/solicitudes", solicitudesRoutes);
  app.use("/api/inventario", inventarioRoutes);
  app.use("/api/equipos", equiposRoutes);
  app.use("/api/empresas", empresasRoutes);
  app.use("/api/usuarios", usuariosRoutes);
  app.use("/api/reportes", reportesRoutes);
  app.use("/api/powerbi", powerbiRoutes);
  app.use("/api/envios", enviosRoutes);
  app.use("/api/notificaciones", notificacionesRoutes);
  app.use("/api/push", pushRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api/feedback", feedbackRoutes);
  app.use("/api/fallos-cliente", fallosClienteRoutes);
  app.use("/api/novedades", novedadesRoutes);
  app.use("/api/search", searchRoutes);

  // Frontend.
  //
  // index.html lleva el marcador __APP_VER__ con la version desplegada, y hay
  // que reemplazarlo ANTES de entregarlo. Por eso estas rutas van delante del
  // estatico: si express.static alcanzaba a servir el archivo, salia crudo, y
  // entonces la app declaraba una version distinta segun la URL por la que
  // entro cada persona. Con dos versiones dando vueltas el navegador cree que
  // hay un service worker nuevo en cada carga y la pantalla se recarga sola.
  function serveIndexWithVersion(req, res) {
    try {
      const html = fs.readFileSync(path.join(FRONTEND_DIR, "index.html"), "utf8")
        .replaceAll("__APP_VER__", versionDelPortal());
      // Siempre se pregunta por ella: es la que dice que version toca.
      res.set("Cache-Control", "no-cache");
      res.type("html").send(html);
    } catch {
      res.sendFile(path.join(FRONTEND_DIR, "index.html"));
    }
  }

  app.get(["/web", "/index.html"], serveIndexWithVersion);

  // Los archivos de cada version viven en su propia direccion
  // (/v/<version>/js/...): el navegador los guarda para siempre y un cambio
  // publicado nunca se mezcla con lo que quedo guardado. En Vercel los entrega
  // directo la ruta equivalente de vercel.json.
  const enVercel = Boolean(process.env.VERCEL_GIT_COMMIT_SHA);
  app.use(
    "/v/:version",
    express.static(FRONTEND_DIR, {
      index: false,
      immutable: enVercel,
      maxAge: enVercel ? "1y" : 0,
    })
  );
  app.use(express.static(FRONTEND_DIR, { index: false }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

async function initializeApp() {
  if (appInstance) {
    return appInstance;
  }

  if (!appInitPromise) {
    appInitPromise = (async () => {
      await initDatabase();
      await initUserStore();
      await initOperationalStore();
      startStaleSolicitudesJob();
      const storageState = getStorageState();
      if (storageState.lockUserMutations) {
        console.warn("[FMN] Seguridad activa:", storageState.message);
      }
      appInstance = createApp();
      return appInstance;
    })();
  }

  return appInitPromise;
}

async function startServer(port = 3000) {
  const app = await initializeApp();
  return app.listen(port, () => {
    console.log(`Servidor ejecutandose en http://localhost:${port}`);
    console.log(`Portal web disponible en http://localhost:${port}/web`);
    // Las cuentas de prueba solo existen para trabajar en local: en produccion
    // sus credenciales no se anuncian en el log.
    if (esProduccion()) {
      return;
    }
    console.log("Usuarios de prueba:");
    console.log("- ADMIN: admin@forestal.cl / Admin123!");
    console.log("- SUPERVISOR: supervisor@forestal.cl / Supervisor123!");
    console.log("- SUPERVISOR APOYO: secretaria@forestal.cl / Secretaria123!");
    console.log("- JEFE_FAENA: jefe@forestal.cl / Jefe123!");
    console.log("- OPERADOR: operador@forestal.cl / Operador123!");
  });
}

async function serverlessHandler(req, res) {
  const app = await initializeApp();
  return app(req, res);
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  startServer(port).catch((error) => {
    console.error("Error al iniciar el servidor:", error);
    process.exit(1);
  });
}

module.exports = serverlessHandler;
module.exports.createApp = createApp;
module.exports.startServer = startServer;

