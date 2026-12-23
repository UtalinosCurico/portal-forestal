// El service worker (frontend/sw.js), con un navegador de mentira: que hace con
// señal, sin señal y con señal lenta.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const CODIGO = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "sw.js"), "utf8");
const ORIGEN = "https://portal.test";

const token = (datos) => `x.${Buffer.from(JSON.stringify(datos)).toString("base64url")}.x`;
const RODRIGO = token({ sub: "101", role: "JEFE_FAENA", equipo_id: 1 });
const PATRICIO = token({ sub: "104", role: "JEFE_FAENA", equipo_id: 2 });

function cajasDeMentira() {
  const cajas = new Map();
  const direccion = (pedido) => new URL(pedido.url || pedido, ORIGEN).href;
  const abrir = (nombre) => {
    if (!cajas.has(nombre)) {
      const guardado = new Map();
      cajas.set(nombre, {
        guardado,
        match: async (pedido) => guardado.get(direccion(pedido))?.clone(),
        put: async (pedido, respuesta) => {
          guardado.delete(direccion(pedido));
          guardado.set(direccion(pedido), respuesta);
        },
        delete: async (pedido) => guardado.delete(direccion(pedido)),
        keys: async () => [...guardado.keys()].map((url) => ({ url })),
      });
    }
    return cajas.get(nombre);
  };
  return { cajas, abrir };
}

/** `red(url)` contesta como el servidor; puede demorar o fallar. */
function levantar({ version = "bbbb2222", red }) {
  const { cajas, abrir } = cajasDeMentira();
  const oyentes = {};
  const mensajes = [];
  const pestana = { url: `${ORIGEN}/web#/inicio`, postMessage: (m) => mensajes.push({ ...m }), focus: async () => "enfocada" };
  const abiertas = [pestana];
  const direcciones = [];
  const pedir = async (pedido) => {
    const url = new URL(pedido.url || pedido, ORIGEN);
    direcciones.push(url.pathname + url.search);
    return red(url, pedido);
  };
  const caches = {
    open: async (nombre) => {
      const caja = abrir(nombre);
      caja.addAll = async (lista) => {
        const respuestas = await Promise.all(lista.map(async (url) => [url, await pedir(url)]));
        if (respuestas.some(([, r]) => !r.ok)) throw new TypeError("addAll");
        for (const [url, respuesta] of respuestas) await caja.put(url, respuesta);
      };
      return caja;
    },
    match: async (pedido) => {
      for (const caja of cajas.values()) {
        const respuesta = await caja.match(pedido);
        if (respuesta) return respuesta;
      }
      return undefined;
    },
    keys: async () => [...cajas.keys()],
    delete: async (nombre) => cajas.delete(nombre),
  };
  const self = {
    location: new URL(`${ORIGEN}/sw.js?v=${version}`),
    addEventListener: (tipo, accion) => (oyentes[tipo] = accion),
    skipWaiting: () => {},
    registration: { showNotification: async (titulo, opciones) => mensajes.push({ titulo, ...opciones }) },
    clients: {
      claim: async () => {},
      get: async () => pestana,
      matchAll: async () => abiertas,
      openWindow: async (url) => mensajes.push({ abrio: url }),
    },
  };
  // El reloj corre cien veces mas rapido: 4500 ms son 45.
  class RelojRapido extends Date {
    static now() {
      return Date.now() * 100;
    }
  }
  vm.runInNewContext(CODIGO, {
    self,
    caches,
    fetch: pedir,
    URL,
    Response,
    atob,
    Date: RelojRapido,
    setTimeout: (accion, ms) => setTimeout(accion, ms / 100),
  });

  const ocurrir = async (tipo, datos) => {
    const esperas = [];
    let respuesta;
    oyentes[tipo]({
      ...datos,
      waitUntil: (promesa) => esperas.push(promesa),
      respondWith: (promesa) => (respuesta = promesa),
    });
    return { respuesta: await respuesta, termine: () => Promise.all(esperas) };
  };
  const leer = (ruta, { de = RODRIGO, method = "GET", mode = "cors", desde = 0 } = {}) =>
    ocurrir("fetch", {
      clientId: "1",
      request: {
        url: new URL(ruta, ORIGEN).href,
        method,
        mode,
        headers: new Headers({
          ...(de && { Authorization: `Bearer ${de}` }),
          ...(desde && { "X-Portal-Desde": String(desde) }),
        }),
      },
    });
  return { cajas, abrir, mensajes, abiertas, direcciones, ocurrir, leer };
}

