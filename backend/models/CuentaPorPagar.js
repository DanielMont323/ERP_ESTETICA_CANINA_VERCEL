const mongoose = require('mongoose');
const { getCurrentDateGMT7 } = require('../helpers/timezone');

const cuentaPorPagarSchema = new mongoose.Schema({
  proveedor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Proveedor',
    required: true
  },
  compra: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Compra',
    required: true
  },
  receiptNumber: {
    type: String,
    trim: true
  },
  hasIVA: {
    type: Boolean,
    default: false
  },
  ivaRate: {
    type: Number,
    default: 0.16,
    min: 0,
    max: 1
  },
  subtotal: {
    type: Number,
    required: false,
    min: 0
  },
  ivaAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  monto: {
    type: Number,
    required: true,
    min: 0
  },
  montoBase: {
    type: Number,
    required: true,
    min: 0
  },
  descuentoDisponible: {
    type: Number,
    default: 0,
    min: 0
  },
  discountDeadline: {
    type: Date
  },
  descuentoAplicado: {
    type: Boolean,
    default: false
  },
  ahorroRealizado: {
    type: Number,
    default: 0,
    min: 0
  },
  saldo: {
    type: Number,
    required: true,
    min: 0
  },
  dueDate: {
    type: Date,
    required: true
  },
  status: {
    type: String,
    enum: ['pendiente', 'pagado', 'vencido', 'cancelada'],
    default: 'pendiente'
  },
  payments: [{
    amount: {
      type: Number,
      required: true,
      min: 0
    },
    date: {
      type: Date,
      default: getCurrentDateGMT7
    },
    paymentMethod: {
      type: String,
      enum: ['efectivo', 'transferencia', 'tarjeta'],
      required: true
    },
    notes: {
      type: String,
      trim: true
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Usuario',
      required: true
    }
  }],
  notes: {
    type: String,
    trim: true
  },
  createdAt: {
    type: Date,
    default: getCurrentDateGMT7
  }
});

// Pre-save hook para calcular IVA automáticamente
cuentaPorPagarSchema.pre('save', function(next) {
  const isNew = this.isNew;
  
  // Si es una actualización y ya tiene monto establecido, no recalcular
  if (!isNew && this.monto > 0) {
    return next();
  }
  
  // Si el monto ya está establecido (no es 0 ni undefined), respetarlo
  // Esto permite que el backend establezca el monto con descuento aplicado
  if (this.monto && this.monto > 0) {
    // Solo asegurar que montoBase esté establecido
    if (!this.montoBase || this.montoBase === 0) {
      this.montoBase = this.subtotal || this.monto;
    }
    return next();
  }
  
  // Calcular IVA si aplica (solo si monto no está establecido)
  if (this.hasIVA) {
    // Usar subtotal o montoBase como fallback para cuentas antiguas
    const baseAmount = this.subtotal || this.montoBase;
    if (baseAmount) {
      this.ivaAmount = Math.round((baseAmount * this.ivaRate) * 100) / 100;
      this.monto = Math.round((baseAmount + this.ivaAmount) * 100) / 100;
    }
  } else {
    this.ivaAmount = 0;
    // Usar subtotal o montoBase como fallback, PERO SOLO si monto no está establecido
    if (!this.monto || this.monto === 0) {
      const baseAmount = this.subtotal || this.montoBase;
      if (baseAmount) {
        this.monto = baseAmount;
      }
    }
  }
  
  // Si montoBase no está establecido, usar el subtotal o monto
  if (!this.montoBase || this.montoBase === 0) {
    this.montoBase = this.subtotal || this.monto;
  }
  
  next();
});

// Actualizar estado a vencido si pasa la fecha
cuentaPorPagarSchema.methods.checkDueDate = function() {
  if (this.status === 'pendiente' && new Date() > this.dueDate) {
    this.status = 'vencido';
    return this.save();
  }
  return Promise.resolve(this);
};

// El descuento por pronto pago vale todo el día límite (hora de Tepic).
// discountDeadline se guarda como fecha de calendario (mediodía UTC); antes se comparaba
// contra esa hora exacta y el descuento se perdía a las 5 am del último día.
const finDiaLimiteTepic = (fecha) => {
  const d = new Date(fecha);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) + 7 * 3600000 - 1);
};

cuentaPorPagarSchema.methods.descuentoVigente = function(fecha = new Date()) {
  return !!(this.discountDeadline &&
    fecha <= finDiaLimiteTepic(this.discountDeadline) &&
    this.descuentoDisponible > 0 &&
    !this.descuentoAplicado);
};

// Lo que se le debe al proveedor en total: base + IVA (antes se tomaba solo la base sin IVA,
// y en cuentas con IVA no dejaba pagar el total). Con descuento vigente se le resta.
cuentaPorPagarSchema.methods.importeExigible = function(fecha = new Date()) {
  const base = this.montoBase || this.monto || 0;
  const iva = this.hasIVA ? (this.ivaAmount || 0) : 0;
  const total = base + iva;
  // El descuento cuenta si sigue vigente o si ya se aplicó en un pago dentro del plazo
  const conDescuento = this.descuentoVigente(fecha) || (this.descuentoAplicado && this.descuentoDisponible > 0);
  return conDescuento ? total - this.descuentoDisponible : total;
};

