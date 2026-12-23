// Usuarios: quien entra al portal, con que rol y en que equipo. Son pocas
// decenas de personas: se traen todas de una vez y se busca y filtra aca, sin
// volver a preguntar al servidor.

import { confirmar } from "../../compartido/dialogo.js";
import { mostrar, pintar } from "../../compartido/dom.js";
import { ROL } from "../../compartido/estados.js";
import { fechaCorta } from "../../compartido/fechas.js";
import { icono } from "../../compartido/iconos.js";
import { abrirMenu } from "../../compartido/menu.js";
import { contar, escapar, iniciales, normalizar } from "../../compartido/texto.js";
import { apiRequest } from "../../nucleo/api.js";
import { elegirEmpresa, empresaActual } from "../../nucleo/empresa.js";
import { esAdmin, estado } from "../../nucleo/estado.js";
import { escuchar } from "../../nucleo/eventos.js";
import { intentar, mostrarMensaje } from "../../nucleo/mensajes.js";
import { abrirClave, abrirFicha } from "./ventanas.js";

const CUENTAS = {
  activos: { nombre: "Activos", es: ({ activo, archivado }) => activo && !archivado },
  inactivos: { nombre: "Inactivos", es: ({ activo, archivado }) => !activo && !archivado },
  archivados: { nombre: "Archivados", es: ({ archivado }) => archivado },
};

const ORDEN_ROL = ["ADMIN", "SUPERVISOR", "JEFE_FAENA", "MECANICO", "OPERADOR"];

// Lo que se estaba buscando al saltar a la otra empresa: la pantalla se arma de
// nuevo y tiene que seguir en lo mismo.
let alSaltar = null;

const soyYo = ({ id }) => id === Number(estado.user?.id);

/** Un supervisor no toca las cuentas de administrador (el servidor tampoco lo deja). */
const puedeTocar = (persona) => !persona.archivado && (esAdmin() || persona.rol !== "ADMIN");

