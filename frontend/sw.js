// El service worker: que el portal abra y se pueda leer con mala señal, y los
// avisos del celular. Se registra como /sw.js?v=<version>, asi cada version
// publicada instala el suyo. Nunca recarga la pagina.
//
//   Las piezas (/v/<version>/...)  no cambian: primero lo guardado.
//   La pagina (/web)               primero la red; si demora, la guardada.
//   Lo que se lee del servidor     primero la red; si demora, la ultima copia,
//                                  marcada para que la pantalla lo diga.
//   Lo que se escribe              no pasa por aca: sin señal lo guarda
//                                  js/nucleo/cola.js.

const VERSION = new URL(self.location.href).searchParams.get("v") || "local";

const PIEZAS = "portal-piezas-"; // una caja por version
const DATOS = "portal-datos"; // el mismo nombre esta en js/nucleo/instalacion.js

const ESPERA_PAGINA_MS = 3000;
// Un poco mas: el servidor puede venir despertando, y eso no es mala señal.
const ESPERA_DATOS_MS = 4500;
// Si la persona guardo algo despues de esa copia, verla pareceria que el cambio
// se deshizo: se espera bastante mas antes de recurrir a ella.
const ESPERA_TRAS_GUARDAR_MS = 12_000;
// Si la señal viene mala no se espera de nuevo en cada paso.
const ESPERA_CON_MALA_SENAL_MS = 800;
const LENTO_MS = 2500;
const MALA_SENAL_DURA_MS = 60_000;
const MAXIMO_DATOS = 150;
const ENTRE_AVISOS_MS = 20_000;

// Lo que vale la pena poder leer sin señal. Reportes y usuarios no quedan en el
// equipo de nadie, y las fotos pesan demasiado.
const CON_COPIA = [
  /^\/api\/solicitudes(\/resumen|\/productos-frecuentes|\/items\/pendientes|\/\d+(\/historial)?)?$/,
  /^\/api\/(notificaciones|empresas|dashboard|novedades)$/,
];

const PAGINAS = ["/", "/web", "/web/", "/index.html"];

const esperar = (ms) => new Promise((listo) => setTimeout(listo, ms));

let malaSenalHasta = 0;

const paciencia = (normal) => (Date.now() < malaSenalHasta ? ESPERA_CON_MALA_SENAL_MS : normal);

/**
 * Pide a la red y, si falla o demora mas de lo debido, entrega `copia()`. La red
 * sigue su camino: lo que llegue tarde igual se guarda.
 */
function redOCopia(red, espera, copia) {
  const partida = Date.now();
  let contesto = false;
  const anotar = (mala) => {
    malaSenalHasta = mala ? Date.now() + MALA_SENAL_DURA_MS : 0;
  };
  const deLaRed = red.then(
    (respuesta) => {
      contesto = true;
      anotar(Date.now() - partida > LENTO_MS);
      return respuesta;
    },
    () => copia()
  );
  const deLaCopia = esperar(espera).then(() => {
    if (contesto) {
      return deLaRed;
    }
    anotar(true);
    return copia();
  });
  return Promise.race([deLaRed, deLaCopia]);
}

// ── Instalar ─────────────────────────────────────────────────────────────────

self.addEventListener("install", () => self.skipWaiting());

/** Las cajas del portal anterior ("portal-fmn-...") ya no sirven. */
async function botarAntiguas() {
  const antiguas = (await caches.keys()).filter(
    (nombre) => nombre !== DATOS && !nombre.startsWith(PIEZAS)
  );
  await Promise.all(antiguas.map((nombre) => caches.delete(nombre)));
}

self.addEventListener("activate", (evento) => {
  evento.waitUntil(botarAntiguas().then(() => self.clients.claim()));
});

/**
 * Guarda una version completa para abrirla sin señal. La pagina se guarda al
 * final: una caja sin pagina esta a medias y no se usa.
 */