// Saldo que se puede pagar hoy (importe exigible menos lo ya pagado)
cuentaPorPagarSchema.methods.saldoExigible = function(fecha = new Date()) {
  if (this.status === 'pagado' || this.status === 'cancelada') return 0;
  const pagosAnteriores = (this.payments || []).reduce((sum, pago) => sum + (pago.amount || 0), 0);
  return Math.max(0, this.importeExigible(fecha) - pagosAnteriores);
};

// Registrar pago
cuentaPorPagarSchema.methods.addPayment = function(amount, paymentMethod, user, notes) {
  const currentDate = new Date();
  const discountAvailable = this.descuentoVigente(currentDate);

  // Saldo actual basado en el importe exigible (con IVA, y con descuento si sigue vigente)
  let saldoActual = this.saldoExigible(currentDate);
  
  // Validar que el pago no exceda el saldo
  // En centavos: el saldo puede traer fracciones (ej. 0.0086 por costos con IVA incluido)
  // que en pantalla se ven como $0.01
  if (Math.round(amount * 100) > Math.round(saldoActual * 100)) {
    throw new Error(`El pago excede el saldo pendiente. Saldo: ${saldoActual.toFixed(2)}, Pago: ${amount}`);
  }

  // Calcular nuevo saldo (lo que quede por debajo de medio centavo cuenta como pagado)
  let nuevoSaldo = saldoActual - amount;
  if (nuevoSaldo < 0.005) nuevoSaldo = 0;
  
  // Si el descuento está disponible y es el primer pago, marcarlo como aplicado
  if (discountAvailable && !this.descuentoAplicado) {
    this.descuentoAplicado = true;
    this.ahorroRealizado = this.descuentoDisponible;
  }
  
  // Actualizar saldo
  this.saldo = nuevoSaldo;
  
  // Actualizar monto total si se aplicó descuento
  if (this.descuentoAplicado) {
    this.monto = this.importeExigible(currentDate);
  }
  
  // Registrar el pago
  this.payments.push({
    amount: amount,
    originalAmount: amount,
    discountAmount: discountAvailable ? this.descuentoDisponible : 0,
    paymentMethod,
    notes,
    user
  });
  
  // Actualizar estado si el saldo es 0
  if (this.saldo <= 0) {
    this.status = 'pagado';
    this.saldo = 0;
  }
  
  return this.save();
};

// Verificar si el descuento sigue disponible
cuentaPorPagarSchema.methods.checkDiscountAvailability = function() {
  if (!this.discountDeadline || this.descuentoAplicado) {
    return {
      available: false,
      reason: this.descuentoAplicado ? 'Ya aplicado' : 'Sin descuento'
    };
  }

  const currentDate = new Date();
  const finDia = finDiaLimiteTepic(this.discountDeadline);
  const available = currentDate <= finDia;
  const daysRemaining = Math.ceil((finDia - currentDate) / (1000 * 60 * 60 * 24)) - 1;

  return {
    available,
    daysRemaining: Math.max(0, daysRemaining),
    discountAmount: this.descuentoDisponible,
    finalAmount: this.importeExigible(currentDate)
  };
};

// Recordatorios de pago ligados a esta cuenta (campo Recordatorio.cuentaPorPagar):
// - al quedar pagada o cancelada, sus recordatorios pendientes se completan solos;
// - si se reactiva, se reabren SOLO los que se completaron automáticamente por esta cuenta.
// Todos los caminos de pago (abono, pago masivo, cambio de estado, cancelación, edición de compra)
// terminan en cuenta.save(), por eso basta este gancho.
cuentaPorPagarSchema.post('save', async function(doc) {
  const Recordatorio = require('./Recordatorio');
  const session = doc.$session() || undefined;
  const liquidada = doc.status === 'pagado' || doc.status === 'cancelada';
  if (liquidada) {
    await Recordatorio.updateMany(
      { cuentaPorPagar: doc._id, status: 'pendiente' },
      { $set: {
        status: 'completado',
        completedAt: new Date(),
        completadoPor: { motivo: doc.status === 'pagado' ? 'cuenta_pagada' : 'cuenta_cancelada' }
      } },
      { session }
    );
  } else if (doc.saldo > 0) {
    await Recordatorio.updateMany(
      { cuentaPorPagar: doc._id, status: 'completado', 'completadoPor.motivo': { $in: ['cuenta_pagada', 'cuenta_cancelada'] } },
      { $set: { status: 'pendiente' }, $unset: { completedAt: 1, completadoPor: 1 } },
      { session }
    );
  }
});

module.exports = mongoose.model('CuentaPorPagar', cuentaPorPagarSchema);
