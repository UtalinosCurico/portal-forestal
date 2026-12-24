// Las ventanas de Usuarios: crear o editar una cuenta, cambiar una contraseña y
// entregar los datos para entrar.

import { cuidarCambios } from "../../compartido/dialogo.js";
import { sacarTexto, puedeCompartir } from "../../compartido/dispositivo.js";
import { mostrar } from "../../compartido/dom.js";
import { ROL } from "../../compartido/estados.js";
import { escapar } from "../../compartido/texto.js";
import { cerrarVentana, crearVentana } from "../../compartido/ventanas.js";
import { apiRequest } from "../../nucleo/api.js";
import { esAdmin, estado } from "../../nucleo/estado.js";
import { intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";

const QUE_HACE = {
  ADMIN: "Hace todo, incluso administrar a otros administradores.",
  SUPERVISOR: "Gestiona solicitudes, reportes y usuarios.",
  JEFE_FAENA: "Pide, recibe los avisos de su equipo y anota el seguimiento.",
  MECANICO: "Pide y sigue las solicitudes de su equipo.",
  OPERADOR: "Pide y sigue las solicitudes de su equipo.",
};

const sinEquipo = (rol) => rol === "ADMIN" || rol === "SUPERVISOR";

// ── Contraseñas ──────────────────────────────────────────────────────────────
// Faciles de dictar por telefono y dificiles de adivinar: dos palabras y tres
// numeros, sin tildes ni letras que se confundan.

const PALABRAS =
  "aromo arrayan avellano bosque boldo brote canelo cerro ciervo coigue colina condor corteza cumbre estero faena gaviota grada halcon helecho hoja lago lenga lluvia loma luma madera maiten monte musgo nieve notro nube palma peumo pino piedra piloto puente quillay rama raulen rio roble rocio sendero tala tractor trigo trueno valle vertiente viento volcan zorro".split(
    " "
  );

function crearClave() {
  const [a, b, n] = crypto.getRandomValues(new Uint32Array(3));
  return `${PALABRAS[a % PALABRAS.length]}-${PALABRAS[b % PALABRAS.length]}-${100 + (n % 900)}`;
}

const claveHtml = (ayuda) => `
  <div class="campo">
    <label for="usu-clave">Contraseña</label>
    <div class="usu-clave">
      <input id="usu-clave" name="password" type="text" required minlength="6" value="${crearClave()}"
        autocomplete="off" autocapitalize="none" spellcheck="false" />
      <button type="button" class="boton suave" data-otra>Otra</button>
    </div>
    <small>${ayuda}</small>
  </div>`;

function atenderClave(ventana) {
  ventana.querySelector("[data-otra]")?.addEventListener("click", () => {
    ventana.querySelector("#usu-clave").value = crearClave();
  });
}

function entregarDatos(persona, clave, titulo) {
  const direccion = `${location.origin}/web`;
  const ventana = crearVentana({
    titulo,
    bajada: "Anótala o envíala ahora: después no se puede volver a ver.",
    clase: "ventana-angosta",
    cuerpo: `
      <dl class="usu-datos">
        <div><dt>Dirección</dt><dd>${escapar(direccion)}</dd></div>
        <div><dt>Correo</dt><dd>${escapar(persona.email)}</dd></div>
        <div><dt>Contraseña</dt><dd>${escapar(clave)}</dd></div>
      </dl>`,
    pie: `
      <button type="button" class="boton suave" data-cerrar>Listo</button>
      <button type="button" class="boton" data-sacar data-foco>${puedeCompartir() ? "Enviar" : "Copiar"}</button>`,
  });
  ventana.querySelector("[data-sacar]").addEventListener("click", (evento) => {
    intentarCon(evento.currentTarget, async () => {
      const como = await sacarTexto(
        `Portal de Solicitudes\n${direccion}\nCorreo: ${persona.email}\nContraseña: ${clave}`
      );
      if (como === "copiado") {
        mostrarMensaje("Datos copiados");
      }
    });
  });
}

export function abrirClave(persona) {
  const ventana = crearVentana({
    titulo: "Cambiar contraseña",
    bajada: persona.nombre,
    clase: "ventana-angosta",
    cuerpo: `<form id="form-clave" autocomplete="off">${claveHtml("La anterior deja de servir al guardar.")}</form>`,
    pie: `
      <button type="button" class="boton suave" data-cerrar>Cancelar</button>
      <button type="submit" class="boton" form="form-clave">Guardar</button>`,
  });
  atenderClave(ventana);
  ventana.querySelector("form").addEventListener("submit", (evento) => {
    evento.preventDefault();
    const clave = evento.target.elements.password.value.trim();
    intentarCon(evento.submitter, async () => {
      await apiRequest(`/api/usuarios/${persona.id}/reset-password`, {
        method: "POST",
        body: { password: clave },
      });
      cerrarVentana(ventana);
      entregarDatos(persona, clave, "Contraseña cambiada");
    });
  });
}

// ── Crear y editar ───────────────────────────────────────────────────────────

function rolesHtml(persona) {
  // Solo un administrador puede nombrar a otro.
  return Object.keys(QUE_HACE)
    .filter((rol) => rol !== "ADMIN" || esAdmin())
    .map((rol) => `<option value="${rol}"${rol === persona.rol ? " selected" : ""}>${ROL[rol]}</option>`)
    .join("");
}

function equiposHtml(persona) {
  const propias = [...estado.empresas].sort((a, b) => (b.id === estado.empresa) - (a.id === estado.empresa));
  const opciones = ({ equipos }) =>
    equipos
      .map(
        ({ id, nombre_equipo: nombre }) =>
          `<option value="${id}"${id === persona.equipo_id ? " selected" : ""}>${escapar(nombre)}</option>`
      )
      .join("");
  return `<option value="">Elige un equipo</option>${
    propias.length > 1
      ? propias.map((empresa) => `<optgroup label="${escapar(empresa.nombre)}">${opciones(empresa)}</optgroup>`).join("")
      : propias.map(opciones).join("")
  }`;
}

/** Sin `persona` crea una cuenta nueva. */
export function abrirFicha({ persona = null, personas, alGuardar }) {
  const partida = persona || { nombre: "", email: "", rol: "OPERADOR", equipo_id: null };
  const esMia = persona?.id === Number(estado.user?.id);
  let guardado = false;

  const ventana = crearVentana({
    titulo: persona ? "Editar usuario" : "Nuevo usuario",
    foco: "#usu-nombre",
    antesDeCerrar: cuidarCambios(() => !guardado && hayCambios()),
    cuerpo: `
      <form id="form-usuario" class="rejilla" autocomplete="off">
        <div class="campo mitad de-corrido"><label for="usu-nombre">Nombre</label>
          <input id="usu-nombre" name="nombre" required maxlength="120" autocomplete="off" value="${escapar(partida.nombre)}" /></div>
        <div class="campo mitad de-corrido"><label for="usu-email">Correo</label>
          <input id="usu-email" name="email" type="email" required maxlength="160" autocomplete="off" value="${escapar(partida.email)}" /></div>
        <div class="campo mitad"><label for="usu-ficha-rol">Rol</label>
          <select id="usu-ficha-rol" name="rol"${esMia ? " disabled" : ""}>${rolesHtml(partida)}</select>
          <small data-que-hace></small></div>
        <div class="campo mitad" data-equipo><label for="usu-equipo">Equipo</label>
          <select id="usu-equipo" name="equipo_id" required>${equiposHtml(partida)}</select></div>
        ${persona ? '<p class="aviso-nota hidden" data-traslado></p>' : claveHtml("Se la entregas tú. Puedes escribir otra.")}
      </form>`,
    pie: `
      <button type="button" class="boton suave" data-cerrar>Cancelar</button>
      <button type="submit" class="boton" form="form-usuario">${persona ? "Guardar" : "Crear"}</button>`,
  });
  const formulario = ventana.querySelector("form");
  const { nombre, email, rol, equipo_id: equipo } = formulario.elements;

  function leer() {
    return {
      nombre: nombre.value.trim(),
      email: email.value.trim().toLowerCase(),
      rol: rol.value,
      equipo_id: sinEquipo(rol.value) ? null : Number(equipo.value) || null,
    };
  }

  const alAbrir = JSON.stringify(leer());
  const hayCambios = () => JSON.stringify(leer()) !== alAbrir;

  function revisar() {
    const ahora = leer();
    ventana.querySelector("[data-que-hace]").textContent = esMia
      ? "Tu propio rol lo cambia otra persona."
      : QUE_HACE[rol.value];
    mostrar(ventana.querySelector("[data-equipo]"), !sinEquipo(rol.value));
    equipo.disabled = sinEquipo(rol.value);

    // El servidor mueve tambien lo que la persona ya habia pedido.
    const aviso = ventana.querySelector("[data-traslado]");
    if (aviso) {
      const seMueve = partida.equipo_id !== null && ahora.equipo_id !== partida.equipo_id;
      const elegido = ahora.equipo_id !== null || sinEquipo(rol.value);
      mostrar(aviso, hayCambios() && seMueve && elegido);
      aviso.textContent = `Todas sus solicitudes, también las antiguas, ${
        ahora.equipo_id ? `pasan a ${equipo.selectedOptions[0].textContent}` : "quedan sin equipo"
      }.`;
    }

    const otra = personas.find((alguien) => alguien.email === ahora.email && alguien.id !== persona?.id);
    email.setCustomValidity(
      otra ? `Ese correo ya es de ${otra.nombre}${otra.archivado ? ", que está en Archivados" : ""}.` : ""
    );
  }

  formulario.addEventListener("input", revisar);
  formulario.addEventListener("submit", (evento) => {
    evento.preventDefault();
    if (persona && !hayCambios()) {
      cerrarVentana(ventana);
      return;
    }
    const clave = formulario.elements.password?.value.trim();
    intentarCon(evento.submitter, async () => {
      const { data } = await apiRequest(persona ? `/api/usuarios/${persona.id}` : "/api/usuarios", {
        method: persona ? "PUT" : "POST",
        body: persona ? leer() : { ...leer(), activo: true, password: clave },
      });
      guardado = true;
      cerrarVentana(ventana);
      alGuardar(data);
      if (persona) {
        mostrarMensaje("Cambios guardados");
      } else {
        entregarDatos(data, clave, `${data.nombre} ya puede entrar`);
      }
    });
  });
  atenderClave(ventana);
  revisar();
}
