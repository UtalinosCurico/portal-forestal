// Avisos internos entre partes del portal que no se conocen entre si.
//
//   sesion-vencida   el servidor ya no reconoce la sesion
//   sesion-cerrada   salio la persona, por lo que haya sido
//   vista            se abrio una pantalla: su nombre
//   empresa          se cambio de empresa: { quedarse } en la misma direccion
//   resumen          llego el conteo de cada bandeja
//   novedad          llego una notificacion nueva: { tipo, referencia_id, ... }
//   refrescar        lo que esta en pantalla pudo cambiar (se envio la cola)
//   version-nueva    el servidor ya tiene otra version del portal
//   sin-respuesta    se esta mostrando lo guardado: { desde }
//   con-respuesta    el servidor volvio a contestar
//   cola             cambiaron las acciones que esperan señal
//   cola-rechazada   el servidor no acepto una de ellas: { descripcion, mensaje }

const PREFIJO = "portal:";

export function emitir(nombre, detalle = null) {
  window.dispatchEvent(new CustomEvent(PREFIJO + nombre, { detail: detalle }));
}

export function escuchar(nombre, accion, senal) {
  window.addEventListener(PREFIJO + nombre, (evento) => accion(evento.detail), { signal: senal });
}
