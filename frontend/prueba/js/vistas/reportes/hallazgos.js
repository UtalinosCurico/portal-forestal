// Lo importante de un periodo, en frases: que cambio, quien espera mas y que
// conviene mirar. Cada una lleva a donde se resuelve.

import { contar, numero } from "../../compartido/texto.js";
import { cantidadConUnidad } from "../../compartido/unidades.js";
import { dias } from "../../compartido/fechas.js";
import { demora } from "./comun.js";

const MAXIMO = 6;
const PARECIDO = 10; // con menos de este % de diferencia, da lo mismo
const PEDIDOS_PARA_COMPARAR = 5;

/** Cuanto cambio, en %, o null si no hay con que comparar. */
export function cambio(ahora, antes) {
  return antes > 0 ? Math.round(((ahora - antes) / antes) * 100) : null;
}

/**
 * Que paso con un producto frente a los mismos dias de antes. Con uno o dos
 * pedidos cualquier diferencia es casualidad: no se dice nada.
 */
export function cambioDeProducto(producto, anterior) {
  if (!anterior.disponible || producto.unidad_en_conflicto) {
    return null;
  }
  const antes = anterior.productos[producto.clave];
  if (!antes) {
    return { nuevo: true };
  }
  if (Math.min(antes.veces, producto.total_solicitudes) < 2) {
    return null;
  }
  return { porcentaje: cambio(producto.total_unidades, antes.unidades), antes };
}

function delTotal({ totales, panorama: { anterior } }) {
  if (!anterior.disponible || anterior.solicitudes < PEDIDOS_PARA_COMPARAR) {
    return null;
  }
  const porcentaje = cambio(totales.solicitudes, anterior.solicitudes);
  const texto = `${contar(totales.solicitudes, "solicitud", "solicitudes")}; en los ${anterior.dias} días anteriores fueron ${numero(anterior.solicitudes)}.`;
  if (Math.abs(porcentaje) < PARECIDO) {
    return { icono: "reportes", titulo: "Se pide parecido a antes", texto };
  }
  return {
    icono: "tendencia",
    titulo: `Se pidió ${numero(Math.abs(porcentaje))}% ${porcentaje > 0 ? "más" : "menos"} que antes`,
    texto,
  };
}

function sinEntregar({ panorama: { entregas } }) {
  const { sin_entregar: cuantas, mas_antigua: antigua } = entregas;
  if (!cuantas) {
    return null;
  }
  return {
    icono: "reloj",
    tono: antigua.dias >= 7 ? "mal" : "pendiente",
    titulo: `${contar(cuantas, "solicitud", "solicitudes")} sin entregar`,
    texto: `La más antigua es la #${antigua.id}, de ${antigua.equipo}: se pidió ${antigua.dias < 1 ? "hoy" : `hace ${dias(antigua.dias)}`}.`,
    enlace: `#/solicitudes/${antigua.id}`,
  };
}

function quienEsperaMas({ panorama: { entregas, equipos } }) {
  const [peor] = equipos.filter((equipo) => equipo.dias !== null).sort((a, b) => b.dias - a.dias);
  if (!peor || equipos.length < 2 || peor.dias < entregas.dias + 2) {
    return null;
  }
  return {
    icono: "camion",
    tono: "pendiente",
    titulo: `${peor.equipo} espera más que el resto`,
    texto: `Sus pedidos demoran ${dias(peor.dias)}; en general es ${demora(entregas.dias)}.`,
    enlace: "#/reportes/equipos",
  };
}

/** El producto que mas subio y el que mas bajo. */
function productosQueCambiaron({ productos, panorama: { anterior } }) {
  const conCambio = productos
    .map((producto) => ({ producto, ...cambioDeProducto(producto, anterior) }))
    .filter(({ porcentaje, antes, producto }) => porcentaje !== undefined && porcentaje !== null && Math.max(antes.veces, producto.total_solicitudes) >= 3);
  const frase = ({ producto, porcentaje, antes }, sube) => ({
    icono: sube ? "mas" : "menos",
    titulo: `${sube ? "Subió" : "Bajó"} ${producto.nombre}`,
    texto: `${cantidadConUnidad(producto.total_unidades, producto.unidad)}, ${numero(Math.abs(porcentaje))}% ${sube ? "más" : "menos"} que antes (${numero(antes.unidades)}).`,
    enlace: `#/reportes/productos?buscar=${encodeURIComponent(producto.nombre)}`,
  });
  const orden = [...conCambio].sort((a, b) => b.porcentaje - a.porcentaje);
  const [primero, ultimo] = [orden[0], orden.at(-1)];
  return [
    primero?.porcentaje >= 40 ? frase(primero, true) : null,
    ultimo?.porcentaje <= -40 ? frase(ultimo, false) : null,
  ];
}

function cantidadesRaras({ atipicos }) {
  return atipicos.length
    ? {
        icono: "alerta",
        tono: "pendiente",
        titulo: `${contar(atipicos.length, "pedido")} con una cantidad rara`,
        texto: "Mucho más de lo habitual. Revisa si fue un error al escribir.",
        accion: "revisar",
      }
    : null;
}

function quienPideMas({ panorama: { equipos }, totales }) {
  const [primero] = equipos;
  if (equipos.length < 2 || totales.solicitudes < PEDIDOS_PARA_COMPARAR) {
    return null;
  }
  return {
    icono: "equipo",
    titulo: `${primero.equipo} es quien más pide`,
    texto: `Hizo ${numero(primero.solicitudes)} de las ${numero(totales.solicitudes)} solicitudes. Lo que más pide: ${primero.productos[0].nombre}.`,
    enlace: "#/reportes/equipos",
  };
}

export function hallazgos(datos) {
  const [subio, bajo] = productosQueCambiaron(datos);
  return [
    delTotal(datos),
    sinEntregar(datos),
    cantidadesRaras(datos),
    quienEsperaMas(datos),
    subio,
    bajo,
    quienPideMas(datos),
  ]
    .filter(Boolean)
    .slice(0, MAXIMO);
}