export function montar({ raiz, ruta, senal }) {
  const buscar = (id) => raiz.querySelector(`#${id}`);
  const campo = buscar("usu-buscar");
  const lista = buscar("usu-lista");
  const empresas = estado.empresas;

  let personas = null;
  let bloqueado = false;
  let cuentas = alSaltar?.cuentas || "activos";
  campo.value = alSaltar?.texto || ruta.filtros.get("buscar") || "";
  alSaltar = null;

  const empresaDe = ({ equipo_id: equipoId }) =>
    empresas.find(({ equipos }) => equipos.some(({ id }) => id === equipoId))?.id || null;
  // La oficina atiende a las dos empresas: aparece en cualquiera.
  const esDeAca = (persona) => [null, estado.empresa].includes(empresaDe(persona));

  function calza(persona) {
    const texto = normalizar(
      `${persona.nombre} ${persona.email} ${ROL[persona.rol]} ${persona.equipo_nombre || "oficina"}`
    );
    const rol = buscar("usu-rol").value;
    return (
      (!rol || persona.rol === rol) &&
      normalizar(campo.value).split(" ").every((palabra) => texto.includes(palabra))
    );
  }

  // ── Pintar ─────────────────────────────────────────────────────────────────

  function filaHtml(persona) {
    const editable = !bloqueado && puedeTocar(persona);
    const nombre = `<strong>${escapar(persona.nombre)}</strong>${soyYo(persona) ? " <small>tú</small>" : ""}`;
    return `
      <li class="usu-fila" data-id="${persona.id}">
        <b class="avatar" aria-hidden="true">${escapar(iniciales(persona.nombre))}</b>
        ${editable ? `<button type="button" class="usu-nombre" data-editar>${nombre}</button>` : `<span class="usu-nombre">${nombre}</span>`}
        <span class="usu-correo">${escapar(persona.email)}</span>
        <span class="usu-rol">${escapar(ROL[persona.rol] || persona.rol)}${
          persona.archivado && persona.fecha_archivado
            ? `<small>Archivado el ${fechaCorta(persona.fecha_archivado)}</small>`
            : ""
        }</span>
        ${
          editable
            ? `<button type="button" class="boton-icono" data-opciones aria-label="Opciones de ${escapar(persona.nombre)}">${icono("puntos", 20)}</button>`
            : ""
        }
      </li>`;
  }

  function grupoHtml({ nombre, gente }) {
    return `
      <section class="usu-grupo">
        <header><h2>${escapar(nombre)}</h2><p>${contar(gente.length, "persona")}</p></header>
        <ul>${gente.map(filaHtml).join("")}</ul>
      </section>`;
  }

  /** Quien se busca puede estar inactivo o en la otra empresa: se dice donde. */
  function fueraHtml() {
    if (normalizar(campo.value).length < 2) {
      return "";
    }
    const calzan = personas.filter(calza);
    const opciones = [
      ...Object.entries(CUENTAS)
        .filter(([id]) => id !== cuentas)
        .map(([id, { nombre, es }]) => [
          `data-cuentas="${id}"`,
          nombre,
          calzan.filter((persona) => esDeAca(persona) && es(persona)).length,
        ]),
      ...empresas
        .filter(({ id }) => id !== estado.empresa)
        .map(({ id, nombre }) => [
          `data-empresa="${id}"`,
          nombre,
          calzan.filter((persona) => empresaDe(persona) === id).length,
        ]),
    ].filter(([, , cuantas]) => cuantas);
    return opciones.length
      ? `<p class="usu-fuera">También hay ${opciones
          .map(([atributo, nombre, cuantas]) => `<button type="button" class="enlace" ${atributo}>${cuantas} en ${escapar(nombre)}</button>`)
          .join(" y ")}</p>`
      : "";
  }

  function pintarTodo() {
    if (!personas) {
      return;
    }
    const deAca = personas.filter(esDeAca);
    const activas = deAca.filter(CUENTAS.activos.es).length;
    buscar("usu-lugar").textContent = [empresaActual()?.nombre, contar(activas, "cuenta activa", "cuentas activas")]
      .filter(Boolean)
      .join(" · ");
    pintar(
      buscar("usu-cuentas"),
      Object.entries(CUENTAS)
        .map(
          ([id, { nombre, es }]) =>
            `<button type="button" data-cuentas="${id}" aria-pressed="${id === cuentas}">${nombre} <b>${deAca.filter(es).length}</b></button>`
        )
        .join("")
    );

    const visibles = deAca
      .filter((persona) => CUENTAS[cuentas].es(persona) && calza(persona))
      .sort(
        (a, b) =>
          ORDEN_ROL.indexOf(a.rol) - ORDEN_ROL.indexOf(b.rol) ||
          normalizar(a.nombre).localeCompare(normalizar(b.nombre))
      );
    const equipos = [{ id: null, nombre_equipo: "Oficina" }, ...(empresaActual()?.equipos || [])];
    const grupos = equipos.map(({ id, nombre_equipo: nombre }) => ({
      nombre,
      gente: visibles.filter(({ equipo_id: equipoId }) => equipoId === id),
    }));
    const sueltas = visibles.filter(({ equipo_id: equipoId }) => !equipos.some(({ id }) => id === equipoId));
    grupos.push({ nombre: "Otros equipos", gente: sueltas });

    const vacio = normalizar(campo.value) || buscar("usu-rol").value
      ? "Nadie calza con la búsqueda"
      : `Sin usuarios ${CUENTAS[cuentas].nombre.toLowerCase()}`;
    pintar(
      lista,
      (visibles.length
        ? grupos.filter(({ gente }) => gente.length).map(grupoHtml).join("")
        : `<div class="vacio">${icono("usuarios", 28)}<h2>${vacio}</h2></div>`) + fueraHtml()
    );
  }

  // ── Cargar y cambiar ───────────────────────────────────────────────────────

  async function cargar() {
    try {
      const { data, storage } = await apiRequest("/api/usuarios?estado=todos", { signal: senal });
      personas = data;
      bloqueado = Boolean(storage?.lockUserMutations);
      buscar("usu-bloqueo").textContent = bloqueado ? storage.message : "";
      mostrar(buscar("usu-bloqueo"), bloqueado);
      mostrar(buscar("usu-nuevo"), !bloqueado);
      pintarTodo();
    } catch (error) {
      if (!error.cancelado && !personas) {
        pintar(
          lista,
          `<div class="vacio">${icono("alerta", 28)}<h2>No se pudo cargar</h2><p>${escapar(error.message)}</p>
            <button type="button" class="boton" data-reintentar>Volver a intentar</button></div>`
        );
      }
    }
  }

  function guardada(persona) {
    personas = [...personas.filter(({ id }) => id !== persona.id), persona];
    pintarTodo();
  }

  function creada(persona) {
    cuentas = "activos";
    campo.value = "";
    buscar("usu-rol").value = "";
    guardada(persona);
  }

  const guardar = async (persona, cambios) =>
    guardada((await apiRequest(`/api/usuarios/${persona.id}`, { method: "PUT", body: cambios })).data);

  function activar(persona) {
    intentar(async () => {
      await guardar(persona, { activo: true });
      mostrarMensaje(`${persona.nombre} puede volver a entrar`);
    });
  }

  async function desactivar(persona) {
    const acepta = await confirmar({
      titulo: `¿Desactivar a ${persona.nombre}?`,
      mensaje: "No podrá entrar hasta que se active de nuevo.",
      aceptar: "Desactivar",
      peligro: true,
    });
    if (acepta) {
      intentar(async () => {
        await guardar(persona, { activo: false });
        mostrarMensaje(`${persona.nombre} ya no puede entrar`, {
          boton: { texto: "Deshacer", accion: () => activar(persona) },
        });
      });
    }
  }

  async function archivar(persona) {
    const acepta = await confirmar({
      titulo: `¿Archivar a ${persona.nombre}?`,
      mensaje: "No podrá entrar nunca más y su correo no se puede volver a usar. Sus solicitudes se conservan.",
      aceptar: "Archivar",
      peligro: true,
    });
    if (acepta) {
      intentar(async () => {
        guardada((await apiRequest(`/api/usuarios/${persona.id}`, { method: "DELETE" })).data);
        mostrarMensaje(`${persona.nombre} quedó en Archivados`);
      });
    }
  }

  const editar = (persona) => abrirFicha({ persona, personas, alGuardar: guardada });

  function abrirOpciones(boton, persona) {
    abrirMenu(
      boton,
      [
        { texto: "Editar", icono: "lapiz", accion: () => editar(persona) },
        { texto: "Cambiar contraseña", icono: "llave", accion: () => abrirClave(persona) },
        // Nadie se deja fuera a si mismo por error.
        !soyYo(persona) &&
          (persona.activo
            ? { texto: "Desactivar", icono: "cerrar", accion: () => desactivar(persona) }
            : { texto: "Activar", icono: "visto", accion: () => activar(persona) }),
        !soyYo(persona) && { separador: true },
        !soyYo(persona) && { texto: "Archivar", icono: "archivo", peligro: true, accion: () => archivar(persona) },
      ],
      { titulo: persona.nombre }
    );
  }

  // ── Oyentes ────────────────────────────────────────────────────────────────

  raiz.querySelector(".usuarios").addEventListener("click", (evento) => {
    const boton = evento.target.closest("button");
    if (!boton) {
      return;
    }
    const persona = personas?.find(({ id }) => id === Number(boton.closest("[data-id]")?.dataset.id));
    if (boton.dataset.cuentas) {
      cuentas = boton.dataset.cuentas;
      pintarTodo();
    } else if (boton.dataset.empresa) {
      const deAlla = personas.filter((otra) => calza(otra) && empresaDe(otra) === boton.dataset.empresa);
      const donde = Object.keys(CUENTAS).find((id) => deAlla.some(CUENTAS[id].es));
      alSaltar = { texto: campo.value, cuentas: donde };
      elegirEmpresa(boton.dataset.empresa);
    } else if ("reintentar" in boton.dataset) {
      cargar();
    } else if (boton.id === "usu-nuevo") {
      abrirFicha({ personas, alGuardar: creada });
    } else if ("opciones" in boton.dataset) {
      abrirOpciones(boton, persona);
    } else if ("editar" in boton.dataset) {
      editar(persona);
    }
  });
  campo.addEventListener("input", pintarTodo);
  buscar("usu-rol").addEventListener("change", pintarTodo);
  escuchar("refrescar", cargar, senal);

  // ── Partida ────────────────────────────────────────────────────────────────

  campo.closest(".buscador").insertAdjacentHTML("afterbegin", icono("buscar", 18));
  buscar("usu-rol").innerHTML = `<option value="">Todos los roles</option>${ORDEN_ROL.map(
    (rol) => `<option value="${rol}">${ROL[rol]}</option>`
  ).join("")}`;
  cargar();
  return {
    alCambiarRuta({ filtros }) {
      campo.value = filtros.get("buscar") || "";
      pintarTodo();
    },
  };
}
