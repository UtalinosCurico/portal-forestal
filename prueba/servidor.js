// El backend del portal nuevo, corriendo en el navegador sobre datos inventados.
// Las rutas y las reglas son las de verdad: "portal/..." es el codigo del commit
// con que se arma (ver armar.js).

const initSqlJs = require("sql.js/dist/sql-asm.js");
const express = require("express");
const { actual } = require("sqlite3");
const { notFoundHandler, errorHandler } = require("portal/middleware/errorHandlers");
const empresas = require("portal/services/empresasService");
const { refreshSession } = require("portal/services/authService");

const app = express();
app.post("/api/ai/chat", () => {
  throw Object.assign(new Error("PumAI no responde en la zona de prueba."), { statusCode: 400 });
});
app.use("/api/auth", require("portal/routes/auth"));
app.use("/api/dashboard", require("portal/routes/dashboard"));
app.use("/api/solicitudes", require("portal/routes/solicitudes"));
app.use("/api/inventario", require("portal/routes/inventario"));
app.use("/api/equipos", require("portal/routes/equipos"));
app.use("/api/empresas", require("portal/routes/empresas"));
app.use("/api/usuarios", require("portal/routes/usuarios"));
app.use("/api/reportes", require("portal/routes/reportes"));
app.use("/api/powerbi", require("portal/routes/powerbi"));
app.use("/api/notificaciones", require("portal/routes/notificaciones"));
app.use("/api/push", require("portal/routes/push"));
app.use("/api/feedback", require("portal/routes/feedback"));
app.use("/api/fallos-cliente", require("portal/routes/fallosCliente"));
app.use("/api/novedades", require("portal/routes/novedades"));
app.use("/api/search", require("portal/routes/search"));
app.use(notFoundHandler);
app.use(errorHandler);

const USTED = 200;

// Las fechas de datos.bin son del dia en que se armo: se corren hasta hoy.
function ponerAlDia(base) {
  const [[armada]] = base.exec("SELECT MAX(created_at) FROM solicitudes")[0].values;
  const dias = Math.floor((Date.now() - Date.parse(`${armada.replace(" ", "T")}Z`)) / 86_400_000);
  for (const [tabla] of base.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0].values) {
    const columnas = base.exec(`PRAGMA table_info(${tabla})`)[0].values.map(([, nombre]) => nombre);
    for (const columna of columnas.filter((nombre) => /_at$|^fecha_/.test(nombre))) {
      base.run(
        `UPDATE ${tabla} SET ${columna} = datetime(${columna}, '+${dias} days') WHERE ${columna} IS NOT NULL`
      );
    }
  }
}

/** Entra con su nombre y su rol, y parte con algunas solicitudes a su nombre. */
function sentar(base, { nombre, rol, equipo_id: equipo }) {
  const deOficina = ["ADMIN", "SUPERVISOR"].includes(rol);
  const suEquipo = [1, 2, 3, 4].includes(Number(equipo)) ? Number(equipo) : null;
  base.run(
    "INSERT INTO usuarios (id, nombre, email, password_hash, rol, equipo_id, activo) VALUES (?, ?, 'usted@prueba', '-', ?, ?, 1)",
    [USTED, nombre || "Usted", rol, suEquipo || (deOficina ? null : 1)]
  );
  if (!deOficina) {
    base.run("UPDATE solicitudes SET solicitante_id = ? WHERE equipo_id = ? AND id % 2 = 0", [USTED, suEquipo || 1]);
  }
}

async function abrir({ guardada, inicial, persona }) {
  const SQL = await initSqlJs();
  actual.base = new SQL.Database(guardada || inicial);
  if (!guardada) {
    ponerAlDia(actual.base);
    sentar(actual.base, persona);
  }
  await empresas.reload();
  return refreshSession(USTED);
}

function atender({ metodo, direccion, cabeceras, cuerpo }) {
  const url = new URL(direccion, "http://prueba");
  const query = {};
  for (const clave of new Set(url.searchParams.keys())) {
    const valores = url.searchParams.getAll(clave);
    query[clave] = valores.length > 1 ? valores : valores[0];
  }
  return new Promise((listo) => {
    const req = {
      method: metodo,
      originalUrl: url.pathname + url.search,
      path: url.pathname,
      baseUrl: "",
      params: {},
      query,
      headers: cabeceras,
      body: cuerpo,
      get: (nombre) => cabeceras[nombre.toLowerCase()],
      on() {},
      socket: {},
    };
    const res = {
      statusCode: 200,
      cabeceras: {},
      status(codigo) {
        this.statusCode = codigo;
        return this;
      },
      setHeader(nombre, valor) {
        this.cabeceras[nombre] = String(valor);
        return this;
      },
      send(datos) {
        listo({ estado: this.statusCode, cabeceras: this.cabeceras, cuerpo: datos });
      },
      json(datos) {
        this.setHeader("Content-Type", "application/json").send(JSON.stringify(datos));
      },
    };
    res.set = res.setHeader;
    res.end = res.send;
    app(req, res, () => res.status(404).json({ mensaje: "No encontrado" }));
  });
}

window.portalDePrueba = { abrir, atender, copia: () => actual.base.export() };
