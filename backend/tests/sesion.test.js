// La sesion en el navegador: lo que llega tarde no puede volver a abrirla.

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const modulo = (nombre) =>
  import(pathToFileURL(path.join(__dirname, "..", "..", "frontend", "js", "nucleo", nombre)));

const almacen = () => {
  const datos = new Map();
  return {
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => datos.set(clave, String(valor)),
    removeItem: (clave) => datos.delete(clave),
  };
};

/** Un token que vence en un minuto: al volver al portal hay que renovarlo. */
const porVencer = () => {
  const exp = Math.floor(Date.now() / 1000) + 60;
  return `x.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.x`;
};

test("cerrar sesion con una respuesta en camino no la vuelve a guardar", async (t) => {
  const respuestas = [];
  const pedidas = [];
  const oyentes = new EventTarget();
  const escuchar = {
    addEventListener: oyentes.addEventListener.bind(oyentes),
    dispatchEvent: oyentes.dispatchEvent.bind(oyentes),
  };
  Object.assign(globalThis, escuchar, {
    window: globalThis,
    document: { ...escuchar, hidden: false, documentElement: { dataset: {} } },
    localStorage: almacen(),
    sessionStorage: almacen(),
    fetch: (ruta) => {
      pedidas.push(String(ruta));
      return new Promise((responder) => respuestas.push(responder));
    },
  });
  const { estado } = await modulo("estado.js");
  const sesion = await modulo("sesion.js");
  t.after(() => sesion.borrarSesion());

  estado.token = porVencer();
  estado.user = { id: 1, rol: "OPERADOR" };
  sesion.guardarSesion();
  sesion.cuidarSesion(() => assert.fail("no hay a quien avisarle"));
  const renovacion = sesion.alVolverALaSesion();
  assert.deepEqual(pedidas, ["/api/auth/me", "/api/auth/refresh"]);

  sesion.borrarSesion();
  for (const responder of respuestas) {
    responder(Response.json({ status: "ok", token: "otro.token.x", user: { id: 1, rol: "ADMIN" } }));
  }
  await renovacion;
  await new Promise((listo) => setTimeout(listo, 20));

  assert.equal(estado.token, null);
  assert.equal(estado.user, null);
  assert.equal(localStorage.getItem("fmn_auth_session"), null);
  assert.equal(sessionStorage.getItem("fmn_auth_session"), null);
});
