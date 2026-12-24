// La empresa con la que se esta trabajando. Son dos empresas separadas: lo que
// se elige aca acota todo lo que se ve, y solo elige quien ve las dos.

import { apiRequest } from "./api.js";
import { estado } from "./estado.js";
import { emitir } from "./eventos.js";

const CLAVE = "prueba_empresa_activa";
const CLAVE_CATALOGO = "prueba_empresas";

const COLOR_BANDA = { MAULE_NORTE: "#17352b", FOREST_SAINT: "#2d2249" };
const COLOR_NEUTRO = "#26353f";

export const empresaActual = () =>
  estado.empresas.find((empresa) => empresa.id === estado.empresa) || null;

export function aplicarTema() {
  document.documentElement.dataset.empresa = estado.empresa || "";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", COLOR_BANDA[estado.empresa] || COLOR_NEUTRO);
}

function usarCatalogo(catalogo) {
  estado.empresas = Array.isArray(catalogo.empresas) ? catalogo.empresas : [];
  estado.empresaPuedeCambiar = Boolean(catalogo.puedeCambiar);
  if (estado.empresaPuedeCambiar) {
    const elegida = localStorage.getItem(CLAVE);
    const existe = estado.empresas.some((empresa) => empresa.id === elegida);
    estado.empresa = existe ? elegida : estado.empresas[0]?.id || null;
  } else {
    // Quien pertenece a un equipo no elige: manda la empresa de su equipo.
    estado.empresa = catalogo.empresaActual || null;
    localStorage.removeItem(CLAVE);
  }
  aplicarTema();
}

function leerCatalogoGuardado() {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE_CATALOGO) || "null");
    return guardado?.usuario === estado.user?.id ? guardado.catalogo : null;
  } catch {
    return null;
  }
}

/**
 * Resuelve la empresa antes de pedir datos: sin ella, la primera consulta
 * traeria las dos juntas. Si ya se conoce el catalogo parte con ese y lo
 * confirma despues, para no esperar cuando la señal es mala.
 */
export async function cargarEmpresas() {
  const guardado = leerCatalogoGuardado();
  if (guardado) {
    usarCatalogo(guardado);
  }
  const confirmar = async () => {
    const { data } = await apiRequest("/api/empresas");
    localStorage.setItem(
      CLAVE_CATALOGO,
      JSON.stringify({ usuario: estado.user?.id, catalogo: data })
    );
    const antes = estado.empresa;
    usarCatalogo(data);
    if (guardado && antes !== estado.empresa) {
      emitir("empresa");
    }
  };
  if (guardado) {
    confirmar().catch(() => {});
    return;
  }
  await confirmar();
}

/** Con `quedarse` se sigue en la misma direccion: no se parte del comienzo. */
export function elegirEmpresa(id, { quedarse = false } = {}) {
  const existe = estado.empresas.some((empresa) => empresa.id === id);
  if (!existe || !estado.empresaPuedeCambiar || id === estado.empresa) {
    return;
  }
  estado.empresa = id;
  localStorage.setItem(CLAVE, id);
  aplicarTema();
  emitir("empresa", { quedarse });
}

/**
 * Un aviso o un enlace puede abrir algo de la otra empresa. Se cambia a ella,
 * para no mirarlo con los equipos y los colores de la que estaba elegida.
 */
export function cambiarALaDelEquipo(equipoId) {
  const duena = estado.empresas.find((empresa) =>
    empresa.equipos?.some((equipo) => equipo.id === equipoId)
  );
  if (!duena || duena.id === estado.empresa || !estado.empresaPuedeCambiar) {
    return null;
  }
  elegirEmpresa(duena.id, { quedarse: true });
  return duena;
}

export function olvidarEmpresa() {
  estado.empresa = null;
  estado.empresas = [];
  estado.empresaPuedeCambiar = false;
  aplicarTema();
}
