// Lo que comparten las pestañas de Reportes.

import { columnasHtml } from "../../compartido/graficos.js";
import { icono } from "../../compartido/iconos.js";
import { escapar } from "../../compartido/texto.js";
import { claveDeDia } from "../../compartido/fechas.js";

const DIA = 86_400_000;

/** El primer dia de un mes, `meses` despues (o antes) del dia que se da. */
function primeroDelMes(hoy, meses = 0) {
  const [ano, mes] = hoy.split("-").map(Number);
  const total = ano * 12 + mes - 1 + meses;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-01`;
}

const vispera = (dia) => claveDeDia(new Date(Date.parse(`${dia}T12:00:00Z`) - DIA));

/** Cada uno dice desde y hasta que dia va, a partir de hoy ("2026-12-23"). */
export const PERIODOS = {
  "mes-actual": { nombre: "Este mes", rango: (hoy) => [primeroDelMes(hoy), hoy] },
  "mes-anterior": {
    nombre: "Mes pasado",
    rango: (hoy) => [primeroDelMes(hoy, -1), vispera(primeroDelMes(hoy))],
  },
  "ultimos-3": { nombre: "3 meses", rango: (hoy) => [primeroDelMes(hoy, -2), hoy] },
  "ultimos-6": { nombre: "6 meses", rango: (hoy) => [primeroDelMes(hoy, -5), hoy] },
  ano: { nombre: "Este año", rango: (hoy) => [`${hoy.slice(0, 4)}-01-01`, hoy] },
  todo: { nombre: "Todo", rango: () => ["", ""] },
  fechas: { nombre: "Otras fechas" },
};

/** "28 sep - 4 oct" → "28 sep"; "5 - 11 oct" → "5 oct". Un mes queda igual. */
export function etiquetaCorta(etiqueta) {
  const partes = /^(\d+)(?: (\p{L}+))? - \d+ (\p{L}+)/u.exec(etiqueta);
  return partes ? `${partes[1]} ${partes[2] || partes[3]}` : etiqueta;
}

/** La evolucion en columnas, con el periodo que no ha terminado mas claro. */
export function evolucionHtml(serie, periodo, opciones) {
  return columnasHtml(
    serie.map((valor, i) => {
      const abierta = periodo.claves[i] === periodo.incompleto;
      return {
        etiqueta: etiquetaCorta(periodo.etiquetas[i]),
        titulo: `${periodo.etiquetas[i]}${abierta ? " (aún no termina)" : ""}`,
        valor,
        abierta,
      };
    }),
    opciones
  );
}

const FLECHA = { sube: "▲", baja: "▼", estable: "=" };

export const tendenciaHtml = ({ direccion, etiqueta } = {}) =>
  etiqueta ? `${FLECHA[direccion] || ""} ${escapar(etiqueta)}`.trim() : "";

/** Que tan seguro es lo estimado, dicho como lo que hay que hacer con la cifra. */
export const CONFIANZA = {
  alta: {
    nombre: "Estimación confiable",
    corto: "Confiable",
    texto: "El consumo es parejo: se puede pedir sobre esta cifra.",
    tono: "listo",
  },
  media: {
    nombre: "Estimación referencial",
    corto: "Referencial",
    texto: "El consumo varía: conviene usarla como referencia.",
    tono: "gestion",
  },
  baja: {
    nombre: "Requiere confirmación",
    corto: "Por confirmar",
    texto: "Hay poco historial: confirmar la cantidad con la faena.",
    tono: "pendiente",
  },
};

export const nivelDe = ({ proyeccion }) =>
  proyeccion?.confianza?.nivel in CONFIANZA ? proyeccion.confianza.nivel : "baja";

export const vacioHtml = (nombre, titulo, texto) =>
  `<div class="vacio">${icono(nombre, 26)}<h3>${escapar(titulo)}</h3><p>${escapar(texto)}</p></div>`;

export const faltanDatosHtml = (mensaje) =>
  vacioHtml("reportes", "Todavía no hay datos suficientes", mensaje);

/** Un recuadro con su titulo: `lado` va a la derecha, `bajada` debajo. */
export const panelHtml = ({ titulo, bajada = "", lado = "", cuerpo, id = "" }) => `
  <section class="panel"${id ? ` id="${id}"` : ""}>
    <header class="encabezado">
      <div><h2>${titulo}</h2>${bajada ? `<p>${bajada}</p>` : ""}</div>${lado}
    </header>
    <div class="rep-dentro">${cuerpo}</div>
  </section>`;

export const enlaceProducto = (nombre) =>
  `#/reportes/productos?buscar=${encodeURIComponent(nombre)}`;
