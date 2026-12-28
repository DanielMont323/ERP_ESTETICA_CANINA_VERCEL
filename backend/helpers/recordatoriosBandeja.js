/**
 * Bandeja de recordatorios: une los recordatorios manuales (colección recordatorios) con los
 * recordatorios de próxima dosis que salen del carnet (vacunas y desparasitantes).
 *
 * ESTADOS (se calculan al consultar; NUNCA se guardan ni cambian solos):
 *   - 'retrasado'  : pendiente y su día ya pasó
 *   - 'hoy'        : pendiente y es del día de hoy (Tepic)
 *   - 'pendiente'  : pendiente con fecha futura
 *   - 'completado' : marcado como completado (o, en el carnet, atendido / ya se aplicó la siguiente dosis)
 *
 * FECHAS: convención del sistema "hora de Tepic guardada como UTC". El día de un recordatorio
 * es la parte AAAA-MM-DD de su fecha en UTC (igual que formatCalendarDate en el frontend),
 * y el "hoy" es el día actual en Tepic (UTC-7, sin horario de verano).
 */
const Recordatorio = require('../models/Recordatorio');
const CarnetVacunacion = require('../models/CarnetVacunacion');
const { esGastoCancelado } = require('./gastosRecurrentes');

const OFFSET_TEPIC_MS = 7 * 3600000;

const diaDe = (fecha) => (fecha ? new Date(fecha).toISOString().slice(0, 10) : null);
const hoyTepic = (ahora = new Date()) => new Date(ahora.getTime() - OFFSET_TEPIC_MS).toISOString().slice(0, 10);

function estadoPorFecha(fecha, ahora = new Date()) {
  const dia = diaDe(fecha);
  const hoy = hoyTepic(ahora);
  if (dia < hoy) return 'retrasado';
  if (dia === hoy) return 'hoy';
  return 'pendiente';
}

const ORDEN_ESTADO = { retrasado: 0, hoy: 1, pendiente: 2, completado: 3 };

// Aviso al dueño por WhatsApp ("Notificar cliente"): se reagenda a hoy + DIAS_REAVISO. La entrada del historial
// "reagendado" lleva esta nota; así se cuentan los avisos sin agregar campos.
const NOTA_AVISO_WHATSAPP = 'Aviso al dueño por WhatsApp; vuelve a aparecer en 1 semana si no confirma';
const DIAS_REAVISO = 7;

// "Atender" un aviso de caducidad: se guarda como un recordatorio manual YA COMPLETADO (campos existentes):
// type 'inventario', relatedId = producto, date = día de caducidad, description = la nota de qué se hizo.
// El título empieza con este prefijo; así se reconoce sin agregar campos. Ese producto + fecha ya no avisa.
const PREFIJO_CADUCIDAD_ATENDIDA = 'Caducidad atendida: ';
const esCaducidadAtendida = (r) => r.type === 'inventario' && Boolean(r.relatedId) && typeof r.title === 'string' && r.title.startsWith(PREFIJO_CADUCIDAD_ATENDIDA);
const claveCaducidad = (productoId, dia) => `${productoId}-${dia}`;

const quien = (u) => ({ usuario: u._id, nombre: u.name });

// Fecha vigente del recordatorio de próxima dosis: la del último reagendado o, si no hay, proximaDosis.
const proximaDosisEfectiva = (ap) => {
  const r = Array.isArray(ap?.reagendado) && ap.reagendado.length ? ap.reagendado[ap.reagendado.length - 1] : null;
  return r?.fecha || ap?.proximaDosis || null;
};

