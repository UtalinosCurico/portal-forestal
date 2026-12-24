// Sin firma: estas sesiones solo existen dentro de la zona de prueba.
const aTexto = (dato) =>
  btoa(unescape(encodeURIComponent(JSON.stringify(dato)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

module.exports = {
  sign(datos, _secreto, { subject } = {}) {
    const ahora = Math.floor(Date.now() / 1000);
    return `prueba.${aTexto({ ...datos, sub: subject, iat: ahora, exp: ahora + 30 * 86400 })}.prueba`;
  },
  verify(token) {
    const cuerpo = String(token).split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    return JSON.parse(decodeURIComponent(escape(atob(cuerpo))));
  },
};
