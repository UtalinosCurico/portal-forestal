// Que puede hacer cada quien con una solicitud, y cual es el paso que sigue.
// Son funciones puras: no tocan la pagina ni el servidor (que revisa lo mismo
// por su cuenta), asi se prueban solas en backend/tests/pantallaSolicitudes.test.js.

const OFICINA = ["ADMIN", "SUPERVISOR"];
const CERRADAS = ["ENTREGADO", "RECHAZADO"];

export function permisosSobre(solicitud, rol) {
  const oficina = OFICINA.includes(rol);
  const cerrada = CERRADAS.includes(solicitud.estado);
  const pendiente = solicitud.estado === "PENDIENTE";
  return {
    gestionar: oficina,
    // Agregar o quitar productos solo antes de que alguien la tome: despues ya
    // hay compras en curso.
    agregarProductos: pendiente,
    quitarProductos: pendiente && (solicitud.items?.length || 0) > 1,
    editarProductos: oficina || !cerrada,
    editarComentario: oficina || pendiente,
    confirmarRecepcion: !oficina && solicitud.estado === "EN_DESPACHO",
    anotar: oficina || rol === "JEFE_FAENA",
  };
}

/** Cuenta los productos por estado. Los que quedaron fuera no avanzan. */
export function contarProductos(items = []) {
  const cuenta = { POR_GESTIONAR: 0, GESTIONADO: 0, ENVIADO: 0, ENTREGADO: 0, fuera: 0 };
  for (const { estado_item: estado = "POR_GESTIONAR" } of items) {
    if (estado in cuenta) {
      cuenta[estado] += 1;
    } else {
      cuenta.fuera += 1;
    }
  }
  const enCurso = items.length - cuenta.fuera;
  return {
    ...cuenta,
    enCurso,
    porDespachar: cuenta.POR_GESTIONAR + cuenta.GESTIONADO,
    porEntregar: enCurso - cuenta.ENTREGADO,
  };
}

/**
 * El boton principal: lo que corresponde hacer ahora con esta solicitud, o null
 * si no hay nada pendiente para esta persona.
 */
export function pasoSiguiente(solicitud, rol) {
  const permisos = permisosSobre(solicitud, rol);
  if (permisos.confirmarRecepcion) {
    return { estado: "ENTREGADO", texto: "Confirmar recepción" };
  }
  if (!permisos.gestionar) {
    return null;
  }
  return (
    {
      PENDIENTE: { estado: "EN_REVISION", texto: "Pasar a gestión" },
      EN_REVISION: { estado: "EN_DESPACHO", texto: "Despachar todo" },
      APROBADO: { estado: "EN_DESPACHO", texto: "Despachar todo" },
      EN_DESPACHO: { estado: "ENTREGADO", texto: "Marcar entregada" },
    }[solicitud.estado] || null
  );
}

const ORDEN = ["PENDIENTE", "EN_REVISION", "APROBADO", "EN_DESPACHO", "ENTREGADO"];

const productos = (cantidad) => (cantidad === 1 ? "1 producto" : `${cantidad} productos`);

function sinGestionar({ POR_GESTIONAR: faltan, porDespachar }) {
  if (!faltan) {
    return "";
  }
  if (faltan === porDespachar) {
    return faltan === 1 ? " Todavía está por gestionar." : " Todavía están todos por gestionar.";
  }
  return faltan === 1
    ? " Uno todavía está por gestionar."
    : ` ${faltan} todavía están por gestionar.`;
}

/**
 * Lo que hay que preguntar antes de cambiar el estado de la solicitud completa,
 * o null si el cambio no arrastra nada que la persona no este viendo.
 */
export function preguntaAntesDe(solicitud, destino, rol) {
  if (destino === "RECHAZADO") {
    return {
      titulo: "¿Rechazar esta solicitud?",
      mensaje: "Quien la pidió recibirá un aviso. Después se puede reabrir.",
      aceptar: "Rechazar",
      peligro: true,
    };
  }
  if (ORDEN.indexOf(destino) < ORDEN.indexOf(solicitud.estado)) {
    return {
      titulo: "¿Volver atrás?",
      mensaje: "La solicitud retrocede en el proceso. Sus productos conservan el estado que tienen.",
      aceptar: "Volver atrás",
      peligro: true,
    };
  }
  const cuenta = contarProductos(solicitud.items);
  if (destino === "EN_DESPACHO" && cuenta.porDespachar) {
    return {
      titulo: "¿Despachar todo?",
      mensaje: `${productos(cuenta.porDespachar)} ${
        cuenta.porDespachar === 1 ? "pasa" : "pasan"
      } a enviado.${sinGestionar(cuenta)}`,
      aceptar: "Despachar todo",
    };
  }
  if (destino === "ENTREGADO" && cuenta.porEntregar) {
    return {
      titulo: "¿Llegó todo?",
      mensaje: `${productos(cuenta.porEntregar)} ${
        cuenta.porEntregar === 1 ? "queda entregado" : "quedan entregados"
      } y la solicitud se cierra.${
        OFICINA.includes(rol) ? "" : " Si faltó algo, cancela y avísalo en Mensajes."
      }`,
      aceptar: "Sí, llegó todo",
    };
  }
  return null;
}