function deManual(r, ahora) {
  const completado = r.status === 'completado';
  return {
    id: `manual-${r._id}`,
    origen: 'manual',
    recordatorioId: r._id,
    tipo: r.type,
    titulo: r.title,
    descripcion: r.description || '',
    fecha: r.date,
    dia: diaDe(r.date),
    prioridad: r.priority,
    status: r.status,
    estado: completado ? 'completado' : estadoPorFecha(r.date, ahora),
    completado: completado ? { fecha: r.completedAt || null, ...(r.completadoPor || {}) } : null,
    duenoNotificado: r.duenoNotificado?.fecha ? r.duenoNotificado : null,
    puedeNotificarDueno: r.type === 'vacuna',
    cuentaPorPagar: r.cuentaPorPagar || null,
    creadoPor: r.user?.name || null,
    caducidadAtendida: esCaducidadAtendida(r) || undefined,
    gastoCancelado: esGastoCancelado(r) || undefined
  };
}

function deCarnet(carnet, ap, siguiente, ahora) {
  const nombreProducto = ap.nombre || ap.vacuna?.name || (typeof ap.vacuna === 'string' ? ap.vacuna : null) || (ap.tipo === 'desparasitante' ? 'Desparasitante' : 'Vacuna');
  const atendido = ap.atendido?.fecha ? ap.atendido : null;
  let completado = null;
  if (atendido) completado = { fecha: atendido.fecha, usuario: atendido.usuario, nombre: atendido.nombre, motivo: 'manual' };
  else if (siguiente) completado = { fecha: siguiente.fecha, motivo: 'siguiente_dosis_aplicada' };
  const mascota = carnet.mascota && typeof carnet.mascota === 'object' ? carnet.mascota : null;
  const fechaVigente = proximaDosisEfectiva(ap);
  const reagendados = Array.isArray(ap.reagendado) ? ap.reagendado : [];
  const dueno = carnet.propietario && typeof carnet.propietario === 'object' ? carnet.propietario : null;
  const avisos = reagendados.filter(r => r.nota === NOTA_AVISO_WHATSAPP);
  return {
    id: `carnet-${carnet._id}-${ap._id}`,
    origen: 'carnet',
    carnetId: carnet._id,
    aplicacionId: ap._id,
    tipo: ap.tipo === 'desparasitante' ? 'desparasitante' : 'vacuna',
    titulo: `${ap.tipo === 'desparasitante' ? 'Desparasitación' : 'Vacuna'}: ${nombreProducto}`,
    descripcion: `Mascota: ${mascota?.name || carnet.nombreMascota} · Dueño: ${dueno?.name || carnet.nombrePropietario}`,
    fecha: fechaVigente,
    dia: diaDe(fechaVigente),
    fechaOriginal: ap.proximaDosis,
    reagendado: reagendados.length ? { ...reagendados[reagendados.length - 1], veces: reagendados.length } : null,
    prioridad: 'media',
    status: completado ? 'completado' : 'pendiente',
    estado: completado ? 'completado' : estadoPorFecha(fechaVigente, ahora),
    completado,
    duenoNotificado: ap.duenoNotificado?.fecha ? ap.duenoNotificado : null,
    avisosWhatsapp: avisos.length ? { veces: avisos.length, ultimo: avisos[avisos.length - 1] } : null,
    puedeNotificarDueno: true,
    mascota: { id: mascota?._id || null, nombre: mascota?.name || carnet.nombreMascota },
    dueno: { id: dueno?._id || null, nombre: dueno?.name || carnet.nombrePropietario, telefono: dueno?.phone || null },
    aplicadaEl: ap.fecha,
    // Para proponer la siguiente dosis al registrar "se aplicó aquí"
    diasSugeridos: ap.diasProximaDosis || (ap.fecha && ap.proximaDosis ? Math.max(0, Math.round((new Date(ap.proximaDosis) - new Date(ap.fecha)) / 86400000)) : null)
  };
}

// La "siguiente dosis" de una aplicación: otra aplicación posterior del mismo producto en el mismo carnet.
function siguienteAplicacion(aplicaciones, ap) {
  const clave = String(ap.vacuna?._id || ap.vacuna);
  return aplicaciones
    .filter(o => o !== ap && !o.replacedBy && String(o.vacuna?._id || o.vacuna) === clave && new Date(o.fecha) > new Date(ap.fecha))
    .sort((a, b) => new Date(a.fecha) - new Date(b.fecha))[0] || null;
}