async function guardarVersion(version, direcciones) {
  const caja = await caches.open(PIEZAS + version);
  const faltan = [];
  for (const direccion of direcciones) {
    if (!(await caja.match(direccion))) {
      faltan.push(direccion);
    }
  }
  await caja.addAll(faltan);

  const pagina = await fetch("/web", { cache: "no-cache" });
  const texto = await pagina.clone().text();
  // Si justo se publico otra version, esa pagina pide piezas que aca no estan.
  if (!pagina.ok || !texto.includes(`data-app-version="${version}"`)) {
    return;
  }
  await caja.put("/web", pagina);

  // Quedan esta y la anterior, por si hay otra pestaña abierta con ella.
  const versiones = (await caches.keys()).filter((nombre) => nombre.startsWith(PIEZAS));
  const otras = versiones.filter((nombre) => nombre !== PIEZAS + version);
  await Promise.all(otras.slice(0, -1).map((nombre) => caches.delete(nombre)));
}

async function recortarDatos() {
  const caja = await caches.open(DATOS);
  const claves = await caja.keys();
  await Promise.all(
    claves.slice(0, Math.max(0, claves.length - MAXIMO_DATOS)).map((clave) => caja.delete(clave))
  );
}

self.addEventListener("message", (evento) => {
  const { tipo, version, direcciones } = evento.data || {};
  if (tipo === "guardar" && version) {
    evento.waitUntil(
      // Lo de botar va de nuevo: el service worker anterior pudo alcanzar a
      // escribir algo mientras se iba.
      Promise.all([
        guardarVersion(version, direcciones || []),
        recortarDatos(),
        botarAntiguas(),
      ]).catch(() => {
        // Sin espacio o sin señal a mitad de camino: se intenta la proxima vez.
      })
    );
  }
});

// ── La pagina y sus piezas ───────────────────────────────────────────────────

async function traerPieza(request, version) {
  const guardada = await caches.match(request);
  if (guardada) {
    return guardada;
  }
  const respuesta = await fetch(request);
  if (respuesta.ok) {
    const caja = await caches.open(PIEZAS + version);
    caja.put(request, respuesta.clone()).catch(() => {});
  }
  return respuesta;
}

/** La ultima version que quedo guardada entera. */
async function paginaGuardada() {
  const cajas = (await caches.keys()).filter((nombre) => nombre.startsWith(PIEZAS));
  for (const nombre of cajas.reverse()) {
    const pagina = await (await caches.open(nombre)).match("/web");
    if (pagina) {
      return pagina;
    }
  }
  return null;
}

async function traerPagina(request) {
  const red = fetch(request);
  const guardada = await paginaGuardada();
  if (!guardada) {
    return red;
  }
  return redOCopia(red, paciencia(ESPERA_PAGINA_MS), () => guardada);
}

// ── Los datos ────────────────────────────────────────────────────────────────

/**
 * Lo guardado es de una persona, no del equipo: un telefono puede pasar de mano
 * en mano. Se usa quien es, su rol y su equipo, no el token, que se renueva.
 */
function quienPide(request) {
  try {
    const [, cuerpo] = request.headers.get("Authorization").split(".");
    const { sub, id, role, equipo_id: equipo } = JSON.parse(
      atob(cuerpo.replaceAll("-", "+").replaceAll("_", "/"))
    );
    const persona = sub ?? id;
    return persona ? `${persona}-${role}-${equipo || 0}` : null;
  } catch {
    return null;
  }
}

function claveDe(request) {
  const quien = quienPide(request);
  if (!quien) {
    return null;
  }
  const url = new URL(request.url);
  url.searchParams.set("_de", quien);
  return url.href;
}

let ultimoAviso = 0;
const porAvisar = new Set();

/**
 * Se mostro la copia y despues llego algo distinto: la pantalla se pone al dia.
 * De a un aviso cada tanto, porque con la señal muy lenta la vuelta se repetiria
 * sin parar; el que llega antes de tiempo espera su turno, no se pierde.
 */
