// La franja que avisa que no hay señal, que se esta viendo lo guardado o que
// algo espera para enviarse. Y el envio de esa cola cuando vuelve la conexion.

import { confirmar } from "../compartido/dialogo.js";
import { porId, pintar, mostrar } from "../compartido/dom.js";
import { haceCuanto } from "../compartido/fechas.js";
import { icono } from "../compartido/iconos.js";
import { contar, escapar } from "../compartido/texto.js";
import { cerrarVentana, crearVentana } from "../compartido/ventanas.js";
import { accionesDeCola, descartarDeCola, enviarCola, reintentarDeCola } from "./cola.js";
import { estado } from "./estado.js";
import { emitir, escuchar } from "./eventos.js";
import { intentar, mostrarMensaje } from "./mensajes.js";

let enEspera = 0;
let rechazadas = 0;
let guardadoDesde = null;

function pintarFranja() {
  const franja = porId("franja-conexion");
  const partes = [];
  if (!navigator.onLine) {
    partes.push("Sin conexión");
  } else if (guardadoDesde) {
    partes.push("Señal débil");
  }
  if (guardadoDesde) {
    partes.push(`estás viendo lo guardado ${escapar(haceCuanto(guardadoDesde))}`);
  }
  const enCola = [
    enEspera && `${contar(enEspera, "acción", "acciones")} por enviar`,
    rechazadas && `${rechazadas} sin poder enviar`,
  ].filter(Boolean);
  const cola = enCola.length
    ? `<button type="button" data-ver-cola>${enCola.join(" · ")}</button>`
    : "";
  const visible = Boolean(estado.user && (partes.length || enCola.length));
  pintar(franja, visible ? `${icono("sinSenal", 16)}<span>${partes.join(": ")}</span>${cola}` : "");
  mostrar(franja, visible);
  document.documentElement.classList.toggle("con-franja", visible);
}

async function contarCola() {
  const acciones = await accionesDeCola();
  rechazadas = acciones.filter(({ rechazo }) => rechazo).length;
  enEspera = acciones.length - rechazadas;
  pintarFranja();
}

/** Envia lo pendiente y refresca la pantalla: ver el pedido evita repetirlo. */
export async function vaciarCola() {
  if (!enEspera) {
    return;
  }
  const enviadas = await enviarCola();
  if (enviadas) {
    mostrarMensaje(`Volvió la señal: ${contar(enviadas, "acción enviada", "acciones enviadas")}`);
    emitir("refrescar");
  }
}

/** Lo que lleva adentro, para reconocerla y no perder un texto largo. */
function contenidoDe({ body }) {
  const datos = JSON.parse(body || "{}");
  if (Array.isArray(datos.items)) {
    return datos.items.map((producto) => `${producto.cantidad} ${producto.nombre_item}`).join(", ");
  }
  return (
    datos.mensaje || datos.comentario || datos.comentario_gestion || (datos.imagen_data ? "Una foto" : "")
  );
}

function accionHtml(accion) {
  const contenido = contenidoDe(accion);
  return `
    <article data-accion="${escapar(accion.id)}">
      <div>
        <strong>${escapar(accion.description || "Cambio pendiente")}</strong>
        ${contenido ? `<p>${escapar(contenido)}</p>` : ""}
        ${
          accion.rechazo
            ? `<small class="cola-rechazo">No se pudo enviar: ${escapar(accion.rechazo)}</small>`
            : `<small>${escapar(haceCuanto(new Date(accion.timestamp)))}</small>`
        }
      </div>
      <span class="cola-botones">
        <button type="button" class="boton fantasma chico" data-descartar>Descartar</button>
        ${accion.rechazo ? '<button type="button" class="boton suave chico" data-reintentar>Reintentar</button>' : ""}
      </span>
    </article>`;
}

async function abrirCola() {
  const ventana = crearVentana({
    titulo: "Por enviar",
    bajada: enEspera ? "Se envía solo cuando vuelva la señal." : "",
    clase: "ventana-angosta",
    cuerpo: '<div class="cola"></div>',
  });
  const lista = ventana.querySelector(".cola");
  let acciones = [];
  const pintarLista = async () => {
    acciones = await accionesDeCola();
    if (!acciones.length) {
      cerrarVentana(ventana);
      return;
    }
    lista.innerHTML = acciones.map(accionHtml).join("");
  };
  lista.addEventListener("click", ({ target }) => {
    const boton = target.closest("button");
    const accion = acciones.find(({ id }) => id === target.closest("[data-accion]")?.dataset.accion);
    if (!boton || !accion) {
      return;
    }
    intentar(async () => {
      if (boton.matches("[data-reintentar]")) {
        await reintentarDeCola(accion);
        await contarCola();
        await vaciarCola();
      } else if (
        await confirmar({
          titulo: "¿Descartarla?",
          mensaje: `${accion.description || "El cambio"} no se va a enviar.`,
          aceptar: "Descartar",
          peligro: true,
        })
      ) {
        await descartarDeCola(accion.id);
      }
      await pintarLista();
    });
  });
  await pintarLista();
}

export function vigilarConexion() {
  window.addEventListener("offline", pintarFranja);
  window.addEventListener("online", () => {
    pintarFranja();
    vaciarCola();
    emitir("refrescar");
  });
  porId("franja-conexion").addEventListener("click", (evento) => {
    if (evento.target.closest("[data-ver-cola]")) {
      abrirCola();
    }
  });
  escuchar("cola", contarCola);
  escuchar("cola-rechazada", ({ descripcion, mensaje }) => {
    mostrarMensaje(`No se pudo enviar "${descripcion || "un cambio"}": ${mensaje}`, { error: true });
  });
  escuchar("sin-respuesta", ({ desde }) => {
    guardadoDesde = desde;
    pintarFranja();
  });
  // El navegador dice "en linea" aunque la señal no alcance: que el servidor
  // conteste es la prueba de que ya se puede enviar.
  escuchar("con-respuesta", () => {
    if (guardadoDesde) {
      guardadoDesde = null;
      pintarFranja();
    }
    vaciarCola();
  });
  contarCola();
}

export const revisarCola = contarCola;

/** Antes de salir: lo que falta por enviar queda en este equipo, esperando. */
export async function puedeSalir() {
  await contarCola();
  return (
    !enEspera ||
    confirmar({
      titulo: "¿Cerrar sesión sin enviar?",
      mensaje: `${contar(enEspera, "acción espera", "acciones esperan")} señal. Se enviará cuando vuelvas a entrar en este equipo.`,
      aceptar: "Cerrar sesión",
    })
  );
}
