// Análisis: que productos concentran el consumo, cuales se piden juntos, que
// pide cada equipo y si hay temporadas.

import { pintar } from "../../compartido/dom.js";
import { barrasHtml, columnasHtml } from "../../compartido/graficos.js";
import { contar, escapar, numero } from "../../compartido/texto.js";
import { enlaceProducto, faltanDatosHtml, panelHtml, vacioHtml } from "./comun.js";

const LOS_PRIMEROS = 12;
const CRITERIOS = {
  abc: "Por cantidad",
  abc_por_frecuencia: "Por veces que se pide",
};
const TONO_CLASE = { A: "listo", B: "gestion", C: "neutro" };
const mayuscula = (texto) => String(texto || "").replace(/^./, (letra) => letra.toUpperCase());

function concentracionHtml(analisis, criterio) {
  const abc = analisis?.[criterio];
  return panelHtml({
    titulo: "En qué se va el consumo",
    bajada: abc?.disponible ? `${escapar(abc.resumen.frase)}.` : "",
    lado: `<div class="segmentado" role="group" aria-label="Ordenar">${Object.entries(CRITERIOS)
      .map(
        ([id, nombre]) =>
          `<button type="button" data-criterio="${id}" aria-pressed="${id === criterio}">${nombre}</button>`
      )
      .join("")}</div>`,
    cuerpo: abc?.disponible
      ? `<ol class="rep-abc">${abc.productos
          .slice(0, LOS_PRIMEROS)
          .map(
            ({ clase, nombre, participacion, acumulado }) => `
              <li><b class="estado" data-tono="${TONO_CLASE[clase] || "neutro"}">${clase}</b>
                <a href="${enlaceProducto(nombre)}">${escapar(nombre)}</a>
                <i style="--parte:${(participacion / (abc.productos[0].participacion || 1)).toFixed(4)}"></i>
                <b>${numero(participacion)}%</b><small title="Sumando desde el primero">${numero(acumulado)}%</small></li>`
          )
          .join("")}</ol>
        <p class="rep-nota">A: suman el 80%. B: hasta el 95%. C: el resto. Mide volumen, no costo: el portal no guarda precios.${
          abc.advertencia_unidades ? " Compara unidades distintas (pares, rollos, litros): úsalo como referencia." : ""
        }</p>`
      : faltanDatosHtml(abc?.mensaje || "Sin información."),
  });
}

function juntosHtml(asociados) {
  let cuerpo;
  if (!asociados?.disponible) {
    cuerpo = faltanDatosHtml(asociados?.mensaje || "Sin información.");
  } else if (!asociados.pares.length) {
    cuerpo = vacioHtml(
      "visto",
      "Nada que se repita",
      `En ${contar(asociados.solicitudes_analizadas, "solicitud", "solicitudes")} con más de un producto, ninguna combinación aparece más que por azar.`
    );
  } else {
    cuerpo = `<ul class="rep-juntos">${asociados.pares
      .map(
        (par) => `
          <li><b>${numero(par.confianza)}%</b><span>de las veces que se pide <strong>${escapar(par.producto)}</strong>,
            también se pide <strong>${escapar(par.se_pide_con)}</strong>
            <small>${contar(par.veces_juntos, "vez", "veces")} juntos</small></span></li>`
      )
      .join("")}</ul>`;
  }
  return panelHtml({
    titulo: "Se piden juntos",
    bajada: "Para comprarlos de una vez.",
    cuerpo,
  });
}

function equiposHtml({ equipos = [], concentraciones = [] } = {}) {
  return panelHtml({
    titulo: "Consumo por equipo",
    cuerpo: `
      ${
        equipos.length
          ? barrasHtml(
              equipos.map(({ equipo, unidades, solicitudes, participacion_unidades: parte }) => ({
                nombre: equipo,
                valor: unidades,
                texto: `${numero(parte)}% <small>en ${contar(solicitudes, "solicitud", "solicitudes")}</small>`,
              }))
            )
          : '<p class="rep-nota">Sin equipos con movimiento en el período.</p>'
      }
      <h3>Piden más de lo que les corresponde</h3>
      ${
        concentraciones.length
          ? `<ul class="rep-juntos">${concentraciones
              .map(
                (caso) => `
                  <li><b>${numero(caso.participacion_del_producto)}%</b><span>de <strong>${escapar(caso.producto)}</strong>
                    se lo lleva <strong>${escapar(caso.equipo)}</strong>
                    <small>Por su actividad sería el ${numero(caso.participacion_esperada)}%</small></span></li>`
              )
              .join("")}</ul>`
          : '<p class="rep-nota">Ningún equipo pide un producto muy por encima de lo que le corresponde.</p>'
      }`,
  });
}

function temporadasHtml(temporadas) {
  return panelHtml({
    titulo: "Temporadas del año",
    bajada: temporadas?.disponible
      ? `El mes que más se pide es ${escapar(temporadas.mes_peak.mes)}; el que menos, ${escapar(temporadas.mes_mas_bajo.mes)}.`
      : "",
    cuerpo: temporadas?.disponible
      ? columnasHtml(
          temporadas.meses.map(({ mes, unidades }) => ({
            etiqueta: mayuscula(mes).slice(0, 3),
            titulo: mayuscula(mes),
            valor: unidades,
          }))
        )
      : faltanDatosHtml(temporadas?.mensaje || "Sin información."),
  });
}

export function crearAnalisis({ caja }) {
  let datos = null;
  let criterio = "abc";

  const pintarTodo = () =>
    pintar(
      caja,
      `<div class="rep-dos">
         <div>${concentracionHtml(datos.analisis, criterio)}${juntosHtml(datos.analisis?.asociados)}</div>
         <div>${equiposHtml(datos.analisis?.equipos)}${temporadasHtml(datos.analisis?.estacionalidad)}</div>
       </div>`
    );

  caja.addEventListener("click", (evento) => {
    const boton = evento.target.closest("[data-criterio]");
    if (boton) {
      criterio = boton.dataset.criterio;
      pintarTodo();
      caja.querySelector(`[data-criterio="${criterio}"]`).focus();
    }
  });

  return {
    pintar(nuevos) {
      datos = nuevos;
      pintarTodo();
    },
  };
}