async function avisarFresco(clientId) {
  if (porAvisar.has(clientId)) {
    return;
  }
  porAvisar.add(clientId);
  await esperar(Math.max(0, ultimoAviso + ENTRE_AVISOS_MS - Date.now()));
  porAvisar.delete(clientId);
  ultimoAviso = Date.now();
  (await self.clients.get(clientId))?.postMessage({ tipo: "fresco" });
}

async function traerDatos(evento, clave) {
  const caja = await caches.open(DATOS);
  const copia = await caja.match(clave);
  const textoCopia = copia && copia.clone().text();
  const partida = Date.now();
  let seMostroLaCopia = false;

  const red = fetch(evento.request);
  const alGuardar = red.then(async (respuesta) => {
    if (!respuesta.ok) {
      return;
    }
    const texto = await respuesta.clone().text();
    await caja.put(
      clave,
      new Response(texto, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          // La hora en que se pidio: es hasta cuando esta al dia.
          "X-Portal-Guardado": new Date(partida).toISOString(),
        },
      })
    );
    if (seMostroLaCopia && texto !== (await textoCopia)) {
      await avisarFresco(evento.clientId);
    }
  });
  evento.waitUntil(alGuardar.catch(() => {}));

  if (!copia) {
    return red;
  }
  const mostrarLaCopia = () => {
    seMostroLaCopia = true;
    return copia;
  };
  const guardoAlgo = Number(evento.request.headers.get("X-Portal-Desde") || 0);
  const quedoAtras = Date.parse(copia.headers.get("X-Portal-Guardado")) <= guardoAlgo;
  return redOCopia(
    red,
    quedoAtras ? ESPERA_TRAS_GUARDAR_MS : paciencia(ESPERA_DATOS_MS),
    mostrarLaCopia
  );
}

// ── Que se atiende y como ────────────────────────────────────────────────────

self.addEventListener("fetch", (evento) => {
  const { request } = evento;
  const url = new URL(request.url);
  // En desarrollo no se guarda nada: siempre se ve el archivo recien cambiado.
  if (VERSION === "local" || request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  const [, version] = /^\/v\/([^/]+)\//.exec(url.pathname) || [];
  if (version) {
    evento.respondWith(traerPieza(request, version));
  } else if (request.mode === "navigate" && PAGINAS.includes(url.pathname)) {
    evento.respondWith(traerPagina(request));
  } else if (CON_COPIA.some((ruta) => ruta.test(url.pathname))) {
    const clave = claveDe(request);
    if (clave) {
      evento.respondWith(traerDatos(evento, clave));
    }
  }
});

// ── Avisos del celular ───────────────────────────────────────────────────────

self.addEventListener("push", (evento) => {
  let datos = {};
  try {
    datos = evento.data?.json() || {};
  } catch {
    datos = { body: evento.data?.text() };
  }
  evento.waitUntil(
    self.registration.showNotification(datos.title || "Portal de Solicitudes", {
      body: datos.body || "Hay un cambio en tus solicitudes",
      icon: "/assets/portal-icon-192.png?v=2",
      badge: "/assets/portal-aviso-96.png?v=2",
      data: { url: datos.url || "/web" },
      vibrate: [200, 100, 200],
      // Los de una misma solicitud se reemplazan: queda el ultimo.
      tag: datos.solicitudId ? `solicitud-${datos.solicitudId}` : "portal",
      renotify: true,
    })
  );
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const url = evento.notification.data?.url || "/web";
  evento.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const abierta = ventanas.find((ventana) => PAGINAS.includes(new URL(ventana.url).pathname));
      if (!abierta) {
        return self.clients.openWindow(url);
      }
      abierta.postMessage({ tipo: "abrir", url });
      return abierta.focus();
    })()
  );
});
