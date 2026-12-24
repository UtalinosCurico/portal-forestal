// Lo que se hizo sin señal y todavia no llega al servidor. Se guarda en el
// telefono (IndexedDB), asi que sobrevive a cerrar la app, y se envia en orden
// cuando la conexion vuelve. Lo que el servidor rechaza no se borra: queda aqui
// con el motivo, para no perder lo que la persona escribio.

import { apiRequest } from "./api.js";
import { estado } from "./estado.js";
import { emitir } from "./eventos.js";

// El nombre no se cambia: ahi puede haber pedidos esperando de antes.
const BASE = "prueba-offline";
const TABLA = "pending";

let enviando = false;

function abrir() {
  return new Promise((listo, fallo) => {
    const peticion = indexedDB.open(BASE, 1);
    peticion.onupgradeneeded = () => {
      if (!peticion.result.objectStoreNames.contains(TABLA)) {
        peticion.result.createObjectStore(TABLA, { keyPath: "id" });
      }
    };
    peticion.onsuccess = () => listo(peticion.result);
    peticion.onerror = () => fallo(peticion.error);
  });
}

async function enTabla(modo, accion) {
  const base = await abrir();
  try {
    return await new Promise((listo, fallo) => {
      const transaccion = base.transaction(TABLA, modo);
      const peticion = accion(transaccion.objectStore(TABLA));
      transaccion.oncomplete = () => listo(peticion.result);
      transaccion.onerror = () => fallo(transaccion.error);
      transaccion.onabort = () => fallo(transaccion.error);
    });
  } finally {
    base.close();
  }
}

/** Guarda una accion para enviarla despues. */
export async function guardarEnCola({ url, method, body, description }) {
  await enTabla("readwrite", (tabla) =>
    tabla.add({
      id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`,
      timestamp: Date.now(),
      usuario: estado.user?.id ?? null,
      url,
      method,
      body: body === undefined ? null : JSON.stringify(body),
      description,
    })
  );
  emitir("cola");
}

const quitar = (id) => enTabla("readwrite", (tabla) => tabla.delete(id));
const reescribir = (accion) => enTabla("readwrite", (tabla) => tabla.put(accion));

/**
 * La marca como intentada y la devuelve como estaba. Si ya no esta es que la
 * descartaron mientras salian las de adelante.
 */
const tomar = (id) =>
  enTabla("readwrite", (tabla) => {
    const lectura = tabla.get(id);
    lectura.onsuccess = () => lectura.result && tabla.put({ ...lectura.result, intentada: true });
    return lectura;
  });

export async function descartarDeCola(id) {
  await quitar(id);
  emitir("cola");
}

/** Vuelve a la fila una que el servidor habia rechazado. */
export async function reintentarDeCola(accion) {
  await reescribir({ ...accion, rechazo: null });
  emitir("cola");
}

/**
 * Las de quien tiene la sesion abierta: un telefono puede ser compartido. Las
 * que traen `rechazo` ya no se envian solas.
 */
export async function accionesDeCola() {
  try {
    const todas = await enTabla("readonly", (tabla) => tabla.getAll());
    return todas
      .filter(({ usuario }) => usuario === undefined || usuario === null || usuario === estado.user?.id)
      .sort((a, b) => a.timestamp - b.timestamp);
  } catch {
    // Navegacion privada o almacenamiento bloqueado: no hay cola que mirar.
    return [];
  }
}

// Rechazos que no se arreglan reintentando: una solicitud que ya no existe, un
// texto en conflicto. 401, 408 y 429 pueden resolverse solos, igual que los
// errores del servidor y los cortes, que no traen estado.
function esDefinitivo(error) {
  const codigo = Number(error?.status);
  return codigo >= 400 && codigo < 500 && ![401, 408, 429].includes(codigo);
}

async function enviarUnaPorUna() {
  const { epoca } = estado;
  let enviadas = 0;
  let huboCambios = false;
  for (const { id } of (await accionesDeCola()).filter(({ rechazo }) => !rechazo)) {
    let accion;
    try {
      accion = await tomar(id);
      if (!accion) {
        continue;
      }
      // Si entretanto salio esta persona y entro otra, lo que queda no es suyo.
      if (estado.epoca !== epoca) {
        break;
      }
      await apiRequest(accion.url, {
        method: accion.method,
        body: accion.body ?? undefined,
        // El intento anterior pudo llegar aunque la respuesta se perdiera.
        headers: accion.intentada ? { "X-Portal-Reenvio": "1" } : {},
      });
      await quitar(id);
      enviadas += 1;
    } catch (error) {
      if (!esDefinitivo(error)) {
        break;
      }
      await reescribir({ ...accion, rechazo: error.message });
      emitir("cola-rechazada", { descripcion: accion.description, mensaje: error.message });
    }
    huboCambios = true;
  }
  if (huboCambios) {
    emitir("cola");
  }
  return enviadas;
}

/**
 * Envia lo pendiente en orden y devuelve cuantas salieron. Ante un corte se
 * detiene y sigue otro dia; un rechazo se aparta y no frena a las de atras.
 */
export async function enviarCola() {
  if (enviando || !estado.token) {
    return 0;
  }
  enviando = true;
  try {
    // Con el portal abierto en dos pestañas, envia una sola.
    return navigator.locks
      ? await navigator.locks.request(BASE, { ifAvailable: true }, (turno) =>
          turno ? enviarUnaPorUna() : 0
        )
      : await enviarUnaPorUna();
  } finally {
    enviando = false;
  }
}
