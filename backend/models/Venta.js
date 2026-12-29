const mongoose = require('mongoose');
const { getCurrentDateGMT7 } = require('../helpers/timezone');

const aplicacionSchema = new mongoose.Schema({
  mascota: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Mascota'
  },
  fechaAplicacion: {
    type: Date
  },
  proximaDosis: {
    type: Date
  }
});

const itemVentaSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['producto', 'servicio'],
    required: true
  },
  item: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    refPath: 'type'
  },
  quantity: {
    type: Number,
    required: true,
    min: 1
  },
  unitPrice: {
    type: Number,
    required: true,
    min: 0
  },
  // Servicios: costo externo por unidad al momento de la venta (p. ej. lo que cobra el laboratorio).
  // Se copia del servicio para que un cambio posterior de costo no altere ventas pasadas.
  costoExterno: {
    type: Number,
    min: 0
  },
  subtotal: {
    type: Number,
    required: false,
    min: 0
  },
  discountType: {
    type: String,
    enum: ['ninguno', 'porcentaje', 'monto'],
    default: 'ninguno'
  },
  discountValue: {
    type: Number,
    default: 0,
    min: 0
  },
  discountAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  subtotalBeforeDiscount: {
    type: Number,
    default: 0,
    min: 0
  },
  // Parte del canje de puntos que le toca a esta línea (se calcula sola; ver pre-save)
  descuentoPuntos: {
    type: Number,
    min: 0
  },
  subtotalAfterDiscount: {
    type: Number,
    default: 0,
    min: 0
  },
  nextDoseDate: {
    type: Date
  },
  diasProximaDosis: {
    type: Number,
    min: 0
  },
  mascota: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Mascota'
  },
  aplicaciones: [aplicacionSchema]
});

const ventaSchema = new mongoose.Schema({
  items: [itemVentaSchema],
  subtotal: {
    type: Number,
    required: false,
    min: 0
  },
  totalDiscount: {
    type: Number,
    default: 0,
    min: 0
  },
  employeeDiscountApplied: {
    type: Boolean,
    default: false
  },
  employeeDiscountPercentage: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  employeeDiscountAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  total: {
    type: Number,
    required: false,
    min: 0
  },
  paymentMethod: {
    type: String,
    enum: ['efectivo', 'tarjeta', 'transferencia'],
    required: false
  },
  payments: [{
    method: {
      type: String,
      enum: ['efectivo', 'tarjeta', 'transferencia'],
      required: true
    },
    amount: {
      type: Number,
      required: true,
      min: 0
    }
  }],
  saleChannel: {
    type: String,
    enum: ['local', 'mercado_libre', 'redes_sociales', 'anuncios'],
    required: true,
    default: 'local'
  },
  manualFinancials: {
    type: Boolean,
    default: false
  },
  commission: {
    type: Number,
    required: false,
    min: 0,
    default: 0
  },
  cardCommission: {
    type: Number,
    required: false,
    min: 0,
    default: 0
  },
  netIncome: {
    type: Number,
    required: false,
    min: 0
  },
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Cliente'
  },
  mascota: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Mascota'
  },
  // Anticipo que el cliente dio antes de esta venta (autorizado 2026-11-22). No cambia el total:
  // los pagos de la venta solo cubren el resto (total - anticipo). Las ventas anteriores no lo tienen.
  anticipo: {
    type: new mongoose.Schema({
      monto: { type: Number, required: true, min: 0 },
      nota: { type: String, trim: true },
      // Anticipos registrados (colección anticipos) que se usaron en esta venta (autorizado 2026-12-02).
      // monto = lo escrito a mano + la suma de estos. Las ventas anteriores no lo tienen.
      aplicados: {
        type: [new mongoose.Schema({
          anticipo: { type: mongoose.Schema.Types.ObjectId, ref: 'Anticipo', required: true },
          monto: { type: Number, required: true, min: 0 },
          metodo: { type: String },
          fecha: { type: Date }
        }, { _id: false })],
        default: undefined
      }
    }, { _id: false }),
    default: undefined
  },
  // Puntos de lealtad de esta venta (autorizado 2026-11-28). Las ventas anteriores no lo tienen.
  // canjeados: puntos usados como descuento ($1 c/u; se reparten entre los artículos sin descuento).
  // ganados: puntos que generó lo pagado con dinero. nivel/multiplicador: los del cliente al venderle.
  // saldoDespues: saldo del cliente al registrar (o editar) la venta, para el ticket.
  puntos: {
    type: new mongoose.Schema({
      canjeados: { type: Number, min: 0, default: 0 },
      ganados: { type: Number, min: 0, default: 0 },
      nivel: { type: String },
      multiplicador: { type: Number },
      saldoDespues: { type: Number }
    }, { _id: false }),
    default: undefined
  },
  amountReceived: {
    type: Number,
    min: 0
  },
  change: {
    type: Number,
    min: 0
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Usuario',
    required: false
  },
  status: {
    type: String,
    enum: ['completada', 'cancelada', 'pendiente'],
    default: 'completada'
  },
  notes: {
    type: String,
    trim: true
  },
  date: {
    type: Date,
    default: getCurrentDateGMT7
  },
  // true solo en ventas cuyo consumo de inventario quedó registrado en movimientos FIFO.
  // Las ventas históricas no tienen el campo: su costo no es comprobable y sus artículos
  // no pueden revertirse con FIFO (ver F4/F5).
  fifoTracked: {
    type: Boolean
  },
  // Campos de idempotencia para PUT FIFO
  version: {
    type: Number,
    default: 0,
    index: true
  },
  editOperationId: {
    type: String,
    index: true
  },
  lastEditOperationId: {
    type: String
  },
  operationHistory: [{
    operationId: String,
    version: Number,
    timestamp: Date,
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Usuario'
    }
  }]
});