/**
 * @param {'pendientes'|'completados'|'todos'} vista
 */
async function construirBandeja({ vista = 'pendientes', ahora = new Date() } = {}) {
  const filtroManual = vista === 'pendientes' ? { status: 'pendiente' }
    : vista === 'completados' ? { status: 'completado' }
      : { status: { $in: ['pendiente', 'completado'] } };
  const manuales = await Recordatorio.find(filtroManual).populate('user', 'name').lean();

  const carnets = await CarnetVacunacion.find({ 'vacunas.proximaDosis': { $ne: null } })
    .populate('mascota', 'name')
    .populate('propietario', 'name phone')
    .lean();
  // vacunas.vacuna es Mixed (ObjectId o texto histórico): se resuelve el nombre aparte para no romper con textos
  const Vacuna = require('../models/Vacuna');
  const ids = [...new Set(carnets.flatMap(c => c.vacunas.map(v => v.vacuna)).filter(v => v && typeof v === 'object').map(String))];
  const catalogo = new Map((await Vacuna.find({ _id: { $in: ids } }).select('name').lean()).map(v => [String(v._id), v]));
  // Las aplicaciones registradas desde Ventas guardan el _id del PRODUCTO: sirve para precargar la venta de la siguiente dosis
  const Producto = require('../models/Producto');
  const productos = new Set((await Producto.find({ _id: { $in: ids }, isDeleted: { $ne: true } }).select('_id').lean()).map(p => String(p._id)));

  const deCarnets = [];
  for (const c of carnets) {
    const aplicaciones = c.vacunas.map(v => ({ ...v, vacuna: catalogo.get(String(v.vacuna)) || v.vacuna }));
    for (const ap of aplicaciones) {
      if (!ap.proximaDosis || ap.replacedBy) continue;
      const item = deCarnet(c, ap, siguienteAplicacion(aplicaciones, ap), ahora);
      const original = c.vacunas.find(v => String(v._id) === String(ap._id))?.vacuna;
      item.productoId = original && productos.has(String(original)) ? String(original) : null;
      if (vista === 'pendientes' && item.status !== 'pendiente') continue;
      if (vista === 'completados' && item.status !== 'completado') continue;
      deCarnets.push(item);
    }
  }

  // Puntos de lealtad que se reinician en los próximos 15 días (se calculan; no se guardan)
  const dePuntos = [];
  if (vista !== 'completados') {
    const puntos = require('./puntos');
    await puntos.mantenimiento();
    const ahoraTepic = new Date(ahora.getTime() - OFFSET_TEPIC_MS);
    for (const { cliente, vence } of await puntos.porVencer(ahoraTepic)) {
      dePuntos.push({
        id: `puntos-${cliente._id}-${diaDe(vence)}`,
        origen: 'puntos',
        tipo: 'puntos',
        titulo: `Puntos por vencer: ${cliente.name} (${cliente.puntos.saldo} pts)`,
        descripcion: `Avísale que los use antes del ${diaDe(vence).split('-').reverse().join('/')}: ese día su saldo vuelve a 0.`,
        fecha: vence,
        dia: diaDe(vence),
        prioridad: 'media',
        status: 'pendiente',
        estado: estadoPorFecha(vence, ahora),
        completado: null,
        duenoNotificado: null,
        puedeNotificarDueno: false,
        dueno: { id: cliente._id, nombre: cliente.name, telefono: cliente.phone || null },
        puntos: cliente.puntos.saldo
      });
    }
  }

  // Gastos mensuales, bimestrales o anuales que tocan pagar y no están registrados en Costos (se calculan; no se guardan)
  const deGastos = [];
  if (vista !== 'completados') {
    const { porPagar } = require('./gastosRecurrentes');
    const pesos = (n) => `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    for (const { plantilla: p, fecha } of await porPagar(ahora)) {
      deGastos.push({
        id: `gasto-${p._id}-${diaDe(fecha)}`,
        origen: 'gasto',
        tipo: 'gasto',
        titulo: `Pagar: ${p.description}`,
        descripcion: `Gasto ${p.frequency} · último pago ${pesos(p.amount)} el ${diaDe(p.date).split('-').reverse().join('/')}`,
        fecha,
        dia: diaDe(fecha),
        prioridad: 'media',
        status: 'pendiente',
        estado: estadoPorFecha(fecha, ahora),
        completado: null,
        duenoNotificado: null,
        puedeNotificarDueno: false,
        gasto: {
          costoId: p._id,
          descripcion: p.description,
          tipo: p.type,
          categoria: p.category,
          frecuencia: p.frequency,
          monto: p.amount,
          notas: p.notes || ''
        }
      });
    }
  }

  // Productos por caducar o caducados que todavía tienen piezas (se calculan; no se guardan)
  const deCaducidad = [];
  if (vista !== 'completados') {
    const { porCaducar } = require('./productosPorCaducar');
    const hoy = hoyTepic(ahora);
    const atendidas = new Set((await Recordatorio.find({ type: 'inventario', relatedId: { $ne: null }, title: { $regex: `^${PREFIJO_CADUCIDAD_ATENDIDA}` } })
      .select('relatedId date').lean()).map(r => claveCaducidad(r.relatedId, diaDe(r.date))));
    for (const { producto: p, fecha, piezas, lote } of await porCaducar(ahora)) {
      const dia = diaDe(fecha);
      if (atendidas.has(claveCaducidad(p._id, dia))) continue; // ya se atendió (tiene nota de qué se hizo)
      const caducado = dia < hoy;
      const dd = dia.split('-').reverse().join('/');
      deCaducidad.push({
        id: `caducidad-${p._id}-${dia}`,
        origen: 'caducidad',
        tipo: 'caducidad',
        titulo: `${caducado ? 'Caducado' : 'Por caducar'}: ${p.name}`,
        descripcion: `${piezas} pieza${piezas === 1 ? '' : 's'}${lote ? ` · lote ${lote}` : ''} · ${caducado ? `caducó el ${dd}` : `caduca el ${dd}`}. El aviso se quita al venderlas o darlas de baja.`,
        fecha,
        dia,
        prioridad: caducado ? 'alta' : 'media',
        status: 'pendiente',
        estado: estadoPorFecha(fecha, ahora),
        completado: null,
        duenoNotificado: null,
        puedeNotificarDueno: false,
        producto: { id: p._id, nombre: p.name, piezas, caducado }
      });
    }
  }

  const items = [...manuales.map(r => deManual(r, ahora)), ...deCarnets, ...dePuntos, ...deGastos, ...deCaducidad];
  items.sort((a, b) => {
    if (a.estado === 'completado' && b.estado === 'completado') {
      return new Date(b.completado?.fecha || b.fecha) - new Date(a.completado?.fecha || a.fecha);
    }
    return (ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]) || (new Date(a.fecha) - new Date(b.fecha));
  });

  const conteo = { retrasado: 0, hoy: 0, pendiente: 0, completado: 0 };
  items.forEach(i => { conteo[i.estado] += 1; });
  // Cuentas por pagar que ya tienen recordatorio de pago ligado (en cualquier estado): la campana no las
  // repite, así completar el recordatorio también apaga su alerta aunque la cuenta siga abierta.
  const cuentasConRecordatorio = (await Recordatorio.distinct('cuentaPorPagar', { cuentaPorPagar: { $ne: null } })).map(String);
  return { items, conteo, hoy: hoyTepic(ahora), cuentasConRecordatorio };
}

module.exports = { construirBandeja, estadoPorFecha, hoyTepic, diaDe, quien, proximaDosisEfectiva, NOTA_AVISO_WHATSAPP, DIAS_REAVISO, PREFIJO_CADUCIDAD_ATENDIDA, claveCaducidad };
