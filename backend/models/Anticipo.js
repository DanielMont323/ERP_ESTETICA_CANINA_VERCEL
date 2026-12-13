const mongoose = require('mongoose');

// Anticipos de clientes (colección nueva autorizada el 2026-12-02).
// El cliente deja dinero antes de la venta (p. ej. al encargar un pedido). El dinero cuenta como
// recibido el día del anticipo, con su método de pago. Al venderle, el anticipo se aplica y la
// venta solo cobra el resto. Si sobra, queda a favor del cliente para otra venta.
// estado: pendiente (le queda saldo), aplicado (se usó todo), cancelado (se devolvió o se anuló).
const ESTADOS = ['pendiente', 'aplicado', 'cancelado'];
const METODOS = ['efectivo', 'tarjeta', 'transferencia'];

const usuarioSchema = new mongoose.Schema({
  id: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
  nombre: { type: String, trim: true }
}, { _id: false });

const anticipoSchema = new mongoose.Schema({
  cliente: { type: mongoose.Schema.Types.ObjectId, ref: 'Cliente', required: true },
  mascota: { type: mongoose.Schema.Types.ObjectId, ref: 'Mascota' },
  monto: { type: Number, required: true, min: 0.01 },
  metodo: { type: String, enum: METODOS, required: true },
  // Reloj de Tepic guardado como UTC (misma convención que las ventas)
  fecha: { type: Date, required: true },
  nota: { type: String, trim: true },
  // Opcional (autorizado 2026-12-12): a qué productos/servicios va el anticipo y cuánto a cada uno.
  // Si se captura, la suma no pasa del monto; lo que sobra queda sin asignar (a favor). Solo informativo al vender.
  conceptos: {
    type: [{
      _id: false,
      tipo: { type: String, enum: ['producto', 'servicio'], required: true },
      producto: { type: mongoose.Schema.Types.ObjectId, ref: 'Producto' },
      servicio: { type: mongoose.Schema.Types.ObjectId, ref: 'Servicio' },
      nombre: { type: String, trim: true, required: true },
      cantidad: { type: Number, min: 1, default: 1 },
      monto: { type: Number, required: true, min: 0.01 }
    }],
    default: undefined
  },
  usuario: usuarioSchema,
  estado: { type: String, enum: ESTADOS, default: 'pendiente' },
  // Cuánto se ha usado en ventas y en cuáles
  usado: { type: Number, default: 0, min: 0 },
  aplicaciones: [{
    _id: false,
    venta: { type: mongoose.Schema.Types.ObjectId, ref: 'Venta', required: true },
    monto: { type: Number, required: true, min: 0 },
    fecha: { type: Date, required: true }
  }],
  cancelacion: {
    type: new mongoose.Schema({
      fecha: Date,
      motivo: { type: String, trim: true },
      // Lo que se le regresó al cliente (lo que le quedaba sin usar); sale del dinero ese día
      montoDevuelto: { type: Number, min: 0 },
      usuario: usuarioSchema
    }, { _id: false }),
    default: undefined
  }
}, { timestamps: true });

// Para el aviso al vender: anticipos pendientes de un cliente
anticipoSchema.index({ cliente: 1, estado: 1 });

anticipoSchema.virtual('restante').get(function () {
  return Math.round(((this.monto || 0) - (this.usado || 0)) * 100) / 100;
});
anticipoSchema.set('toJSON', { virtuals: true });
anticipoSchema.set('toObject', { virtuals: true });

module.exports = mongoose.model('Anticipo', anticipoSchema, 'anticipos');
module.exports.ESTADOS = ESTADOS;
module.exports.METODOS = METODOS;