const json = (datos) => new Response(JSON.stringify(datos), { headers: { "Content-Type": "application/json" } });
const pagina = (version) => new Response(`<html data-app-version="${version}">`);
const demorar = (ms, valor) => new Promise((listo) => setTimeout(() => listo(valor), ms));

test("sin señal se muestra la ultima copia, con su fecha", async () => {
  let hay = true;
  const sw = levantar({
    red: async () => {
      if (!hay) throw new TypeError("sin red");
      return json({ data: [1] });
    },
  });
  const primera = await sw.leer("/api/solicitudes?bandeja=activas");
  assert.equal(primera.respuesta.headers.get("X-Portal-Guardado"), null);
  await primera.termine();

  hay = false;
  const { respuesta } = await sw.leer("/api/solicitudes?bandeja=activas");
  assert.deepEqual(await respuesta.json(), { data: [1] });
  assert.ok(Date.parse(respuesta.headers.get("X-Portal-Guardado")));
  await assert.rejects(sw.leer("/api/solicitudes?bandeja=cerradas"), /sin red/);
});

test("lo guardado por una persona no lo ve otra", async () => {
  let hay = true;
  const sw = levantar({
    red: async () => {
      if (!hay) throw new TypeError("sin red");
      return json({ data: "de Rodrigo" });
    },
  });
  await (await sw.leer("/api/notificaciones?limit=20")).termine();
  hay = false;
  await assert.rejects(sw.leer("/api/notificaciones?limit=20", { de: PATRICIO }), /sin red/);
  assert.equal((await sw.leer("/api/notificaciones?limit=20", { de: null })).respuesta, undefined);
});

test("con señal lenta entrega la copia, avisa si cambio y no vuelve a esperar tanto", async () => {
  let datos = { data: "viejo" };
  let demora = 0;
  const sw = levantar({ red: () => demorar(demora, json(datos)) });
  await (await sw.leer("/api/solicitudes/78")).termine();

  datos = { data: "nuevo" };
  demora = 120;
  const partida = Date.now();
  const lenta = await sw.leer("/api/solicitudes/78");
  assert.deepEqual(await lenta.respuesta.json(), { data: "viejo" });
  assert.ok(Date.now() - partida < 100, "no espero a la red");
  await lenta.termine();
  assert.deepEqual(sw.mensajes, [{ tipo: "fresco" }]);

  // Ya se sabe que la señal es mala: la siguiente espera menos.
  const otra = Date.now();
  await sw.leer("/api/solicitudes/78");
  assert.ok(Date.now() - otra < 35, `demoro ${Date.now() - otra}`);
});

test("recien guardado un cambio, espera a la red en vez de mostrar lo de antes", async () => {
  let red = () => json({ data: "antes" });
  const sw = levantar({ red: () => red() });
  await (await sw.leer("/api/solicitudes/78")).termine();

  // Ocho segundos: con señal asi de lenta normalmente se mostraria la copia.
  red = () => demorar(80, json({ data: "despues" }));
  const guardoAhora = { desde: Date.now() * 100 };
  const lenta = await sw.leer("/api/solicitudes/78", guardoAhora);
  assert.deepEqual(await lenta.respuesta.json(), { data: "despues" });
  await lenta.termine();
  assert.deepEqual(sw.mensajes, []);

  // Sin nada de señal, lo de antes es mejor que nada.
  red = async () => {
    throw new TypeError("sin red");
  };
  const { respuesta } = await sw.leer("/api/solicitudes/78", { desde: Date.now() * 100 });
  assert.deepEqual(await respuesta.json(), { data: "despues" });
});

test("si dos cosas cambian seguidas, el segundo aviso espera su turno y no se pierde", async () => {
  let vuelta = 0;
  let demora = 0;
  const sw = levantar({ red: () => demorar(demora, json({ data: (vuelta += 1) })) });
  for (const id of [78, 79]) {
    await (await sw.leer(`/api/solicitudes/${id}`)).termine();
  }
  demora = 60;
  await (await sw.leer("/api/solicitudes/78")).termine();
  assert.equal(sw.mensajes.length, 1);

  const primero = Date.now();
  const segunda = await sw.leer("/api/solicitudes/79");
  await segunda.termine();
  assert.equal(sw.mensajes.length, 2);
  assert.ok(Date.now() - primero > 150, "salio antes de tiempo");
});

