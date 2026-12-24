// Dos utilidades de administracion, poco usadas: se cargan solo al abrirlas.

import { nombreEstado } from "../../compartido/estados.js";
import { fechaExacta } from "../../compartido/fechas.js";
import { contar, escapar } from "../../compartido/texto.js";
import { crearVentana } from "../../compartido/ventanas.js";
import { apiRequest } from "../../nucleo/api.js";
import { mostrarMensaje } from "../../nucleo/mensajes.js";
import { pedirResumen } from "../../nucleo/pulso.js";

/** El estado de cada solicitud sale de sus productos: corrige las que no calzan. */
export async function revisarEstados() {
  mostrarMensaje("Revisando…", { fijo: true });
  const { checked, repaired, details = [] } = await apiRequest("/api/admin/repair-consistency", {
    method: "POST",
  });
  if (!repaired) {
    mostrarMensaje(`Todo en orden: ${contar(checked, "solicitud revisada", "solicitudes revisadas")}`);
    return;
  }
  mostrarMensaje(`${contar(repaired, "solicitud corregida", "solicitudes corregidas")}`);
  crearVentana({
    titulo: contar(repaired, "solicitud corregida", "solicitudes corregidas"),
    bajada: `De ${checked} revisadas`,
    clase: "ventana-angosta",
    cuerpo: `<ul class="registro">${details
      .map(
        ({ id, from, to }) =>
          `<li><a href="#/solicitudes/${id}">#${id}</a> ${nombreEstado(from)} → <strong>${nombreEstado(to)}</strong></li>`
      )
      .join("")}</ul>`,
  });
  await pedirResumen();
}

export async function verErrores() {
  const { data: errores = [] } = await apiRequest("/api/admin/error-log");
  crearVentana({
    titulo: "Errores del servidor",
    bajada: "Desde que partió por última vez",
    clase: "ventana-ancha",
    cuerpo: errores.length
      ? `<ul class="registro">${errores
          .map(
            (error) => `
              <li>
                <span class="estado" data-tono="${error.status >= 500 ? "mal" : "pendiente"}">${escapar(error.status)}</span>
                <div><strong>${escapar(error.message)}</strong>
                <small>${escapar(error.method)} ${escapar(error.path)}</small>
                <small>${fechaExacta(error.ts)}${error.user ? ` · ${escapar(error.user)}` : ""}</small></div>
              </li>`
          )
          .join("")}</ul>`
      : '<div class="vacio"><h3>Sin errores</h3><p>No se ha registrado ninguno.</p></div>',
  });
}
