// Resumen: lo importante del periodo en frases, como va cambiando y que es lo
// que mas se pide.

import { pintar } from "../../compartido/dom.js";
import { barrasHtml, cifrasHtml, columnasHtml } from "../../compartido/graficos.js";
import { icono } from "../../compartido/iconos.js";
import { contar, escapar, numero } from "../../compartido/texto.js";
import { cantidadConUnidad } from "../../compartido/unidades.js";
import { agrupacionHtml, demora, evolucionHtml, panelHtml } from "./comun.js";
import { cambio, hallazgos } from "./hallazgos.js";

const LOS_QUE_MAS = 8;
const mayuscula = (texto) => String(texto || "").replace(/^./, (letra) => letra.toUpperCase());

function cifras({ totales, panorama: { anterior, entregas } }) {
  const porcentaje = anterior.disponible ? cambio(totales.solicitudes, anterior.solicitudes) : null;
  return cifrasHtml([
    {
      nombre: "Solicitudes",
      valor: totales.solicitudes,
      detalle: porcentaje === null ? "" : porcentaje === 0 ? "igual que antes" : `${numero(Math.abs(porcentaje))}% ${porcentaje > 0 ? "más" : "menos"} que antes`,
    },
    { nombre: "Productos distintos", valor: totales.productos_distintos },
    {
      nombre: "Demora en llegar",
      valor: entregas.dias === null ? "–" : demora(entregas.dias),
      detalle: entregas.dias === null ? "faltan entregas" : "",
    },
    { nombre: "Sin entregar", valor: entregas.sin_entregar, tono: entregas.sin_entregar ? "pendiente" : "listo" },
  ]);
}

const hallazgoHtml = ({ icono: dibujo, tono = "neutro", titulo, texto, enlace, accion }) => {
  const dentro = `
    <span class="rep-sello" data-tono="${tono}">${icono(dibujo, 20)}</span>
    <span><strong>${escapar(titulo)}</strong><small>${escapar(texto)}</small></span>
    ${enlace || accion ? icono("derecha", 18) : ""}`;
  if (enlace) {
    return `<li><a href="${enlace}">${dentro}</a></li>`;
  }
  return accion
    ? `<li><button type="button" data-accion="${accion}">${dentro}</button></li>`
    : `<li><div>${dentro}</div></li>`;
};

function loQueMasSePide(productos) {
  const orden = [...productos]
    .sort((a, b) => b.total_solicitudes - a.total_solicitudes || b.total_unidades - a.total_unidades)
    .slice(0, LOS_QUE_MAS);
  return panelHtml({
    titulo: "Lo que más se pide",
    lado: '<a class="boton fantasma chico" href="#/reportes/productos">Ver todos</a>',
    cuerpo: barrasHtml(
      orden.map(({ nombre, total_solicitudes: veces, total_unidades: total, unidad, unidad_en_conflicto: mezcla }) => ({
        nombre,
        valor: veces,
        texto: `${contar(veces, "vez", "veces")}<small>${mezcla ? "" : escapar(cantidadConUnidad(total, unidad))}</small>`,
      }))
    ),
  });
}

function atipicosHtml(atipicos) {
  if (!atipicos.length) {
    return "";
  }
  return panelHtml({
    id: "rep-atipicos",
    titulo: "Cantidades raras",
    bajada: "Pedidos muy por encima de lo habitual. No se usan para estimar lo que hay que comprar.",
    cuerpo: `<ul class="rep-atipicos">${atipicos
      .map(
        (pedido) => `
          <li><a href="#/solicitudes/${pedido.solicitud_id}">
            <span><strong>${escapar(pedido.producto)}</strong>
              <small>#${pedido.solicitud_id} · ${escapar(pedido.equipo)} · ${escapar(pedido.fecha_corta)}</small></span>
            <span><b>${numero(pedido.cantidad)}</b><small>lo normal es ${numero(pedido.valor_tipico)}</small></span>
            ${icono("derecha", 18)}
          </a></li>`
      )
      .join("")}</ul>`,
  });
}

/** Recien con un año de pedidos se puede hablar de temporadas. */
function temporadasHtml(temporadas) {
  if (!temporadas?.disponible) {
    return "";
  }
  return panelHtml({
    titulo: "En qué meses se pide más",
    bajada: `El más alto es ${escapar(temporadas.mes_peak.mes)}; el más bajo, ${escapar(temporadas.mes_mas_bajo.mes)}.`,
    cuerpo: columnasHtml(
      temporadas.meses.map(({ mes, unidades }) => ({
        etiqueta: mayuscula(mes).slice(0, 3),
        titulo: mayuscula(mes),
        valor: unidades,
      }))
    ),
  });
}

export function crearResumen({ caja, porSemana }) {
  function todo(datos) {
    if (!datos.productos.length) {
      return `<section class="panel"><div class="vacio">${icono("reportes", 28)}<h2>Sin pedidos en este período</h2>
        <p>Elige uno más largo, u otro equipo.</p></div></section>`;
    }
    const { periodo, panorama } = datos;
    return `
      <div class="cifras">${cifras(datos)}</div>
      ${panelHtml({ titulo: "Lo importante", cuerpo: `<ul class="rep-hallazgos">${hallazgos(datos).map(hallazgoHtml).join("")}</ul>` })}
      <div class="rep-dos">
        <div>${panelHtml({
          titulo: "Solicitudes en el tiempo",
          lado: agrupacionHtml(porSemana(), { semana: "Por semana", mes: "Por mes" }),
          cuerpo: `${evolucionHtml(panorama.serie_solicitudes, periodo)}
            ${periodo.incompleto ? `<p class="rep-nota">${porSemana() ? "La última semana" : "El último mes"} aún no termina.</p>` : ""}`,
        })}${temporadasHtml(datos.analisis?.estacionalidad)}</div>
        <div>${loQueMasSePide(datos.productos)}</div>
      </div>
      ${atipicosHtml(datos.atipicos)}`;
  }

  caja.addEventListener("click", ({ target }) => {
    if (target.closest('[data-accion="revisar"]')) {
      caja.querySelector("#rep-atipicos").scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });

  return { pintar: (datos) => pintar(caja, todo(datos)) };
}
