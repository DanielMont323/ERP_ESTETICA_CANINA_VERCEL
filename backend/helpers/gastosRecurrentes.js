/**
 * Gastos que se pagan cada mes, cada 2 meses o cada año (Costos con frecuencia "mensual", "bimestral" o "anual").
 *
 * No se crea nada solo: se calcula qué pagos tocan pronto o ya pasaron y todavía no están
 * registrados, para avisarlo en Recordatorios. Al registrarlo (un Costo nuevo con la misma
 * descripción) el aviso desaparece.
 *
 * - La "plantilla" de cada gasto es su último registro (por descripción, sin importar mayúsculas).
 *   Si el último registro es de frecuencia "único", se entiende que ya no se repite.
 * - Mensual: toca el mismo día del mes que el último pago; cuenta como pagado si hay un registro
 *   con esa descripción en ese mes (igual que el aviso del reporte de Rentabilidad).
 * - Bimestral (luz, agua): toca el mismo día, 2 meses después del último pago.
 * - Anual: toca el mismo día un año después; cuenta como pagado si hay un registro a 60 días o menos.
 * - Se avisa 5 días antes (mensual y bimestral) o 15 días antes (anual); los atrasados se muestran hasta 2 meses.
 *
 * - "Cancelar aviso" (Recordatorios): se guarda un recordatorio YA COMPLETADO con campos existentes
 *   (relatedModel 'Costo', relatedId = la plantilla, date = el día que tocaba). El título dice el alcance:
 *   PREFIJO_CANCELADO = solo ese pago; PREFIJO_SUSPENDIDO = no volver a avisar, hasta que se registre
 *   un pago nuevo como mensual, bimestral o anual. Al borrar ese recordatorio el aviso regresa. No toca Costos.
 *
 * Fechas: los Costos guardan el día elegido a medianoche UTC (convención "hora de Tepic como UTC").
 */
const Costo = require('../models/Costo');
const Recordatorio = require('../models/Recordatorio');

const PREFIJO_CANCELADO = 'Aviso cancelado: ';
const PREFIJO_SUSPENDIDO = 'Avisos suspendidos: ';
const esGastoCancelado = (r) => r.relatedModel === 'Costo' && typeof r.title === 'string'
  && (r.title.startsWith(PREFIJO_CANCELADO) || r.title.startsWith(PREFIJO_SUSPENDIDO));

const DIA_MS = 86400000;
const DIAS_AVISO = { mensual: 5, bimestral: 5, anual: 15 };
const MESES = { mensual: 1, bimestral: 2, anual: 12 };
const DIAS_ATRASO_MAX = 62;
const VENTANA_ANUAL_DIAS = 60;

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const diasDelMes = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const fechaDia = (y, m, d) => new Date(Date.UTC(y, m, Math.min(d, diasDelMes(y, m))));
const hoyTepicUTC = (ahora) => {
  const t = new Date(ahora.getTime() - 7 * 3600000);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
};

// Fechas en que toca pagar después del registro base, dentro de [desde, hasta]
function ocurrencias(base, frecuencia, desde, hasta) {
  const b = new Date(base);
  const dia = b.getUTCDate();
  const res = [];
  for (let k = 1; k < 1200; k += 1) {
    const f = fechaDia(b.getUTCFullYear(), b.getUTCMonth() + k * MESES[frecuencia], dia);
    if (f > hasta) break;
    if (f >= desde) res.push(f);
  }
  return res;
}

function yaPagado(registros, fecha, frecuencia) {
  if (frecuencia === 'anual') {
    return registros.some(c => Math.abs(new Date(c.date) - fecha) <= VENTANA_ANUAL_DIAS * DIA_MS);
  }
  return registros.some(c => {
    const d = new Date(c.date);
    return d.getUTCFullYear() === fecha.getUTCFullYear() && d.getUTCMonth() === fecha.getUTCMonth();
  });
}

// Avisos cancelados desde Recordatorios que corresponden a este gasto (por registro o por descripción)
async function leerCancelados() {
  const lista = await Recordatorio.find({ relatedModel: 'Costo', status: 'completado' })
    .select('title date relatedId relatedModel completedAt').lean();
  return lista.filter(esGastoCancelado).map(r => {
    const suspendido = r.title.startsWith(PREFIJO_SUSPENDIDO);
    return { suspendido, clave: norm(r.title.slice((suspendido ? PREFIJO_SUSPENDIDO : PREFIJO_CANCELADO).length)), costo: String(r.relatedId), date: r.date, en: r.completedAt };
  });
}

/**
 * @returns {Promise<Array<{ plantilla: object, fecha: Date }>>} pagos que tocan y no están registrados
 */
async function porPagar(ahora = new Date()) {
  const recurrentes = await Costo.find({ isActive: true, frequency: { $in: Object.keys(DIAS_AVISO) } })
    .select('description').lean();
  if (recurrentes.length === 0) return [];
  const claves = new Set(recurrentes.map(c => norm(c.description)));

  const costos = await Costo.find({ isActive: true })
    .select('description type category amount frequency date notes createdAt')
    .sort({ date: 1, createdAt: 1 })
    .lean();
  const grupos = new Map();
  for (const c of costos) {
    const k = norm(c.description);
    if (!claves.has(k)) continue;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(c);
  }

  const hoy = hoyTepicUTC(ahora);
  const desde = new Date(hoy.getTime() - DIAS_ATRASO_MAX * DIA_MS);
  const cancelados = await leerCancelados();
  const pendientes = [];
  for (const [clave, registros] of grupos) {
    const plantilla = registros[registros.length - 1];
    const frecuencia = plantilla.frequency;
    if (!DIAS_AVISO[frecuencia]) continue;
    const delGasto = cancelados.filter(c => c.clave === clave || registros.some(r => String(r._id) === c.costo));
    // Suspendido: sin avisos mientras el último pago sea anterior a la suspensión
    if (delGasto.some(c => c.suspendido && new Date(plantilla.createdAt || plantilla.date) <= new Date(c.en))) continue;
    const omitidos = delGasto.filter(c => !c.suspendido);
    const hasta = new Date(hoy.getTime() + DIAS_AVISO[frecuencia] * DIA_MS);
    for (const fecha of ocurrencias(plantilla.date, frecuencia, desde, hasta)) {
      if (!yaPagado(registros, fecha, frecuencia) && !yaPagado(omitidos, fecha, frecuencia)) pendientes.push({ plantilla, fecha });
    }
  }
  return pendientes.sort((a, b) => a.fecha - b.fecha);
}

module.exports = { porPagar, ocurrencias, DIAS_AVISO, PREFIJO_CANCELADO, PREFIJO_SUSPENDIDO, esGastoCancelado };
