// Equipos: una tarjeta por equipo, con cuanto pide, cuanto espera y en que.

import { pintar } from "../../compartido/dom.js";
import { dias } from "../../compartido/fechas.js";
import { contar, escapar, numero } from "../../compartido/texto.js";
import { cantidadConUnidad } from "../../compartido/unidades.js";
import { demora, enlaceProducto, vacioHtml } from "./comun.js";

function tarjetaHtml(equipo, { anterior, notables }) {
  const { solicitudes, participacion, antes, productos, sin_entregar: pendientes, mas_antigua: antigua } = equipo;
  const datos = [
    ["Solicitudes", numero(solicitudes), anterior.disponible ? `antes ${numero(antes)}` : ""],
    ["Demora en llegar", equipo.dias === null ? "–" : demora(equipo.dias), equipo.dias === null ? "faltan entregas" : ""],
    ["Sin entregar", numero(pendientes), pendientes ? antigua.dias < 1 ? "de hoy" : `la más antigua, ${dias(antigua.dias)}` : ""],
  ];
  return `
    <article class="panel rep-equipo">
      <header><h2>${escapar(equipo.equipo)}</h2><span>${numero(participacion)}% del total</span>
        <i style="--parte:${participacion / 100}"></i></header>
      <dl>${datos
        .map(([nombre, valor, detalle]) => `<div><dt>${nombre}</dt><dd>${valor}${detalle ? `<small>${detalle}</small>` : ""}</dd></div>`)
        .join("")}</dl>
      <h3>Lo que más pide</h3>
      <ul>${productos
        .map(
          ({ nombre, unidades, unidad, veces }) => `
            <li><a href="${enlaceProducto(nombre)}">${escapar(nombre)}</a>
              <span>${contar(veces, "vez", "veces")}${unidad ? ` · ${escapar(cantidadConUnidad(unidades, unidad))}` : ""}</span></li>`
        )
        .join("")}</ul>
      ${notables
        .map(
          ({ producto, participacion_del_producto: parte }) =>
            `<p class="aviso-nota">Pide casi todo lo de <strong>${escapar(producto)}</strong>: ${numero(parte)}% del total.</p>`
        )
        .join("")}
    </article>`;
}

export function crearEquipos({ caja }) {
  return {
    pintar({ panorama: { equipos, anterior }, analisis }) {
      const casos = analisis?.equipos?.concentraciones || [];
      pintar(
        caja,
        equipos.length
          ? `<div class="rep-equipos">${equipos
              .map((equipo) =>
                tarjetaHtml(equipo, {
                  anterior,
                  // Solo lo que de verdad llama la atencion.
                  notables: casos
                    .filter((caso) => caso.equipo === equipo.equipo && caso.participacion_del_producto >= 70)
                    .slice(0, 2),
                })
              )
              .join("")}</div>`
          : `<section class="panel">${vacioHtml("equipo", "Sin pedidos en este período", "Elige uno más largo, u otro equipo.")}</section>`
      );
    },
  };
}
