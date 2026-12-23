// El buscador general: solicitudes y, para la oficina, personas.
//
// Las solicitudes se buscan con el mismo filtro que la lista, asi que lo que
// aparece aca aparece alla: no importan tildes ni mayusculas, cada quien ve lo
// suyo y no se cruzan las empresas.

const { isGlobalRole } = require("../middleware/roles");
const { textoBuscable } = require("../db/consulta");
const { HttpError } = require("../utils/httpError");
const empresasService = require("./empresasService");
const { buscarSolicitudes } = require("./solicitudes/lectura");
const { getRoleLabel } = require("./solicitudes/reglas");
const { listUsers } = require("./userStore");

const LARGO_MAXIMO = 80;
const RESULTADOS = 6;
const RESULTADOS_MAXIMO = 12;

function leerTexto(filters) {
  const texto = String(filters.q || filters.texto || filters.search || "").trim();
  if (texto.length < 2 && !/^\d+$/.test(texto)) {
    throw new HttpError(400, "Escribe al menos 2 letras para buscar.");
  }
  return texto.slice(0, LARGO_MAXIMO);
}

function leerLimite(valor) {
  const limite = Number(valor);
  return Number.isInteger(limite) && limite > 0
    ? Math.min(limite, RESULTADOS_MAXIMO)
    : RESULTADOS;
}

/** Las de la empresa elegida y las de oficina, que trabajan con las dos. */
async function buscarPersonas(actor, filters, texto, limite) {
  if (!isGlobalRole(actor.rol || actor.role)) {
    return [];
  }
  const palabras = textoBuscable(texto).split(/\s+/).filter(Boolean);
  const equipos = empresasService.resolveEmpresaEquipoIds(actor, filters);
  const personas = await listUsers({ estado: "todos" });
  return personas
    .filter((persona) => !persona.archivado)
    .filter((persona) => !equipos || !persona.equipo_id || equipos.includes(Number(persona.equipo_id)))
    .filter((persona) => {
      const datos = textoBuscable(
        [persona.nombre, persona.email, getRoleLabel(persona.rol), persona.equipo_nombre].join(" ")
      );
      return palabras.every((palabra) => datos.includes(palabra));
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    .slice(0, limite);
}

async function searchAll(actor, filters = {}) {
  const texto = leerTexto(filters);
  const limite = leerLimite(filters.limit);
  const [solicitudes, personas] = await Promise.all([
    buscarSolicitudes(actor, { texto, empresa: filters.empresa }, limite),
    buscarPersonas(actor, filters, texto, limite),
  ]);

  return {
    query: texto,
    solicitudes: solicitudes.map((fila) => ({
      ...fila,
      tipo: "solicitud",
      titulo: `Solicitud #${fila.id}`,
      descripcion: `${fila.producto} | ${fila.equipo} | ${fila.estado}`,
      meta: fila.solicitante,
    })),
    usuarios: personas.map((persona) => ({
      tipo: "usuario",
      id: Number(persona.id),
      titulo: persona.nombre || persona.email,
      descripcion: `${getRoleLabel(persona.rol)} | ${persona.equipo_nombre || "Oficina"}`,
      meta: persona.email || null,
    })),
  };
}

module.exports = {
  searchAll,
};
