// "Notificar cliente" de los recordatorios del carnet: arma el mensaje y abre la app de WhatsApp del dueño.
// La fecha del mensaje es la PRÓXIMA DOSIS del carnet (fechaOriginal), no la del último reagendado.
// Fechas: convención del sistema "hora de Tepic guardada como UTC" → se leen las partes UTC.

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const fechaCarnet = (item) => item.fechaOriginal || item.fecha;
const dia = (f) => (f ? new Date(f).toISOString().slice(0, 10) : '');

// "16 de diciembre"
export const fechaEnLetra = (f) => {
  if (!f) return '';
  const d = new Date(f);
  return `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
};

// Recordatorios pendientes del carnet de la MISMA mascota con la MISMA fecha en el carnet: van en un solo mensaje.
export const grupoAviso = (item, items = []) => {
  if (item.origen !== 'carnet') return [item];
  const clave = dia(fechaCarnet(item));
  const grupo = items.filter(i => i.origen === 'carnet' && i.status === 'pendiente'
    && String(i.carnetId) === String(item.carnetId) && dia(fechaCarnet(i)) === clave);
  return grupo.some(i => i.id === item.id) ? grupo : [item, ...grupo];
};

const conceptos = (grupo) => {
  const vacunas = grupo.filter(i => i.tipo !== 'desparasitante').length;
  const desp = grupo.some(i => i.tipo === 'desparasitante');
  const partes = [];
  if (vacunas) partes.push(vacunas > 1 ? 'las vacunas' : 'la vacuna');
  if (desp) partes.push('la desparasitación');
  return partes.join(' y ');
};

export const mensajeAviso = (grupo) => {
  const item = grupo[0];
  const dueno = (item.dueno?.nombre || '').trim();
  const mascota = (item.mascota?.nombre || '').trim();
  const aplicarla = grupo.length > 1 ? 'aplicarlas' : 'aplicarla';
  return `Hola${dueno ? ` ${dueno}` : ''}, te saluda Barber Dog 🐾 Te recordamos ${conceptos(grupo)} de ${mascota} (fecha: ${fechaEnLetra(fechaCarnet(item))}). ¿Qué día te queda bien para ${aplicarla}?`;
};

// Teléfono para wa.me: solo dígitos; los de 10 dígitos (México) llevan 52 adelante.
export const telefonoWhatsapp = (tel) => {
  const d = String(tel || '').replace(/\D/g, '');
  if (d.length === 10) return `52${d}`;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
};

// Enlace que abre directo la APP de WhatsApp (celular o WhatsApp de escritorio), sin pasar por el navegador.
export const enlaceWhatsapp = (telefono, mensaje) => {
  const tel = telefonoWhatsapp(telefono);
  return tel ? `whatsapp://send?phone=${tel}&text=${encodeURIComponent(mensaje)}` : null;
};

// Se abre en la MISMA pestaña (como un enlace normal): el navegador se lo pasa a la app y la página del ERP
// se queda donde está, sin pestañas nuevas ni páginas en blanco.
export const abrirWhatsapp = (url) => {
  const a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
};
