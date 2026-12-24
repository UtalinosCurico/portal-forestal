// Lo que el portal sabe mientras esta abierto: quien entro y con que empresa
// trabaja. Es un solo objeto y todos leen el mismo.

/** Viaja como atributo del <html>: la CSP no permite scripts en linea. */
export const VERSION = document.documentElement.dataset.appVersion || "dev";

export const estado = {
  token: null,
  user: null,
  recordar: false,
  // Cambia cada vez que entra o sale alguien. Una respuesta que llega tarde,
  // pedida por la sesion anterior, se reconoce porque trae la epoca vieja.
  epoca: 0,
  empresa: null,
  empresas: [],
  empresaPuedeCambiar: false,
};

export const rol = () => estado.user?.rol || estado.user?.role || null;

export const nombreUsuario = () =>
  estado.user?.nombre || estado.user?.name || estado.user?.email || "Usuario";

/** Administracion y supervision: ven todos los equipos y gestionan pedidos. */
export const esOficina = () => ["ADMIN", "SUPERVISOR"].includes(rol());

export const esAdmin = () => rol() === "ADMIN";