// Subtotales, descuentos, puntos canjeados, total y comisión de tarjeta (ventas que no son
// Mercado Libre con ajuste manual). Se usa al guardar y, en la edición, antes de validar los pagos.
ventaSchema.methods.recalcularTotales = function() {
    // Calcular subtotal de cada item y aplicar descuentos
    this.items.forEach(item => {
      const itemSubtotal = Math.round((item.quantity * item.unitPrice) * 100) / 100;
      item.subtotal = itemSubtotal;
      
      // Valores por defecto para compatibilidad con ventas antiguas
      item.discountType = item.discountType || 'ninguno';
      item.discountValue = item.discountValue || 0;
      item.discountAmount = item.discountAmount || 0;
      item.subtotalBeforeDiscount = item.subtotalBeforeDiscount || itemSubtotal;
      item.subtotalAfterDiscount = item.subtotalAfterDiscount || itemSubtotal;
      
      // Calcular descuento por item
      if (item.discountType === 'porcentaje') {
        // Validar porcentaje
        const percentage = Math.min(Math.max(item.discountValue || 0, 0), 100);
        item.discountAmount = Math.round((itemSubtotal * (percentage / 100)) * 100) / 100;
      } else if (item.discountType === 'monto') {
        // Validar monto no exceda subtotal
        const discountAmount = Math.min(item.discountValue || 0, itemSubtotal);
        item.discountAmount = Math.round(discountAmount * 100) / 100;
      } else {
        item.discountAmount = 0;
      }
      
      // Actualizar valores de subtotal
      item.subtotalBeforeDiscount = itemSubtotal;
      item.subtotalAfterDiscount = Math.round((itemSubtotal - item.discountAmount) * 100) / 100;
    });
    
    // Calcular subtotal total (suma de subtotalBeforeDiscount)
    this.subtotal = Math.round(this.items.reduce((sum, item) => sum + (item.subtotalBeforeDiscount || 0), 0) * 100) / 100;
    
    // Calcular descuento de empleado si está activo
    console.log('DEBUG employeeDiscountApplied:', this.employeeDiscountApplied);
    console.log('DEBUG employeeDiscountPercentage:', this.employeeDiscountPercentage);
    console.log('DEBUG subtotal:', this.subtotal);
    if (this.employeeDiscountApplied === true) {
      // Validar que sea 20%
      if (this.employeeDiscountPercentage !== 20) {
        this.employeeDiscountPercentage = 20;
      }
      
      // Calcular descuento de empleado (20% del subtotal)
      this.employeeDiscountAmount = Math.round((this.subtotal * 0.20) * 100) / 100;
      
      // totalDiscount es el descuento de empleado
      this.totalDiscount = this.employeeDiscountAmount;
      
      // Eliminar descuentos individuales de items
      this.items.forEach(item => {
        item.discountType = 'ninguno';
        item.discountValue = 0;
        item.discountAmount = 0;
        item.subtotalAfterDiscount = item.subtotalBeforeDiscount;
      });
    } else {
      // No hay descuento de empleado
      this.employeeDiscountPercentage = 0;
      this.employeeDiscountAmount = 0;
      
      // Calcular totalDiscount como suma de descuentos individuales
      this.totalDiscount = Math.round(this.items.reduce((sum, item) => sum + (item.discountAmount || 0), 0) * 100) / 100;
    }
    
    // Puntos canjeados: descuento de $1 por punto, repartido entre los artículos SIN descuento
    // (con descuento de empleado no hay artículos elegibles). Cada línea guarda su parte en
    // descuentoPuntos y su subtotalAfterDiscount la incluye, así la rentabilidad por artículo cuadra.
    const canje = Math.max(0, Math.round(((this.puntos && this.puntos.canjeados) || 0) * 100) / 100);
    const elegibles = this.employeeDiscountApplied === true ? [] : this.items.filter(i => !(i.discountAmount > 0));
    this.items.forEach(i => { i.descuentoPuntos = undefined; });
    if (canje > 0) {
      const base = Math.round(elegibles.reduce((s, i) => s + (i.subtotalAfterDiscount || 0), 0) * 100) / 100;
      if (canje > base + 0.001) {
        const error = new Error(`Los puntos ($${canje.toFixed(2)}) son más de lo que se puede pagar con puntos en esta venta ($${base.toFixed(2)}); no aplican en artículos con descuento`);
        error.httpStatus = 400;
        throw error;
      }
      let restante = Math.round(canje * 100);
      elegibles.forEach((i, idx) => {
        const parte = idx === elegibles.length - 1 ? restante : Math.min(restante, Math.round(canje * 100 * (i.subtotalAfterDiscount || 0) / base));
        restante -= parte;
        i.descuentoPuntos = parte / 100;
        i.subtotalAfterDiscount = Math.round(((i.subtotalAfterDiscount || 0) - parte / 100) * 100) / 100;
      });
    }

    // Calcular total (subtotal - totalDiscount - puntos canjeados)
    this.total = Math.round((this.subtotal - this.totalDiscount - canje) * 100) / 100;
    
    // Calcular comisión de tarjeta basado en payments[]
    if (this.payments && this.payments.length > 0) {
      // Sumar todos los pagos con tarjeta
      const totalCardPayment = this.payments
        .filter(p => p.method === 'tarjeta')
        .reduce((sum, p) => sum + (p.amount || 0), 0);
      
      this.cardCommission = Math.round((totalCardPayment * 0.0406) * 100) / 100;
    } else {
      // Fallback para ventas antiguas sin payments[]
      if (this.paymentMethod === 'tarjeta') {
        this.cardCommission = Math.round((this.total * 0.0406) * 100) / 100;
      } else {
        this.cardCommission = 0;
      }
    }
};

