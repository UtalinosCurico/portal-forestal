// Avisos al celular (push): llegan aunque el portal este cerrado.

import { esAppInstalada, esIOS } from "../compartido/dispositivo.js";
import { contar } from "../compartido/texto.js";
import { apiRequest } from "./api.js";
import { estado } from "./estado.js";

const compatible = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const permiso = () => ("Notification" in window ? Notification.permission : "unsupported");

async function suscripcionActual() {
  const registro = await navigator.serviceWorker.ready;
  return registro.pushManager.getSubscription();
}

/**
 * Como estan los avisos en este equipo, listo para mostrar:
 * { texto, activo, puedeActivar }.
 */
export async function estadoPush() {
  if (esIOS() && !esAppInstalada()) {
    return {
      texto: "En iPhone, primero agrega el portal a tu pantalla de inicio.",
      activo: false,
      puedeActivar: false,
    };
  }
  if (!compatible()) {
    return { texto: "Este navegador no recibe avisos.", activo: false, puedeActivar: false };
  }
  if (permiso() === "denied") {
    return {
      texto: "Están bloqueados. Actívalos en los ajustes del navegador o del teléfono.",
      activo: false,
      puedeActivar: false,
    };
  }
  const suscripcion = await suscripcionActual();
  const consulta = suscripcion ? `?endpoint=${encodeURIComponent(suscripcion.endpoint)}` : "";
  const servidor = await apiRequest(`/api/push/status${consulta}`);
  if (!servidor.configured) {
    return {
      texto: "El servidor todavía no tiene los avisos configurados.",
      activo: false,
      puedeActivar: false,
    };
  }
  if (servidor.currentDeviceSubscribed) {
    const equipos = Number(servidor.subscriptionCount || 0);
    return {
      texto: equipos > 1 ? `Activos aquí y en ${contar(equipos - 1, "equipo")} más.` : "Activos en este equipo.",
      activo: true,
      puedeActivar: true,
    };
  }
  return {
    texto: "Entérate de los cambios aunque el portal esté cerrado.",
    activo: false,
    puedeActivar: true,
  };
}

function claveABytes(clave) {
  const relleno = "=".repeat((4 - (clave.length % 4)) % 4);
  const texto = atob((clave + relleno).replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(texto, (letra) => letra.charCodeAt(0));
}

function mismaClave(suscripcion, clave) {
  const actual = suscripcion.options?.applicationServerKey;
  if (!actual) {
    return true;
  }
  const bytes = new Uint8Array(actual);
  return bytes.length === clave.length && bytes.every((valor, i) => valor === clave[i]);
}

async function suscribir() {
  const { publicKey } = await apiRequest("/api/push/vapid-public-key");
  if (!publicKey) {
    throw new Error("El servidor todavía no tiene los avisos configurados.");
  }
  const clave = claveABytes(publicKey);
  const registro = await navigator.serviceWorker.ready;
  let suscripcion = await registro.pushManager.getSubscription();
  if (suscripcion && !mismaClave(suscripcion, clave)) {
    // Quedo hecha con una clave anterior del servidor: ya no sirve.
    await suscripcion.unsubscribe().catch(() => {});
    suscripcion = null;
  }
  suscripcion ||= await registro.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: clave,
  });
  const { endpoint, keys } = suscripcion.toJSON();
  await apiRequest("/api/push/subscribe", { method: "POST", body: { endpoint, keys } });
}

export async function activarPush() {
  if (permiso() === "default") {
    await Notification.requestPermission();
  }
  if (permiso() !== "granted") {
    throw new Error("No se dio permiso para recibir avisos.");
  }
  await suscribir();
}

/** Al entrar: si ya habia permiso, deja este equipo vinculado a la cuenta. */
export async function mantenerPush() {
  if (estado.token && compatible() && permiso() === "granted") {
    await suscribir();
  }
}

export async function probarPush() {
  const suscripcion = await suscripcionActual();
  await apiRequest("/api/push/test", {
    method: "POST",
    body: suscripcion ? { endpoint: suscripcion.endpoint } : {},
  });
}

export async function desactivarPush() {
  const suscripcion = await suscripcionActual();
  if (suscripcion) {
    await apiRequest("/api/push/subscribe", {
      method: "DELETE",
      body: { endpoint: suscripcion.endpoint },
    });
    await suscripcion.unsubscribe().catch(() => {});
  }
}
