// Atajos para tocar la pagina.

export const porId = (id) => document.getElementById(id);

const PINTADO = Symbol("pintado");

/**
 * Pone HTML en un elemento solo si cambio. Al refrescar una solicitud que no
 * se movio nada parpadea, no se pierde el foco ni lo que se estaba leyendo.
 */
export function pintar(elemento, html) {
  if (!elemento || elemento[PINTADO] === html) {
    return false;
  }
  elemento[PINTADO] = html;
  elemento.innerHTML = html;
  return true;
}

export function mostrar(elemento, visible) {
  elemento?.classList.toggle("hidden", !visible);
}

/** Ejecuta cuando se deja de llamar por un momento (buscar mientras se escribe). */
export function esperarPausa(accion, ms = 250) {
  let reloj = 0;
  const llamar = (...datos) => {
    window.clearTimeout(reloj);
    reloj = window.setTimeout(() => accion(...datos), ms);
  };
  llamar.cancelar = () => window.clearTimeout(reloj);
  return llamar;
}

export function cuandoEsteLibre(accion, plazo = 800) {
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(accion, { timeout: plazo });
  } else {
    window.setTimeout(accion, 200);
  }
}

/** Un identificador unico para que un reintento no cree lo mismo dos veces. */
export function idUnico(prefijo) {
  const azar =
    crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefijo}-${azar}`;
}
