// Los errores del programa que nadie atrapo. Sin esto una promesa rechazada no
// se ve en ninguna parte: la persona nota algo raro y no queda pista de que.
//
// Un corte de señal no es un error del programa y no se informa.

import { estado } from "./estado.js";
import { mostrarMensaje } from "./mensajes.js";

const PARECE_FALLA_DE_RED =
  /Failed to fetch|NetworkError|Load failed|network|conexi[oó]n|offline|ERR_INTERNET|AbortError|Cancelado/i;
const ENTRE_AVISOS_MS = 30_000;

const registrados = [];
let ultimoAviso = 0;

function registrar(origen, error) {
  const mensaje = String(error?.message || error || "").slice(0, 300);
  if (!navigator.onLine || error?.sinRed || error?.cancelado || PARECE_FALLA_DE_RED.test(mensaje)) {
    return;
  }
  const registro = {
    cuando: new Date().toISOString(),
    origen,
    mensaje,
    donde: String(error?.stack || "").split("\n")[1]?.trim().slice(0, 200) || "",
    vista: location.hash,
  };
  registrados.push(registro);
  registrados.splice(0, registrados.length - 20);
  console.error("[Portal] fallo no controlado:", registro);

  if (estado.token) {
    // Con fetch directo: si fallara apiRequest se volveria a caer aca.
    fetch("/api/fallos-cliente", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${estado.token}` },
      body: JSON.stringify(registro),
      keepalive: true,
    }).catch(() => {});
  }
  if (Date.now() - ultimoAviso > ENTRE_AVISOS_MS) {
    ultimoAviso = Date.now();
    mostrarMensaje("Algo no funcionó como debía. Si se repite, avísanos desde tu menú.", {
      error: true,
    });
  }
}

export function vigilarFallos() {
  window.addEventListener("unhandledrejection", (evento) =>
    registrar("promesa sin capturar", evento.reason)
  );
  window.addEventListener("error", (evento) => registrar("error", evento.error || evento.message));
  // Para mirar desde la consola del navegador.
  window.portalFallos = () => [...registrados];
}
