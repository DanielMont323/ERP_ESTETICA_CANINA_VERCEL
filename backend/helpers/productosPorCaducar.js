/**
 * Productos por caducar (para Recordatorios). Solo se calcula; no se guarda nada.
 *
 * - Lotes: capas FIFO activas con piezas y fecha de caducidad (la que se captura en Compras).
 * - Productos que nunca han tenido un lote con caducidad: la fecha capturada en el producto
 *   (Producto.expirationDate), si tiene piezas.
 * - Se avisa desde `alertDays` días antes (lo que tenga el producto; 30 si no tiene). Los ya caducados
 *   siguen saliendo mientras queden piezas de ese lote. El aviso se quita solo al venderlas o ajustarlas.
 */
const InventoryLayer = require('../models/InventoryLayer');
const Producto = require('../models/Producto');

const DIA_MS = 86400000;
const DIAS_AVISO_DEFAULT = 30;
// Se busca con el máximo razonable y luego se filtra con los días de cada producto
const DIAS_AVISO_MAX = 366;

const hoyTepicUTC = (ahora) => {
  const t = new Date(ahora.getTime() - 7 * 3600000);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
};
const diaUTC = (f) => { const d = new Date(f); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };
const diasAviso = (p) => (Number.isFinite(p?.alertDays) && p.alertDays >= 0 ? p.alertDays : DIAS_AVISO_DEFAULT);

/** @returns {Promise<Array<{ producto, fecha: Date, piezas: number, lote: string|null, origen: 'lote'|'producto' }>>} */
async function porCaducar(ahora = new Date()) {
  const hoy = hoyTepicUTC(ahora);
  const limiteMax = new Date(hoy.getTime() + (DIAS_AVISO_MAX + 1) * DIA_MS);

  const capas = await InventoryLayer.find({
    isActive: true, remainingQuantity: { $gt: 0 }, expirationDate: { $ne: null, $lt: limiteMax }
  }).select('producto expirationDate remainingQuantity lotNumber').lean();

  // Si el producto alguna vez tuvo un lote con caducidad, su fecha vino de los lotes: se juzga solo por ellos
  // (si ese lote ya se acabó, la fecha del producto quedó vieja y no debe avisar).
  const productosConLote = await InventoryLayer.distinct('producto', { expirationDate: { $ne: null } });
  const sueltos = await Producto.find({
    _id: { $nin: productosConLote }, isDeleted: { $ne: true }, isActive: { $ne: false },
    stock: { $gt: 0 }, expirationDate: { $ne: null, $lt: limiteMax }
  }).select('name barcode sku stock expirationDate alertDays').lean();

  const ids = [...new Set(capas.map(c => String(c.producto)))];
  const productos = new Map((await Producto.find({ _id: { $in: ids }, isDeleted: { $ne: true }, isActive: { $ne: false } })
    .select('name barcode sku stock alertDays').lean()).map(p => [String(p._id), p]));

  // Un aviso por producto y fecha de caducidad (dos lotes con la misma fecha se suman)
  const grupos = new Map();
  for (const c of capas) {
    const p = productos.get(String(c.producto));
    if (!p) continue;
    const fecha = diaUTC(c.expirationDate);
    const clave = `${p._id}-${fecha.toISOString().slice(0, 10)}`;
    const g = grupos.get(clave) || { producto: p, fecha, piezas: 0, lote: null, origen: 'lote' };
    g.piezas += c.remainingQuantity;
    if (c.lotNumber && !g.lote) g.lote = c.lotNumber;
    grupos.set(clave, g);
  }
  for (const p of sueltos) {
    grupos.set(`${p._id}-producto`, { producto: p, fecha: diaUTC(p.expirationDate), piezas: p.stock, lote: null, origen: 'producto' });
  }

  return [...grupos.values()]
    .filter(g => g.fecha.getTime() <= hoy.getTime() + diasAviso(g.producto) * DIA_MS)
    .sort((a, b) => a.fecha - b.fecha);
}

module.exports = { porCaducar, DIAS_AVISO_DEFAULT };
