// Los mensajes de una solicitud. Lo que se esta escribiendo no se toca nunca al
// refrescar, y se guarda si se pasa a otra solicitud y se vuelve.

import { confirmar } from "../../compartido/dialogo.js";
import { esAngosto } from "../../compartido/dispositivo.js";
import { mostrar, pintar } from "../../compartido/dom.js";
import { etiquetaTiempo } from "../../compartido/fechas.js";
import { icono } from "../../compartido/iconos.js";
import { escapar } from "../../compartido/texto.js";
import { cerrarVentana, crearVentana } from "../../compartido/ventanas.js";
import { esOficina, estado } from "../../nucleo/estado.js";
import { escuchar } from "../../nucleo/eventos.js";
import { intentar, intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";
import * as datos from "./datos.js";
import { prepararFoto } from "./fotos.js";
import { etiquetaDeContacto } from "./textos.js";

const borradores = new Map(); // solicitud → { texto, destinatario, foto }
escuchar("sesion-cerrada", () => borradores.clear());

const yo = () => Number(estado.user?.id);

/**
 * A quien va dirigido si no se elige: con quien se venia hablando; si no, desde
 * la oficina a quien pidio y desde faena a la oficina.
 */
export function destinatarioPorDefecto(solicitud, miId, deOficina) {
  const contactos = solicitud.contactos || [];
  const sirve = (id) => contactos.some((contacto) => Number(contacto.id) === Number(id));
  for (const mensaje of [...(solicitud.mensajes || [])].reverse()) {
    const otro =
      Number(mensaje.remitente_id) === miId ? mensaje.destinatario_id : mensaje.remitente_id;
    if (otro && sirve(otro)) {
      return Number(otro);
    }
  }
  if (deOficina && sirve(solicitud.solicitante_id)) {
    return Number(solicitud.solicitante_id);
  }
  const deLaOficina = contactos.find(({ rol }) => ["ADMIN", "SUPERVISOR"].includes(rol));
  return Number((deLaOficina || contactos[0])?.id) || null;
}

function mensajeHtml(mensaje) {
  const mio = Number(mensaje.remitente_id) === yo();
  const para = mensaje.destinatario_nombre && Number(mensaje.destinatario_id) !== yo();
  return `
    <small>${mio ? "" : escapar(mensaje.remitente_nombre)}${para ? ` ${mio ? "Para" : "para"} ${escapar(mensaje.destinatario_nombre)}` : ""}</small>
    ${mensaje.mensaje ? `<p>${escapar(mensaje.mensaje)}</p>` : ""}
    ${mensaje.tiene_imagen ? `<button type="button" class="foto" data-foto="${mensaje.id}" aria-label="Ver la foto">${icono("adjuntar", 20)}</button>` : ""}
    ${etiquetaTiempo(mensaje.created_at)}`;
}

export function crearConversacion({ caja, senal, alEnviar }) {
  caja.innerHTML = `
    <div class="charla-mensajes" role="log" aria-label="Conversación"></div>
    <form class="redactar hidden" novalidate>
      <label class="redactar-para"><span>Para</span><select name="destinatario"></select></label>
      <div class="redactar-foto hidden"></div>
      <div class="redactar-fila">
        <label class="boton-icono" title="Adjuntar una foto">${icono("adjuntar", 20)}<span class="sr-only">Adjuntar una foto</span>
          <input type="file" accept="image/*" class="sr-only" /></label>
        <textarea name="mensaje" rows="1" maxlength="2000" placeholder="Escribe un mensaje" aria-label="Mensaje"></textarea>
        <button type="submit" class="boton" aria-label="Enviar">${icono("enviar", 19)}</button>
      </div>
    </form>`;
  const lista = caja.querySelector(".charla-mensajes");
  const formulario = caja.querySelector("form");
  const { destinatario, mensaje: campo } = formulario.elements;
  const vistaFoto = caja.querySelector(".redactar-foto");
  let solicitud = null;
  let foto = null;

  const vigia = new IntersectionObserver((entradas) => {
    for (const { isIntersecting, target } of entradas) {
      if (isIntersecting) {
        vigia.unobserve(target);
        cargarFoto(target);
      }
    }
  });
  senal.addEventListener("abort", () => vigia.disconnect());

  async function cargarFoto(boton) {
    try {
      const { imagen_data: imagen } = await datos.traerFoto(solicitud.id, boton.dataset.foto, senal);
      if (String(imagen).startsWith("data:image/")) {
        const elemento = new Image();
        elemento.alt = "Foto adjunta";
        elemento.src = imagen;
        await elemento.decode().catch(() => {});
        const abajo = estaAlFinal();
        boton.replaceChildren(elemento);
        if (abajo) {
          irAlFinal();
        }
      }
    } catch (error) {
      if (!error.cancelado) {
        boton.textContent = "No se pudo cargar. Toca para reintentar.";
        boton.dataset.fallo = "1";
      }
    }
  }

  function verFoto(boton) {
    const imagen = boton.querySelector("img");
    if (!imagen) {
      if (boton.dataset.fallo) {
        delete boton.dataset.fallo;
        boton.innerHTML = icono("adjuntar", 20);
        cargarFoto(boton);
      }
      return;
    }
    const id = Number(boton.dataset.foto);
    const mensaje = solicitud.mensajes.find((uno) => uno.id === id);
    const puedeQuitar = esOficina() || Number(mensaje?.remitente_id) === yo();
    const ventana = crearVentana({
      titulo: mensaje?.imagen_nombre || "Foto",
      bajada: mensaje?.remitente_nombre || "",
      clase: "ventana-foto",
      cuerpo: `<img src="${escapar(imagen.src)}" alt="Foto adjunta" />`,
      pie: `
        ${puedeQuitar ? '<button type="button" class="boton suave peligro al-inicio" data-quitar>Quitar foto</button>' : ""}
        <a class="boton suave" href="${escapar(imagen.src)}" download="${escapar(mensaje?.imagen_nombre || `solicitud-${solicitud.id}.jpg`)}">Descargar</a>`,
    });
    ventana.querySelector("[data-quitar]")?.addEventListener("click", (evento) =>
      intentarCon(evento.currentTarget, async () => {
        const seguro = await confirmar({
          titulo: "¿Quitar la foto?",
          mensaje: "Se borra del mensaje para todos.",
          aceptar: "Quitar",
          peligro: true,
        });
        if (seguro) {
          await datos.quitarFoto(solicitud.id, id);
          cerrarVentana(ventana);
          await alEnviar();
        }
      })
    );
  }

  // ── La lista ───────────────────────────────────────────────────────────────

  const contenedor = () => (esAngosto() ? document.documentElement : lista);
  const estaAlFinal = () => {
    const { scrollHeight, scrollTop, clientHeight } = contenedor();
    return scrollHeight - scrollTop - clientHeight < 80;
  };
  function irAlFinal() {
    // En el celular se mueve la pagina entera: si se estan mirando los
    // productos, un mensaje no tiene por que correrlos.
    if (lista.offsetParent) {
      contenedor().scrollTop = contenedor().scrollHeight;
    }
  }

  /** Agrega lo nuevo y saca lo borrado sin volver a cargar las fotos ya vistas. */
  function pintarMensajes(mensajes) {
    const abajo = estaAlFinal();
    const puestos = new Map([...lista.children].map((el) => [el.dataset.clave, el]));
    let nuevos = 0;
    if (!mensajes.length) {
      if (!puestos.has("vacio")) {
        lista.innerHTML = `<p class="charla-vacia" data-clave="vacio">Sin mensajes. Lo que escribas aquí le llega como aviso a la persona que elijas.</p>`;
      }
      return;
    }
    const orden = mensajes.map((mensaje) => {
      const clave = `${mensaje.id}-${mensaje.tiene_imagen ? 1 : 0}`;
      const existente = puestos.get(clave);
      if (existente) {
        return existente;
      }
      nuevos += 1;
      const articulo = document.createElement("article");
      articulo.dataset.clave = clave;
      articulo.className = Number(mensaje.remitente_id) === yo() ? "es-mia" : "";
      articulo.innerHTML = mensajeHtml(mensaje);
      const boton = articulo.querySelector("[data-foto]");
      if (boton) {
        vigia.observe(boton);
      }
      return articulo;
    });
    if (nuevos || orden.length !== lista.children.length) {
      lista.replaceChildren(...orden);
      if (abajo || nuevos === orden.length) {
        irAlFinal();
      }
    }
  }

  // ── Escribir ───────────────────────────────────────────────────────────────

  function pintarFoto() {
    mostrar(vistaFoto, Boolean(foto));
    pintar(
      vistaFoto,
      foto
        ? `<img src="${escapar(foto.datos)}" alt="" /><span>${escapar(foto.nombre)}</span>
           <button type="button" class="boton-icono" data-sin-foto aria-label="Quitar la foto">${icono("cerrar", 18)}</button>`
        : ""
    );
  }

  function ajustarAlto() {
    campo.style.height = "auto";
    campo.style.height = `${Math.min(campo.scrollHeight + 2, 130)}px`;
  }

  function guardarBorrador() {
    const texto = campo.value;
    if (texto.trim() || foto) {
      borradores.set(solicitud.id, { texto, destinatario: destinatario.value, foto });
    } else {
      borradores.delete(solicitud.id);
    }
  }

  function pintarDestinatarios() {
    const elegido = destinatario.value;
    const contactos = solicitud.contactos || [];
    const cambio = pintar(
      destinatario,
      contactos
        .map((contacto) => `<option value="${contacto.id}">${escapar(etiquetaDeContacto(contacto))}</option>`)
        .join("")
    );
    if (cambio) {
      const borrador = borradores.get(solicitud.id);
      const id = elegido || borrador?.destinatario || destinatarioPorDefecto(solicitud, yo(), esOficina());
      if (id) {
        destinatario.value = String(id);
      }
    }
    mostrar(formulario, contactos.length > 0);
  }

  async function enviar() {
    const texto = campo.value.trim();
    if (!texto && !foto) {
      campo.focus();
      return;
    }
    await datos.enviarMensaje(solicitud.id, {
      destinatario_id: Number(destinatario.value) || null,
      mensaje: texto,
      ...(foto && { imagen_nombre: foto.nombre, imagen_data: foto.datos }),
    });
    campo.value = "";
    foto = null;
    pintarFoto();
    ajustarAlto();
    guardarBorrador();
    await alEnviar();
    irAlFinal();
  }

  const botonEnviar = formulario.querySelector("[type=submit]");
  const alEscribir = { signal: senal };
  formulario.addEventListener(
    "submit",
    (evento) => {
      evento.preventDefault();
      intentarCon(botonEnviar, enviar);
    },
    alEscribir
  );
  campo.addEventListener(
    "input",
    () => {
      ajustarAlto();
      guardarBorrador();
    },
    alEscribir
  );
  campo.addEventListener(
    "keydown",
    (evento) => {
      if (evento.key === "Enter" && (evento.ctrlKey || evento.metaKey)) {
        evento.preventDefault();
        formulario.requestSubmit();
      }
    },
    alEscribir
  );
  destinatario.addEventListener("change", guardarBorrador, alEscribir);
  formulario.querySelector("[type=file]").addEventListener(
    "change",
    (evento) => {
      const [archivo] = evento.target.files;
      evento.target.value = "";
      if (archivo) {
        intentar(async () => {
          mostrarMensaje("Preparando la foto…");
          foto = await prepararFoto(archivo);
          pintarFoto();
          guardarBorrador();
        });
      }
    },
    alEscribir
  );
  caja.addEventListener(
    "click",
    (evento) => {
      const boton = evento.target.closest("[data-foto]");
      if (boton) {
        verFoto(boton);
      } else if (evento.target.closest("[data-sin-foto]")) {
        foto = null;
        pintarFoto();
        guardarBorrador();
      }
    },
    alEscribir
  );

  return {
    irAlFinal,
    pintar(nueva) {
      const primera = !solicitud;
      solicitud = nueva;
      pintarDestinatarios();
      pintarMensajes(nueva.mensajes || []);
      const borrador = primera && borradores.get(nueva.id);
      if (borrador) {
        campo.value = borrador.texto;
        foto = borrador.foto;
        pintarFoto();
        ajustarAlto();
      }
    },
  };
}