// Calcular totales antes de guardar
// Copia el costo externo vigente de cada servicio (laboratorio, rayos X...) a la línea de la venta.
// Solo para líneas que todavía no lo tienen: las ya registradas conservan el costo de su día.
ventaSchema.pre('save', async function() {
  const sinCosto = (this.items || []).filter(i => i.type === 'servicio' && i.item && (i.costoExterno === undefined || i.costoExterno === null));
  if (sinCosto.length === 0) return;
  const Servicio = require('./Servicio');
  const ids = [...new Set(sinCosto.map(i => String(i.item)))];
  const servicios = await Servicio.find({ _id: { $in: ids } }).select('costoExterno').session(this.$session() || null).lean();
  const costo = new Map(servicios.map(s => [String(s._id), s.costoExterno || 0]));
  sinCosto.forEach(i => { i.costoExterno = costo.get(String(i.item)) || 0; });
});

ventaSchema.pre('save', function(next) {
  // Validar que si es Mercado Libre con ajuste financiero manual, se proporcionen total y netIncome válidos
  const isMercadoLibreManual = this.saleChannel === 'mercado_libre' && this.manualFinancials === true;
  
  if (isMercadoLibreManual) {
    const isTotalValid = this.total !== undefined && this.total !== null && !isNaN(this.total) && typeof this.total === 'number' && isFinite(this.total);
    const isNetIncomeValid = this.netIncome !== undefined && this.netIncome !== null && !isNaN(this.netIncome) && typeof this.netIncome === 'number' && isFinite(this.netIncome);
    
    if (!isTotalValid || !isNetIncomeValid) {
      const error = new Error('Para una venta de Mercado Libre con ajuste financiero manual se requieren total y utilidad neta válidos');
      error.name = 'ValidationError';
      return next(error);
    }
  }
  
  // Solo recalcular si NO es Mercado Libre con ajuste manual
  
  if (!isMercadoLibreManual) {
    try {
      this.recalcularTotales();
    } catch (e) {
      return next(e);
    }
  }

  // Calcular ingreso neto (total - commission - cardCommission)
  // Nota: commission ahora es un campo manual para uso administrativo
  // Mercado Libre con ajuste manual: se respeta el ingreso neto capturado (lo que deposita ML después
  // de su comisión). Antes se sobrescribía aquí con el total y la comisión de ML se perdía.
  if (!isMercadoLibreManual) {
    this.netIncome = Math.round((this.total - (this.commission || 0) - this.cardCommission) * 100) / 100;
  }
  
  next();
});

// Índices para mejorar rendimiento
ventaSchema.index({ mascota: 1 });
ventaSchema.index({ customer: 1 });
ventaSchema.index({ date: -1 });

module.exports = mongoose.model('Venta', ventaSchema);