test("escribir, los reportes, los usuarios y las fotos no pasan por aca", async () => {
  const sw = levantar({ red: async () => json({}) });
  for (const [ruta, method] of [
    ["/api/solicitudes", "POST"],
    ["/api/solicitudes/78", "PATCH"],
    ["/api/usuarios?estado=todos", "GET"],
    ["/api/reportes/consumo", "GET"],
    ["/api/solicitudes/78/mensajes/5/imagen", "GET"],
    ["/api/solicitudes/78/export-pdf", "GET"],
    ["/api/auth/me", "GET"],
  ]) {
    assert.equal((await sw.leer(ruta, { method })).respuesta, undefined, `${method} ${ruta}`);
  }
  assert.deepEqual(sw.direcciones, []);
});

test("una version se usa sin señal solo si quedo guardada entera", async () => {
  let publicada = "aaaa1111";
  let falla = "";
  let hay = true;
  const sw = levantar({
    red: async (url) => {
      if (!hay || url.pathname === falla) throw new TypeError("sin red");
      return url.pathname === "/web" ? pagina(publicada) : new Response(url.pathname);
    },
  });
  const guardar = async (version) =>
    (
      await sw.ocurrir("message", {
        data: {
          tipo: "guardar",
          version,
          direcciones: [`${ORIGEN}/v/${version}/js/a.js`, `${ORIGEN}/v/${version}/css/b.css`],
        },
      })
    ).termine();
  const abrirPagina = async () =>
    (await sw.leer("/web", { mode: "navigate", de: null })).respuesta.text();

  await guardar("aaaa1111");
  publicada = "bbbb2222";
  falla = "/v/bbbb2222/css/b.css";
  await guardar("bbbb2222");
  hay = false;
  assert.match(await abrirPagina(), /aaaa1111/);

  hay = true;
  falla = "";
  await guardar("bbbb2222");
  hay = false;
  assert.match(await abrirPagina(), /bbbb2222/);
  const { respuesta } = await sw.leer("/v/bbbb2222/js/a.js");
  assert.equal(await respuesta.text(), "/v/bbbb2222/js/a.js");
});

test("quedan dos versiones, y al activarse se va lo del portal anterior", async () => {
  let publicada = "";
  const sw = levantar({
    red: async (url) => (url.pathname === "/web" ? pagina(publicada) : new Response("x")),
  });
  sw.abrir("portal-fmn-shell-v38");
  sw.abrir("portal-fmn-data-v1");
  sw.abrir("portal-datos");
  await (await sw.ocurrir("activate", {})).termine();
  for (publicada of ["aaaa1111", "bbbb2222", "cccc3333"]) {
    await (
      await sw.ocurrir("message", { data: { tipo: "guardar", version: publicada, direcciones: [] } })
    ).termine();
  }
  assert.deepEqual([...sw.cajas.keys()].sort(), [
    "portal-datos",
    "portal-piezas-bbbb2222",
    "portal-piezas-cccc3333",
  ]);
});

test("tocar un aviso abre esa solicitud", async () => {
  const sw = levantar({ red: async () => json({}) });
  const tocar = async () =>
    (
      await sw.ocurrir("notificationclick", {
        notification: { close: () => {}, data: { url: "/web#/solicitudes/78" } },
      })
    ).termine();
  await tocar();
  assert.deepEqual(sw.mensajes, [{ tipo: "abrir", url: "/web#/solicitudes/78" }]);

  sw.abiertas.length = 0;
  await tocar();
  assert.deepEqual(sw.mensajes.at(-1), { abrio: "/web#/solicitudes/78" });
});

test("en desarrollo no guarda nada", async () => {
  const sw = levantar({ version: "local", red: async () => json({}) });
  assert.equal((await sw.leer("/api/solicitudes")).respuesta, undefined);
  assert.equal((await sw.leer("/v/local/js/a.js")).respuesta, undefined);
});
