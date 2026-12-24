// En que aparato se esta usando el portal.

// Un solo limite para todo: por debajo hay barra inferior y una columna; por
// encima, menu al costado y lista con detalle al lado. El mismo numero esta en
// las reglas @media de css/.
const ANGOSTO = window.matchMedia("(max-width: 999px)");
const CON_COLUMNA_LATERAL = window.matchMedia("(min-width: 1700px)");

export const esAngosto = () => ANGOSTO.matches;
export const cabeColumnaLateral = () => CON_COLUMNA_LATERAL.matches;

export function alCambiarAncho(accion, senal) {
  ANGOSTO.addEventListener("change", accion, { signal: senal });
  CON_COLUMNA_LATERAL.addEventListener("change", accion, { signal: senal });
}

export const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

export const esAppInstalada = () =>
  window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

export const puedeCompartir = () => esAngosto() && Boolean(navigator.share);

/**
 * Saca un texto del portal: en el celular con la hoja de compartir (directo a
 * WhatsApp), en el computador al portapapeles. Devuelve "copiado", "compartido"
 * o "" si la persona se arrepintio.
 */
export async function sacarTexto(texto) {
  if (puedeCompartir()) {
    try {
      await navigator.share({ text: texto });
      return "compartido";
    } catch (error) {
      if (error.name === "AbortError") {
        return "";
      }
    }
  }
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    // Sin permiso o en un navegador antiguo queda la manera de siempre.
    const area = document.createElement("textarea");
    area.value = texto;
    area.style.cssText = "position:fixed;top:0;opacity:0";
    document.body.appendChild(area);
    area.select();
    const copiado = document.execCommand("copy");
    area.remove();
    if (!copiado) {
      throw new Error("Este navegador no deja copiar");
    }
  }
  return "copiado";
}
