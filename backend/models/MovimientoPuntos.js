const mongoose = require('mongoose');

// Historial de puntos de lealtad (colección nueva autorizada el 2026-11-28).
// Cada cambio de saldo queda como un movimiento; nunca se edita ni se borra uno existente.
// El saldo del cliente (Cliente.puntos.saldo) es la suma de sus movimientos.
const TIPOS = [
  'ganado',          // por una venta (o su corrección al editar/cancelar)
  'canje',           // puntos usados como descuento en una venta (o su devolución)
  'cumpleanos',      // bono por el cumpleaños de una mascota
  'referido',        // bono por recomendación (a quien recomienda y al nuevo)
  'redes',           // bono por publicación/reseña en redes
  'ajuste',          // ajuste manual con PIN y motivo
  'reinicio'         // el saldo vuelve a 0 al terminar el ciclo de 6 meses
];

const movimientoPuntosSchema = new mongoose.Schema({
  cliente: { type: mongoose.Schema.Types.ObjectId, ref: 'Cliente', required: true, index: true },
  tipo: { type: String, enum: TIPOS, required: true },
  puntos: { type: Number, required: true },
  // Puntos que se debían quitar y no se pudieron porque el saldo no alcanzaba (no se deja negativo)
  faltante: { type: Number, min: 0 },
  venta: { type: mongoose.Schema.Types.ObjectId, ref: 'Venta' },
  mascota: { type: mongoose.Schema.Types.ObjectId, ref: 'Mascota' },
  referido: { type: mongoose.Schema.Types.ObjectId, ref: 'Cliente' },
  // Evita dar dos veces el mismo bono (cumpleaños de una mascota en un año, referido, etc.)
  clave: { type: String },
  motivo: { type: String, trim: true },
  saldoDespues: { type: Number },
  usuario: {
    id: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
    nombre: { type: String, trim: true }
  },
  // Reloj de Tepic guardado como UTC (misma convención que las ventas)
  fecha: { type: Date, required: true }
});

movimientoPuntosSchema.index({ venta: 1 }, { sparse: true });
movimientoPuntosSchema.index({ clave: 1 }, { sparse: true });

module.exports = mongoose.model('MovimientoPuntos', movimientoPuntosSchema, 'movimientospuntos');
module.exports.TIPOS = TIPOS;
