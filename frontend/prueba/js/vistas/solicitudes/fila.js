// Una solicitud en una lista: la bandeja e Inicio la muestran igual.

import { ESTADO_SOLICITUD, fichaSolicitud } from "../../compartido/estados.js";
import { etiquetaTiempo } from "../../compartido/fechas.js";
import { icono } from "../../compartido/iconos.js";
import { contar, escapar } from "../../compartido/texto.js";
import { esOficina } from "../../nucleo/estado.js";
import { resumenActual } from "../../nucleo/pulso.js";
import { partesDeAvance, partirResumen } from "./textos.js";

const ABIERTAS = ["PENDIENTE", "EN_REVISION", "APROBADO", "EN_DESPACHO"];

const estaAbierta = (solicitud) => ABIERTAS.includes(solicitud.estado) && !solicitud.archivado;

export function filaHtml(solicitud) {
  const [producto, resto] = partirResumen(solicitud);
  const quien = [
    `#${solicitud.id}`,
    // En faena todas son del mismo equipo: repetirlo en cada fila no dice nada.
    esOficina() && (solicitud.nombre_equipo || solicitud.equipo),
    solicitud.solicitante_name,
  ].filter(Boolean);
  const dias = Number(solicitud.dias_sin_movimiento || 0);
  const detenida =
    estaAbierta(solicitud) && dias >= Number(resumenActual()?.dias_sin_movimiento || 3);
  const mensajes = Number(solicitud.total_mensajes || 0);
  const { nombre: estado, tono } = ESTADO_SOLICITUD[solicitud.estado] || { nombre: solicitud.estado };
  // Lo que falta interesa cuando ya empezo a moverse: todo igual no dice nada.
  const avance = estaAbierta(solicitud) ? partesDeAvance(solicitud.item_status_summary) : [];
  const pie = [
    solicitud.archivado
      ? '<span class="estado es-texto">Archivada</span>'
      : `<span class="estado es-texto" data-tono="${tono || "neutro"}">${escapar(estado)}</span>`,
    detenida
      ? `<span class="fila-detenida">${contar(dias, "día")} detenida</span>`
      : avance.length > 1 && `<span>${avance[0].texto}</span>`,
    mensajes &&
      `<span class="fila-mensajes">${icono("mensaje", 15)}${mensajes}<span class="sr-only"> ${mensajes === 1 ? "mensaje" : "mensajes"}</span></span>`,
  ].filter(Boolean);
  return `
    <a class="fila" href="#/solicitudes/${solicitud.id}" data-id="${solicitud.id}">
      ${fichaSolicitud(solicitud)}
      <span class="fila-que"><strong>${escapar(producto)}</strong>${resto ? ` <small>${resto}</small>` : ""}</span>
      ${etiquetaTiempo(solicitud.created_at)}
      <span class="fila-quien">${escapar(quien.join(" · "))}</span>
      <span class="fila-pie">${pie.join("")}</span>
    </a>`;
}
