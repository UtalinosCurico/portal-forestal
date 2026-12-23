// Pregunta de confirmacion con el estilo del portal. Reemplaza a
// window.confirm, que en el celular parece un error del sistema y no distingue
// una accion que borra de una que no.
//
//   if (!(await confirmar({ titulo, mensaje, aceptar, peligro }))) return;

import { cerrarVentana, crearVentana } from "./ventanas.js";
import { escapar } from "./texto.js";

export function confirmar({
  titulo = "¿Confirmas esta acción?",
  mensaje = "",
  aceptar = "Confirmar",
  cancelar = "Cancelar",
  peligro = false,
} = {}) {
  return new Promise((resolver) => {
    let respuesta = false;
    const ventana = crearVentana({
      titulo,
      clase: "ventana-pregunta",
      cuerpo: mensaje ? `<p>${escapar(mensaje)}</p>` : "",
      pie: `
        <button type="button" class="boton suave" data-cerrar ${peligro ? "data-foco" : ""}>${escapar(cancelar)}</button>
        <button type="button" class="boton ${peligro ? "peligro" : ""}" data-aceptar ${peligro ? "" : "data-foco"}>${escapar(aceptar)}</button>`,
      alCerrar: () => resolver(respuesta),
    });
    ventana.querySelector("[role=dialog]").setAttribute("role", "alertdialog");
    ventana.querySelector("[data-aceptar]").addEventListener("click", () => {
      respuesta = true;
      cerrarVentana(ventana);
    });
  });
}

/**
 * Para `antesDeCerrar`: si quedo algo escrito sin guardar, pregunta antes de
 * perderlo.
 */
export const cuidarCambios = (hayCambios) => async () =>
  !hayCambios() ||
  confirmar({
    titulo: "¿Salir sin guardar?",
    mensaje: "Se pierde lo que cambiaste.",
    aceptar: "Salir sin guardar",
    cancelar: "Seguir editando",
    peligro: true,
  });
