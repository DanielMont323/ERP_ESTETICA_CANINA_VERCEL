/**
 * Gastos que se pagan cada mes o cada año (Costos con frecuencia "mensual" o "anual").
 *
 * No se crea nada solo: se calcula qué pagos tocan pronto o ya pasaron y todavía no están
 * registrados, para avisarlo en Recordatorios. Al registrarlo (un Costo nuevo con la misma
 * descripción) el aviso desaparece.
 *
 * - La "plantilla" de cada gasto es su último registro (por descripción, sin importar mayúsculas).
 *   Si el último registro es de frecuencia "único", se entiende que ya no se repite.
 * - Mensual: toca el mismo día del mes que el último pago; cuenta como pagado si hay un registro
 *   con esa descripción en ese mes (igual que el aviso del reporte de Rentabilidad).
 * - Anual: toca el mismo día un año después; cuenta como pagado si hay un registro a 60 días o menos.
 * - Se avisa 5 días antes (mensual) o 15 días antes (anual); los atrasados se muestran hasta 2 meses.
 *
 * Fechas: los Costos guardan el día elegido a medianoche UTC (convención "hora de Tepic como UTC").
 */
const Costo = require('../models/Costo');

const DIA_MS = 86400000;
const DIAS_AVISO = { mensual: 5, anual: 15 };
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
    const f = frecuencia === 'anual'
      ? fechaDia(b.getUTCFullYear() + k, b.getUTCMonth(), dia)
      : fechaDia(b.getUTCFullYear(), b.getUTCMonth() + k, dia);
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

/**
 * @returns {Promise<Array<{ plantilla: object, fecha: Date }>>} pagos que tocan y no están registrados
 */
async function porPagar(ahora = new Date()) {
  const recurrentes = await Costo.find({ isActive: true, frequency: { $in: ['mensual', 'anual'] } })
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
  const pendientes = [];
  for (const registros of grupos.values()) {
    const plantilla = registros[registros.length - 1];
    const frecuencia = plantilla.frequency;
    if (!DIAS_AVISO[frecuencia]) continue;
    const hasta = new Date(hoy.getTime() + DIAS_AVISO[frecuencia] * DIA_MS);
    for (const fecha of ocurrencias(plantilla.date, frecuencia, desde, hasta)) {
      if (!yaPagado(registros, fecha, frecuencia)) pendientes.push({ plantilla, fecha });
    }
  }
  return pendientes.sort((a, b) => a.fecha - b.fecha);
}

module.exports = { porPagar, ocurrencias, DIAS_AVISO };
