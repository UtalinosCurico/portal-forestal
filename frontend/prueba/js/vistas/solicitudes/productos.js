// Los productos de una solicitud: cada fila y la ventana para editarlos.

import { confirmar, cuidarCambios } from "../../compartido/dialogo.js";
import {
  CADENA_PRODUCTO,
  ESTADO_PRODUCTO,
  nombreEstadoProducto,
} from "../../compartido/estados.js";
import { icono } from "../../compartido/iconos.js";
import { contar, escapar, numero } from "../../compartido/texto.js";
import { unidadPara } from "../../compartido/unidades.js";
import { cerrarVentana, crearVentana } from "../../compartido/ventanas.js";
import { estado, nombreUsuario } from "../../nucleo/estado.js";
import { intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";
import { catalogoDe, completarProducto } from "./catalogo.js";
import * as datos from "./datos.js";
import { etiquetaDeContacto, partesDeAvance, resumirProductos } from "./textos.js";

// ── La lista ─────────────────────────────────────────────────────────────────

export function cabezaDeProductosHtml({ items }, permisos) {
  const avance = partesDeAvance(resumirProductos(items))
    .map(({ tono, texto }) => `<span><i class="punto" data-tono="${tono}"></i>${texto}</span>`)
    .join("");
  return `
    ${
      permisos.gestionar && items.length > 1
        ? '<input type="checkbox" class="solo-pc" data-elegir-todo aria-label="Elegir todos los productos" />'
        : ""
    }
    <h3>${contar(items.length, "producto")}</h3>
    <p>${avance}</p>
    ${
      permisos.agregarProductos
        ? `<button type="button" class="boton suave chico" data-agregar>${icono("mas", 16)}Agregar</button>`
        : ""
    }`;
}

function estadoHtml(producto, permisos) {
  const codigo = producto.estado_item || "POR_GESTIONAR";
  const { nombre, tono } = ESTADO_PRODUCTO[codigo] || { nombre: codigo, tono: "neutro" };
  if (!permisos.gestionar) {
    return `<span class="estado" data-tono="${tono}">${nombre}</span>`;
  }
  const siguiente = CADENA_PRODUCTO[CADENA_PRODUCTO.indexOf(codigo) + 1];
  const conSiguiente = CADENA_PRODUCTO.includes(codigo) && siguiente;
  return `
    ${
      conSiguiente
        ? `<button type="button" class="prod-avanzar" data-producto-avanzar="${producto.id}" data-estado="${siguiente}"
            aria-label="Marcar ${escapar(producto.nombre_item)} como ${nombreEstadoProducto(siguiente).toLowerCase()}">${icono("visto", 15)}${nombreEstadoProducto(siguiente)}</button>`
        : ""
    }
    <button type="button" class="estado" data-tono="${tono}" data-producto-estado="${producto.id}" aria-haspopup="menu" aria-expanded="false"
      aria-label="${escapar(producto.nombre_item)}: ${nombre}. Cambiar">${nombre}${icono("abajo", 14)}</button>`;
}

export function filaDeProductoHtml(producto, permisos) {
  const { id, cantidad, estado_item: codigo } = producto;
  const ficha = [
    producto.codigo_referencia && `N° ${producto.codigo_referencia}`,
    producto.usuario_final && `Para ${producto.usuario_final}`,
    (codigo === "ENTREGADO" && producto.recepcionado_por_nombre && `Recibió ${producto.recepcionado_por_nombre}`) ||
      (codigo === "ENVIADO" && producto.enviado_por_nombre && `Envió ${producto.enviado_por_nombre}`) ||
      (producto.encargado_nombre && `A cargo de ${producto.encargado_nombre}`),
  ].filter(Boolean);
  const contenido = `
    <strong>${escapar(producto.nombre_item)}</strong>
    ${ficha.length ? `<small>${ficha.map(escapar).join(" · ")}</small>` : ""}
    ${producto.comentario ? `<small class="prod-texto">${escapar(producto.comentario)}</small>` : ""}
    ${producto.comentario_gestion ? `<small class="prod-texto">Nota: ${escapar(producto.comentario_gestion)}</small>` : ""}`;

  return `
    <li class="producto${CADENA_PRODUCTO.includes(codigo) ? "" : " es-fuera"}">
      ${
        permisos.gestionar
          ? `<label class="prod-elegir solo-pc"><input type="checkbox" data-elegir value="${id}" /><span class="sr-only">Elegir ${escapar(producto.nombre_item)}</span></label>`
          : ""
      }
      <span class="prod-cantidad"><b>${numero(cantidad)}</b><small>${escapar(unidadPara(cantidad, producto.unidad_medida))}</small></span>
      ${
        permisos.editarProductos
          ? `<button type="button" class="prod-nombre" data-producto-abrir="${id}">${contenido}</button>`
          : `<div class="prod-nombre">${contenido}</div>`
      }
      <span class="prod-estado">${estadoHtml(producto, permisos)}</span>
    </li>`;
}

// ── La ventana de un producto ────────────────────────────────────────────────

const TEXTOS = ["nombre_item", "unidad_medida", "codigo_referencia", "usuario_final", "comentario"];
const PERSONAS = ["encargado_id", "enviado_por_id", "recepcionado_por_id"];

function opcionesDePersona(solicitud, vacio, id, nombre) {
  const personas = [
    { id: Number(estado.user?.id), etiqueta: `Yo (${nombreUsuario()})` },
    ...(solicitud.contactos || []).map((contacto) => ({
      id: Number(contacto.id),
      etiqueta: etiquetaDeContacto(contacto),
    })),
  ];
  // Quien ya estaba puede no estar entre los contactos (cambio de equipo o lo
  // desactivaron). Se agrega igual: si no, al guardar se borraria.
  if (id && !personas.some((persona) => persona.id === Number(id))) {
    personas.push({ id: Number(id), etiqueta: nombre || `Persona #${id}` });
  }
  return [
    `<option value="">${vacio}</option>`,
    ...personas.map(
      (persona) =>
        `<option value="${persona.id}"${persona.id === Number(id) ? " selected" : ""}>${escapar(persona.etiqueta)}</option>`
    ),
  ].join("");
}

function camposDeGestion(solicitud, producto) {
  return `
    <fieldset class="rejilla prod-gestionar">
      <legend>Gestión</legend>
      <label class="campo mitad"><span>Estado</span>
        <select name="estado_item">${Object.entries(ESTADO_PRODUCTO)
          .map(
            ([codigo, { nombre }]) =>
              `<option value="${codigo}"${codigo === producto.estado_item ? " selected" : ""}>${nombre}</option>`
          )
          .join("")}</select></label>
      <label class="campo mitad"><span>A cargo de</span>
        <select name="encargado_id">${opcionesDePersona(solicitud, "Nadie", producto.encargado_id, producto.encargado_nombre)}</select></label>
      <label class="campo mitad"><span>Lo envió</span>
        <select name="enviado_por_id">${opcionesDePersona(solicitud, "Sin anotar", producto.enviado_por_id, producto.enviado_por_nombre)}</select></label>
      <label class="campo mitad"><span>Lo recibió</span>
        <select name="recepcionado_por_id">${opcionesDePersona(solicitud, "Sin anotar", producto.recepcionado_por_id, producto.recepcionado_por_nombre)}</select></label>
      <label class="campo"><span>Nota de gestión</span>
        <textarea name="comentario_gestion" rows="2" maxlength="1000" placeholder="Ej: cotizado, llega el jueves">${escapar(producto.comentario_gestion || "")}</textarea></label>
    </fieldset>`;
}

/** Solo lo que de verdad cambio, con el texto que se estaba viendo. */
function cambiosDe(formulario, producto) {
  const valores = Object.fromEntries(new FormData(formulario));
  const cambios = {};
  for (const campo of [...TEXTOS, "comentario_gestion"]) {
    const nuevo = valores[campo]?.trim();
    if (nuevo !== undefined && nuevo !== String(producto[campo] || "").trim()) {
      cambios[campo] = nuevo;
    }
  }
  if (Number(valores.cantidad) !== Number(producto.cantidad)) {
    cambios.cantidad = Number(valores.cantidad);
  }
  for (const campo of PERSONAS) {
    if (valores[campo] !== undefined && Number(valores[campo]) !== Number(producto[campo] || 0)) {
      cambios[campo] = Number(valores[campo]) || null;
    }
  }
  if (valores.estado_item && valores.estado_item !== producto.estado_item) {
    cambios.estado_item = valores.estado_item;
  }
  return cambios;
}

/** `producto` null: agregar uno nuevo. `alGuardar(promesa)` pone todo al dia. */
export function abrirProducto({ solicitud, producto, permisos, alGuardar }) {
  const esNuevo = !producto;
  const base = producto || { cantidad: 1 };
  const clientId = datos.nuevoIdDeProducto();
  const ventana = crearVentana({
    titulo: esNuevo ? "Agregar producto" : producto.nombre_item,
    bajada: `Solicitud #${solicitud.id}`,
    cuerpo: `
      <form id="form-producto" novalidate>
        <div class="rejilla">
          <label class="campo dos-tercios"><span>Producto</span>
            <input name="nombre_item" required maxlength="200" value="${escapar(base.nombre_item)}" ${esNuevo ? "data-foco" : ""} /></label>
          <label class="campo tercio"><span>Cantidad</span>
            <input name="cantidad" type="number" min="1" step="1" required inputmode="numeric" value="${escapar(base.cantidad)}" /></label>
          <p class="linea-pista hidden" role="status"></p>
          <label class="campo mitad"><span>Unidad o talla</span>
            <input name="unidad_medida" maxlength="60" placeholder="Ej: caja, par, talla 42" value="${escapar(base.unidad_medida)}" /></label>
          <label class="campo mitad"><span>Número de parte</span>
            <input name="codigo_referencia" maxlength="80" autocomplete="off" spellcheck="false" value="${escapar(base.codigo_referencia)}" /></label>
          <label class="campo mitad"><span>Para quién</span>
            <input name="usuario_final" maxlength="120" autocomplete="off" placeholder="Persona o cuadrilla" value="${escapar(base.usuario_final)}" /></label>
          <label class="campo mitad"><span>Detalle</span>
            <input name="comentario" maxlength="1000" autocomplete="off" placeholder="Marca, color, urgencia" value="${escapar(base.comentario)}" /></label>
        </div>
        ${!esNuevo && permisos.gestionar ? camposDeGestion(solicitud, producto) : ""}
      </form>`,
    pie: `
      ${!esNuevo && permisos.quitarProductos ? '<button type="button" class="boton suave peligro al-inicio" data-quitar>Quitar</button>' : ""}
      <button type="button" class="boton suave" data-cerrar>Cancelar</button>
      <button type="submit" class="boton" form="form-producto">${esNuevo ? "Agregar" : "Guardar"}</button>`,
    antesDeCerrar: cuidarCambios(() => Object.keys(cambiosDe(formulario, base)).length > 0),
  });
  const formulario = ventana.querySelector("form");
  const campo = (nombre) => formulario.elements[nombre];
  let catalogo = [];
  catalogoDe(solicitud.equipo_id).then((productos) => {
    catalogo = productos;
  });
  completarProducto({
    campos: {
      nombre: campo("nombre_item"),
      unidad: campo("unidad_medida"),
      codigo: campo("codigo_referencia"),
      cantidad: campo("cantidad"),
    },
    pista: ventana.querySelector(".linea-pista"),
    productos: () => catalogo,
  });

  formulario.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const nombre = campo("nombre_item").value.trim();
    const cantidad = Number(campo("cantidad").value);
    const falta =
      (!nombre && campo("nombre_item")) ||
      ((!Number.isInteger(cantidad) || cantidad < 1) && campo("cantidad"));
    for (const elemento of [campo("nombre_item"), campo("cantidad")]) {
      elemento.setAttribute("aria-invalid", String(elemento === falta));
    }
    if (falta) {
      falta.focus();
      mostrarMensaje(falta.name === "cantidad" ? "La cantidad debe ser un número entero" : "Escribe el producto", {
        error: true,
      });
      return;
    }
    const cambios = cambiosDe(formulario, base);
    intentarCon(ventana.querySelector("[type=submit]"), async () => {
      if (esNuevo) {
        await alGuardar(
          datos.agregarProducto(solicitud.id, { ...cambios, cantidad, client_request_id: clientId })
        );
      } else if (Object.keys(cambios).length) {
        for (const texto of ["comentario", "comentario_gestion"]) {
          if (texto in cambios) {
            cambios[`${texto}_visto`] = producto[texto] || "";
          }
        }
        const guardado = await alGuardar(
          datos.cambiarProducto(solicitud.id, producto.id, cambios, `Cambios en ${producto.nombre_item}`)
        );
        if (guardado) {
          mostrarMensaje("Producto guardado");
        }
      }
      cerrarVentana(ventana);
    });
  });

  ventana.querySelector("[data-quitar]")?.addEventListener("click", (evento) =>
    intentarCon(evento.currentTarget, async () => {
      const seguro = await confirmar({
        titulo: `¿Quitar ${producto.nombre_item}?`,
        mensaje: "Sale de esta solicitud. No se puede deshacer.",
        aceptar: "Quitar",
        peligro: true,
      });
      if (seguro) {
        await alGuardar(datos.quitarProducto(solicitud.id, producto.id));
        cerrarVentana(ventana);
        mostrarMensaje("Producto quitado");
      }
    })
  );
}
