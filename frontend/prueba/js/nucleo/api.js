// Conversacion con el servidor. Todo pasa por aca: la sesion, la empresa
// activa, los reintentos y que los errores se lean en castellano.

import { estado, VERSION } from "./estado.js";
import { emitir } from "./eventos.js";

// La empresa activa acompaña a estas consultas para que cada pantalla muestre
// solo lo suyo. El resto (sesion, novedades, avisos al celular) no la necesita.
const CON_EMPRESA = [
  "/api/solicitudes",
  "/api/dashboard",
  "/api/reportes",
  "/api/notificaciones",
  "/api/equipos",
  "/api/search",
  "/api/ai",
  "/api/powerbi",
];

// Con mala señal una peticion puede quedar colgada para siempre. Subir una foto
// demora mas que leer, por eso los limites son distintos.
const ESPERA_LECTURA_MS = 25_000;
const ESPERA_ESCRITURA_MS = 60_000;

// Despues de guardar, una copia de antes mostraria el cambio como deshecho. Por
// un rato se le dice al service worker cuando fue el ultimo.
const RECIEN_GUARDADO_MS = 5 * 60_000;
let ultimoCambio = 0;

const esperar = (ms) => new Promise((listo) => window.setTimeout(listo, ms));

export function conEmpresa(ruta) {
  const limpia = ruta.split("?")[0];
  const corresponde = CON_EMPRESA.some(
    (prefijo) => limpia === prefijo || limpia.startsWith(`${prefijo}/`)
  );
  if (!estado.empresa || !corresponde || /[?&]empresa=/.test(ruta)) {
    return ruta;
  }
  const union = ruta.includes("?") ? "&" : "?";
  return `${ruta}${union}empresa=${encodeURIComponent(estado.empresa)}`;
}

function crearError(mensaje, datos = {}) {
  return Object.assign(new Error(mensaje), datos);
}

async function pedir(ruta, opciones, { senal, espera }) {
  const control = new AbortController();
  let seAgoto = false;
  const reloj = window.setTimeout(() => {
    seAgoto = true;
    control.abort();
  }, espera);
  const cancelar = () => control.abort();
  senal?.addEventListener("abort", cancelar);

  try {
    const respuesta = await fetch(ruta, { ...opciones, signal: control.signal });
    // El cuerpo tambien puede quedar a medio llegar: se lee dentro del plazo.
    const contenido = opciones.binario ? await respuesta.blob() : await respuesta.text();
    return { respuesta, contenido };
  } catch (error) {
    if (senal?.aborted) {
      throw crearError("Cancelado", { cancelado: true });
    }
    throw crearError(
      seAgoto
        ? "La conexión está muy lenta. Inténtalo de nuevo."
        : "Sin conexión. Revisa la señal e inténtalo de nuevo.",
      { sinRed: true, causa: error }
    );
  } finally {
    window.clearTimeout(reloj);
    senal?.removeEventListener("abort", cancelar);
  }
}

function leerCabeceras(respuesta) {
  const version = respuesta.headers.get("X-Portal-Version");
  if (version && version !== VERSION && VERSION !== "dev") {
    emitir("version-nueva");
  }
  // El service worker avisa asi cuando contesto con una copia guardada.
  const guardado = respuesta.headers.get("X-Portal-Guardado");
  if (guardado) {
    emitir("sin-respuesta", { desde: guardado });
  } else {
    emitir("con-respuesta");
  }
}

function leerTexto(texto) {
  if (!texto) {
    return {};
  }
  try {
    return JSON.parse(texto);
  } catch {
    // Una pagina de error en HTML no le dice nada a nadie.
    return {};
  }
}

function errorDeRespuesta(respuesta, datos) {
  const mensaje =
    datos.mensaje ||
    (typeof datos.error === "string" ? datos.error : datos.error?.message) ||
    "No se pudo completar la acción. Inténtalo de nuevo.";
  // El estado y el detalle viajan con el error: un 409 trae el texto que otra
  // persona guardo, para mostrarlo en vez de perderlo.
  return crearError(mensaje, { status: respuesta.status, details: datos.details || null });
}

/**
 * Pide algo al servidor y devuelve el JSON. Opciones propias: `body` (objeto),
 * `signal` para cancelar y `espera` en milisegundos.
 */
export async function apiRequest(ruta, opciones = {}, conSesion = true) {
  const { body, signal: senal, espera, ...resto } = opciones;
  const esLectura = (resto.method || "GET").toUpperCase() === "GET";
  const token = conSesion ? estado.token : null;
  const epoca = estado.epoca;
  const esRenovacion = ruta === "/api/auth/refresh";
  // La sesion se da por vencida recien al tercer 401 seguido: tras un arranque
  // en frio del servidor el primero puede ser pasajero.
  const intentos = conSesion && !esRenovacion && ruta !== "/api/auth/me" ? 3 : 1;

  const cabeceras = { ...resto.headers };
  if (body !== undefined) {
    cabeceras["Content-Type"] = "application/json";
  }
  if (token) {
    cabeceras.Authorization = `Bearer ${token}`;
  }
  if (esLectura && Date.now() - ultimoCambio < RECIEN_GUARDADO_MS) {
    cabeceras["X-Portal-Desde"] = String(ultimoCambio);
  }
  const peticion = {
    ...resto,
    headers: cabeceras,
    body: body === undefined || typeof body === "string" ? body : JSON.stringify(body),
  };
  const plazo = espera || (esLectura ? ESPERA_LECTURA_MS : ESPERA_ESCRITURA_MS);

  for (let intento = 1; ; intento += 1) {
    const { respuesta, contenido } = await pedir(conEmpresa(ruta), peticion, {
      senal,
      espera: plazo,
    });
    leerCabeceras(respuesta);

    const esDeEstaSesion = token && estado.token === token && estado.epoca === epoca;
    if (respuesta.status === 401 && esDeEstaSesion && !esRenovacion) {
      if (intento < intentos) {
        await esperar(250 * intento);
        continue;
      }
      emitir("sesion-vencida");
    }

    const datos = leerTexto(contenido);
    if (!respuesta.ok) {
      throw errorDeRespuesta(respuesta, datos);
    }
    if (!esLectura) {
      ultimoCambio = Date.now();
    }
    return datos;
  }
}

/** Baja un archivo (Excel, PDF) y lo entrega con el nombre que da el servidor. */
export async function descargar(ruta, nombrePorDefecto) {
  const { respuesta, contenido } = await pedir(
    conEmpresa(ruta),
    { headers: { Authorization: `Bearer ${estado.token}` }, binario: true },
    { espera: ESPERA_ESCRITURA_MS }
  );
  if (!respuesta.ok) {
    throw errorDeRespuesta(respuesta, leerTexto(await contenido.text()));
  }
  const nombre =
    respuesta.headers.get("content-disposition")?.split("filename=").at(1)?.replaceAll('"', "") ||
    nombrePorDefecto;
  const direccion = URL.createObjectURL(contenido);
  const enlace = document.createElement("a");
  enlace.href = direccion;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  window.setTimeout(() => URL.revokeObjectURL(direccion), 10_000);
}
