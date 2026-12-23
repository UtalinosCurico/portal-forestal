// Lo que el reporte responde de entrada: si se pide mas o menos que antes,
// cuanto demora en llegar y que pide cada equipo. Son cuentas simples, para que
// cualquiera pueda comprobarlas mirando las solicitudes.

const { SOLICITUD_STATUS } = require("../config/solicitudFlow");
const { formatChileDateKey } = require("./dateTime");
const { mediana } = require("./estadistica");

const DIA = 86_400_000;
// Con menos entregas que estas, "lo normal" seria la historia de una sola.
const ENTREGAS_MINIMAS = 3;
const PRODUCTOS_POR_EQUIPO = 3;

const mediodia = (dia) => Date.parse(`${dia}T12:00:00Z`);
const mover = (dia, dias) => new Date(mediodia(dia) + dias * DIA).toISOString().slice(0, 10);

/** Dias de calendario en Chile entre dos momentos. */
function diasEntre(desde, hasta) {
  const [a, b] = [formatChileDateKey(desde), formatChileDateKey(hasta)];
  return a && b ? Math.round((mediodia(b) - mediodia(a)) / DIA) : null;
}

/** Los mismos dias, justo antes. Sin fecha de inicio no hay con que comparar. */
function periodoAnterior({ fechaDesde, fechaHasta }, hoy = formatChileDateKey(new Date())) {
  const esFecha = (valor) => /^\d{4}-\d{2}-\d{2}$/.test(String(valor || ""));
  if (!esFecha(fechaDesde)) {
    return null;
  }
  // Los dias que todavia no llegan no cuentan: harian parecer que se pide menos.
  const hasta = esFecha(fechaHasta) && fechaHasta < hoy ? fechaHasta : hoy;
  const dias = Math.round((mediodia(hasta) - mediodia(fechaDesde)) / DIA) + 1;
  return dias > 0
    ? { dias, fechaDesde: mover(fechaDesde, -dias), fechaHasta: mover(fechaDesde, -1) }
    : null;
}

const cerrada = ({ estado }) =>
  [SOLICITUD_STATUS.ENTREGADO, SOLICITUD_STATUS.RECHAZADO].includes(estado);

/**
 * Cuanto pasa desde que se pide hasta que se confirma la recepcion. No se separa
 * el despacho: hasta diciembre de 2026 confirmar la recepcion pisaba esa fecha.
 */
function medirEntregas(solicitudes, ahora = new Date()) {
  const demoras = solicitudes
    .filter(({ estado, received_at: llegada }) => estado === SOLICITUD_STATUS.ENTREGADO && llegada)
    .map(({ created_at: pedida, received_at: llegada }) => diasEntre(pedida, llegada))
    .filter((dias) => dias !== null && dias >= 0);
  const abiertas = solicitudes
    .filter((solicitud) => !cerrada(solicitud))
    .map(({ id, equipo, created_at: pedida }) => ({ id, equipo, dias: diasEntre(pedida, ahora) || 0 }))
    .sort((a, b) => b.dias - a.dias || a.id - b.id);
  return {
    entregadas: demoras.length,
    dias: demoras.length >= ENTREGAS_MINIMAS ? Math.round(mediana(demoras)) : null,
    sin_entregar: abiertas.length,
    mas_antigua: abiertas[0] || null,
  };
}

/** Una tarjeta por equipo, del que mas pide al que menos. */
function resumirEquipos(solicitudes, productos, filas, anteriores = {}) {
  const porEquipo = new Map();
  for (const solicitud of solicitudes) {
    porEquipo.set(solicitud.equipo, [...(porEquipo.get(solicitud.equipo) || []), solicitud]);
  }

  return [...porEquipo]
    .map(([equipo, suyas]) => {
      const pedidos = [...productos.values()]
        .map((registro) => {
          const lineas = registro.pedidos.filter((pedido) => pedido.equipo === equipo);
          const { nombre, unidad, unidad_en_conflicto: mezcla } = filas.get(registro.clave);
          return {
            nombre,
            unidad: mezcla ? "" : unidad,
            veces: new Set(lineas.map(({ solicitud_id: id }) => id)).size,
            unidades: lineas.reduce((suma, { cantidad }) => suma + cantidad, 0),
          };
        })
        .filter(({ veces }) => veces > 0)
        .sort((a, b) => b.veces - a.veces || b.unidades - a.unidades);
      return {
        equipo,
        solicitudes: suyas.length,
        participacion: Math.round((suyas.length / solicitudes.length) * 100),
        antes: anteriores[equipo] || 0,
        productos_distintos: pedidos.length,
        productos: pedidos.slice(0, PRODUCTOS_POR_EQUIPO),
        ...medirEntregas(suyas),
      };
    })
    .sort((a, b) => b.solicitudes - a.solicitudes || a.equipo.localeCompare(b.equipo));
}

module.exports = { diasEntre, medirEntregas, periodoAnterior, resumirEquipos };
