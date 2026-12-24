// La sesion: guardarla, recuperarla al abrir y mantenerla viva.

import { apiRequest } from "./api.js";
import { estado } from "./estado.js";

const CLAVE = "prueba_auth_session";
const CLAVE_RECORDAR = "prueba_auth_session_persistent";

const MINUTO = 60_000;
const RENOVAR_ANTES_MS = 30 * MINUTO;
const REVISAR_PERFIL_MS = 5 * MINUTO;

let relojRenovacion = 0;
let relojPerfil = 0;
let renovacionEnCurso = null;

export function guardarSesion() {
  const [elegido, otro] = estado.recordar
    ? [localStorage, sessionStorage]
    : [sessionStorage, localStorage];
  elegido.setItem(CLAVE, JSON.stringify({ token: estado.token, user: estado.user }));
  otro.removeItem(CLAVE);
  localStorage.setItem(CLAVE_RECORDAR, estado.recordar ? "1" : "0");
}

export function borrarSesion() {
  detenerSesion();
  estado.epoca += 1;
  estado.token = null;
  estado.user = null;
  localStorage.removeItem(CLAVE);
  sessionStorage.removeItem(CLAVE);
}

/**
 * Lee la sesion guardada. No pregunta nada al servidor: se entra de inmediato y
 * la primera respuesta 401 devuelve al login. Antes se esperaba la confirmacion
 * y cualquier corte de señal al abrir la app cerraba la sesion.
 */
export function recuperarSesion() {
  estado.recordar = localStorage.getItem(CLAVE_RECORDAR) === "1";
  try {
    const guardada = JSON.parse(
      localStorage.getItem(CLAVE) || sessionStorage.getItem(CLAVE) || "null"
    );
    estado.token = guardada?.token || null;
    estado.user = guardada?.user || null;
  } catch {
    borrarSesion();
  }
  return Boolean(estado.token && estado.user);
}

export async function ingresar({ email, password, recordar }) {
  const respuesta = await apiRequest(
    "/api/auth/login",
    { method: "POST", body: { email, password } },
    false
  );
  estado.epoca += 1;
  estado.recordar = recordar;
  estado.token = respuesta.token;
  estado.user = respuesta.user;
  guardarSesion();
}

// ── Mantenerla viva ──────────────────────────────────────────────────────────
// El token vence solo. Se renueva antes, para no expulsar a nadie a mitad de
// jornada.

function vencimiento() {
  try {
    const cuerpo = estado.token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    return Number(JSON.parse(atob(cuerpo)).exp || 0) * 1000;
  } catch {
    return 0;
  }
}

function renovar() {
  const { epoca } = estado;
  renovacionEnCurso ||= (async () => {
    try {
      const respuesta = await apiRequest("/api/auth/refresh", { method: "POST" });
      // Si mientras tanto salio, o entro otra persona, ya no corresponde.
      if (respuesta.token && epoca === estado.epoca) {
        estado.token = respuesta.token;
        estado.user = { ...estado.user, ...respuesta.user };
        guardarSesion();
      }
    } catch {
      // Sin señal o ya vencido: si vencio, la proxima consulta lleva al login.
    } finally {
      renovacionEnCurso = null;
    }
  })();
  return renovacionEnCurso;
}

function programarRenovacion() {
  window.clearTimeout(relojRenovacion);
  const vence = vencimiento();
  if (!vence) {
    return;
  }
  const falta = vence - Date.now() - RENOVAR_ANTES_MS;
  // Un temporizador muy largo se pierde si el equipo duerme: se vuelve a mirar
  // cada media hora como maximo.
  const espera = Math.min(30 * MINUTO, Math.max(MINUTO, falta));
  relojRenovacion = window.setTimeout(async () => {
    if (vencimiento() - Date.now() < RENOVAR_ANTES_MS + MINUTO) {
      await renovar();
    }
    programarRenovacion();
  }, espera);
}

/** Avisa si a la persona le cambiaron el rol o el equipo mientras trabajaba. */
async function revisarPerfil(alCambiar) {
  if (document.hidden || !estado.token) {
    return;
  }
  const { epoca } = estado;
  const { user } = await apiRequest("/api/auth/me");
  if (epoca !== estado.epoca) {
    return;
  }
  const huella = (persona) => `${persona?.rol || persona?.role}|${persona?.equipo_id ?? ""}`;
  const cambio = huella(user) !== huella(estado.user);
  estado.user = { ...estado.user, ...user };
  guardarSesion();
  if (cambio) {
    alCambiar();
  }
}

export function cuidarSesion(alCambiarPerfil) {
  detenerSesion();
  programarRenovacion();
  const revisar = () => revisarPerfil(alCambiarPerfil).catch(() => {});
  relojPerfil = window.setInterval(revisar, REVISAR_PERFIL_MS);
  revisar();
}

/** Al volver al portal tras un rato puede quedar poco para que venza. */
export async function alVolverALaSesion() {
  const vence = vencimiento();
  if (vence && vence - Date.now() < RENOVAR_ANTES_MS) {
    await renovar();
    programarRenovacion();
  }
}

function detenerSesion() {
  window.clearTimeout(relojRenovacion);
  window.clearInterval(relojPerfil);
}
