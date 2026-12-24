// Graficos simples hechos con HTML: toman los colores de la empresa, se leen con
// lector de pantalla y no dependen de una libreria de otro sitio.

import { claveDeDia, fechaCorta, fechaLarga } from "./fechas.js";
import { escapar, numero } from "./texto.js";

const DIA = 86_400_000;

/** Cifras en fila: [{ nombre, valor, tono, detalle, enlace, accion }]. */
export const cifrasHtml = (cifras) =>
  cifras
    .filter(Boolean)
    .map(({ nombre, valor, tono, detalle, enlace, accion }) => {
      const punto = tono ? `<i class="punto" data-tono="${tono}"></i>` : "";
      const dentro = `<span>${punto}${escapar(nombre)}</span><b>${typeof valor === "number" ? numero(valor) : escapar(valor)}</b>${
        detalle ? `<small>${detalle}</small>` : ""
      }`;
      if (accion) {
        return `<button type="button" data-accion="${accion}">${dentro}</button>`;
      }
      return enlace ? `<a href="${enlace}">${dentro}</a>` : `<div>${dentro}</div>`;
    })
    .join("");

/**
 * Barras de lado, de mayor a menor o en el orden que vengan:
 * [{ nombre, valor, texto, tono }]. `texto` reemplaza al numero de la derecha.
 */
export function barrasHtml(filas) {
  const maximo = Math.max(1, ...filas.map(({ valor }) => valor));
  return `<ul class="barras">${filas
    .map(
      ({ nombre, valor, texto, tono }) => `
        <li><span>${escapar(nombre)}</span>
          <i${tono ? ` data-tono="${tono}"` : ""} style="--parte:${(valor / maximo).toFixed(4)}"></i>
          <b>${texto ?? numero(valor)}</b></li>`
    )
    .join("")}</ul>`;
}

/** Con muchas columnas las fechas se pisan: se rotula una de cada tantas. */
function cadaCuantas(cantidad) {
  if (cantidad <= 8) {
    return 1;
  }
  return cantidad <= 16 ? 2 : Math.ceil(cantidad / 8);
}

function lineaHtml(valores, maximo) {
  const paso = 100 / valores.length;
  const puntos = valores
    .map((valor, i) => `${(paso * (i + 0.5)).toFixed(2)},${(100 - (valor / maximo) * 100).toFixed(2)}`)
    .join(" ");
  return `<svg class="columnas-linea" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${puntos}" /></svg>`;
}

/**
 * Columnas en el tiempo: [{ etiqueta, titulo, valor, abierta }]. `abierta` es un
 * periodo que todavia no termina: se dibuja mas suave para que no parezca una
 * caida. `media` son los valores de una linea por encima.
 */
export function columnasHtml(columnas, { media = null, numeros = true } = {}) {
  const maximo = Math.max(1, ...columnas.map(({ valor }) => valor), ...(media || []));
  const cada = cadaCuantas(columnas.length);
  const ultima = columnas.length - 1;
  return `
    <div class="columnas-caja">
      <div class="columnas" style="--cuantas:${columnas.length}">
        <ol>${columnas
          .map(({ etiqueta, titulo, valor, abierta }, i) => {
            // Se cuenta desde la ultima: la mas reciente siempre lleva fecha.
            const conFecha = (ultima - i) % cada === 0;
            const conNumero = numeros && (columnas.length <= 16 ? valor : valor === maximo);
            return `
              <li${abierta ? ' class="es-abierta"' : ""} style="--parte:${(valor / maximo).toFixed(4)}" title="${escapar(titulo || etiqueta)}: ${numero(valor)}">
                <b${conNumero ? "" : ' class="callado"'}>${numero(valor)}</b><i></i>
                <span${conFecha ? "" : ' class="callado"'}>${escapar(etiqueta)}</span></li>`;
          })
          .join("")}</ol>
        ${media?.length > 1 ? lineaHtml(media, maximo) : ""}
      </div>
    </div>`;
}

const MES = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", month: "long", year: "numeric" });

/**
 * Junta una serie por dia [{ fecha: "2026-12-23", total }] en columnas que se
 * puedan leer: dias, semanas o meses segun cuantos sean.
 */
export function columnasPorTramo(serie) {
  if (serie.length <= 31) {
    return serie.map(({ fecha, total }) => ({
      etiqueta: fechaCorta(fecha),
      titulo: fechaLarga(fecha),
      valor: total,
    }));
  }
  const porMes = serie.length > 130;
  const tramos = new Map();
  for (const { fecha, total } of serie) {
    const dia = new Date(`${fecha}T12:00:00Z`);
    const inicio = porMes
      ? `${fecha.slice(0, 7)}-01`
      : claveDeDia(new Date(dia.getTime() - ((dia.getUTCDay() + 6) % 7) * DIA));
    tramos.set(inicio, (tramos.get(inicio) || 0) + total);
  }
  return [...tramos].map(([inicio, valor]) => ({
    etiqueta: porMes ? fechaCorta(inicio).split(" ")[1] : fechaCorta(inicio),
    titulo: porMes ? MES.format(new Date(`${inicio}T12:00:00Z`)) : `Semana del ${fechaCorta(inicio)}`,
    valor,
  }));
}
