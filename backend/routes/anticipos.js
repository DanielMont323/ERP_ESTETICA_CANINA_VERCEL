// Anticipos de clientes: registrar, consultar, corregir y cancelar (devolver lo no usado).
// Se aplican a una venta desde POST/PUT /api/ventas (anticiposAplicar).
const express = require('express');
const mongoose = require('mongoose');
const Anticipo = require('../models/Anticipo');
const Cliente = require('../models/Cliente');
const Mascota = require('../models/Mascota');
const Producto = require('../models/Producto');
const Servicio = require('../models/Servicio');
const { requireAdmin } = require('../middleware/auth');
const { getCurrentDateGMT7, parseCalendarDate } = require('../helpers/timezone');
const { r2, usuarioDe, estadoDe } = require('../helpers/anticipos');

const router = express.Router();
const POBLAR = [
  { path: 'cliente', select: 'name phone' },
  { path: 'mascota', select: 'name breed' },
  { path: 'aplicaciones.venta', select: 'date total status' }
];

const fallo = (res, e, msg) => {
  if (e.httpStatus) return res.status(e.httpStatus).json({ success: false, message: e.message });
  if (e.name === 'ValidationError') {
    return res.status(400).json({ success: false, message: Object.values(e.errors).map(x => x.message).join(', ') });
  }
  console.error(e);
  return res.status(500).json({ success: false, message: msg });
};
const err = (status, message) => Object.assign(new Error(message), { httpStatus: status });

// Fecha del anticipo: 'YYYY-MM-DD' (fecha de calendario) o ahora en Tepic
function leerFecha(fecha) {
  if (!fecha) return getCurrentDateGMT7();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) throw err(400, 'Fecha inválida');
  const hoy = getCurrentDateGMT7().toISOString().slice(0, 10);
  return String(fecha) === hoy ? getCurrentDateGMT7() : parseCalendarDate(String(fecha));
}

function leerMonto(monto) {
  const m = r2(monto);
  if (!Number.isFinite(Number(monto)) || m <= 0) throw err(400, 'El monto del anticipo debe ser mayor que 0');
  return m;
}

// Conceptos del anticipo: [{ tipo: 'producto'|'servicio', id, cantidad, monto }].
// El nombre se toma del catálogo. Si hay conceptos, deben sumar exactamente el monto.
async function leerConceptos(conceptos, monto) {
  if (conceptos === undefined || conceptos === null) return undefined;
  if (!Array.isArray(conceptos)) throw err(400, 'Los conceptos del anticipo son inválidos');
  if (conceptos.length === 0) return undefined;
  if (conceptos.length > 50) throw err(400, 'Demasiados conceptos en el anticipo');
  const salida = [];
  for (const c of conceptos) {
    const tipo = c?.tipo;
    if (!['producto', 'servicio'].includes(tipo)) throw err(400, 'Cada concepto debe ser un producto o un servicio');
    const id = c.id || c[tipo]?._id || c[tipo];
    if (!id || !mongoose.Types.ObjectId.isValid(String(id))) throw err(400, `Elige el ${tipo} del concepto`);
    const doc = await (tipo === 'producto' ? Producto : Servicio).findById(id).select('name');
    if (!doc) throw err(404, `${tipo === 'producto' ? 'Producto' : 'Servicio'} del concepto no encontrado`);
    const cantidad = Number(c.cantidad ?? 1);
    if (!Number.isInteger(cantidad) || cantidad < 1) throw err(400, `La cantidad de "${doc.name}" debe ser un número entero mayor que 0`);
    const m = r2(c.monto);
    if (!Number.isFinite(Number(c.monto)) || m <= 0) throw err(400, `Escribe cuánto del anticipo va a "${doc.name}"`);
    salida.push({ tipo, [tipo]: doc._id, nombre: doc.name, cantidad, monto: m });
  }
  const suma = r2(salida.reduce((s, c) => s + c.monto, 0));
  if (Math.round(suma * 100) > Math.round(r2(monto) * 100)) {
    throw err(400, `Los conceptos suman $${suma.toFixed(2)} y el anticipo es de $${r2(monto).toFixed(2)}; no pueden pasar del anticipo`);
  }
  return salida;
}

async function validarMascota(mascota, cliente) {
  if (!mascota) return undefined;
  if (!mongoose.Types.ObjectId.isValid(mascota)) throw err(400, 'Mascota inválida');
  const m = await Mascota.findById(mascota).select('owner');
  if (!m || String(m.owner) !== String(cliente)) throw err(400, 'La mascota no pertenece al cliente');
  return mascota;
}

// GET /api/anticipos?estado=pendiente|aplicado|cancelado&cliente=&search=&page=&limit=
router.get('/', async (req, res) => {
  try {
    const { estado, cliente, search } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const query = {};
    if (estado && Anticipo.ESTADOS.includes(estado)) query.estado = estado;
    if (cliente && mongoose.Types.ObjectId.isValid(cliente)) query.cliente = cliente;
    if (search && String(search).trim()) {
      const texto = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const clientes = await Cliente.find({ $or: [{ name: { $regex: texto, $options: 'i' } }, { phone: { $regex: texto } }] }).select('_id').limit(500);
      query.$or = [{ cliente: { $in: clientes.map(c => c._id) } }, { nota: { $regex: texto, $options: 'i' } }, { 'conceptos.nombre': { $regex: texto, $options: 'i' } }];
    }
    const [items, total, porCobrar] = await Promise.all([
      Anticipo.find(query).sort({ fecha: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate(POBLAR),
      Anticipo.countDocuments(query),
      // Dinero a favor de clientes (anticipos con saldo sin usar)
      Anticipo.aggregate([
        { $match: { estado: 'pendiente' } },
        { $group: { _id: null, saldo: { $sum: { $subtract: ['$monto', '$usado'] } }, count: { $sum: 1 } } }
      ])
    ]);
    res.json({
      success: true,
      data: items,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      resumen: { saldoPendiente: r2(porCobrar[0]?.saldo || 0), pendientes: porCobrar[0]?.count || 0 }
    });
  } catch (e) {
    fallo(res, e, 'Error al obtener anticipos');
  }
});

// GET /api/anticipos/cliente/:id/pendientes — para el aviso al vender
router.get('/cliente/:id/pendientes', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) throw err(400, 'Cliente inválido');
    const items = await Anticipo.find({ cliente: req.params.id, estado: 'pendiente' })
      .sort({ fecha: 1, _id: 1 }).populate('mascota', 'name');
    res.json({ success: true, data: items, saldo: r2(items.reduce((s, a) => s + a.restante, 0)) });
  } catch (e) {
    fallo(res, e, 'Error al obtener anticipos del cliente');
  }
});

router.get('/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) throw err(400, 'Anticipo inválido');
    const a = await Anticipo.findById(req.params.id).populate(POBLAR);
    if (!a) throw err(404, 'Anticipo no encontrado');
    res.json({ success: true, data: a });
  } catch (e) {
    fallo(res, e, 'Error al obtener anticipo');
  }
});

// POST /api/anticipos { cliente, mascota?, monto, metodo, fecha?, nota? }
router.post('/', async (req, res) => {
  try {
    const { cliente, mascota, monto, metodo, fecha, nota, conceptos } = req.body;
    if (!cliente || !mongoose.Types.ObjectId.isValid(cliente)) throw err(400, 'Elige el cliente que dio el anticipo');
    if (!(await Cliente.exists({ _id: cliente }))) throw err(404, 'Cliente no encontrado');
    if (!Anticipo.METODOS.includes(metodo)) throw err(400, 'Método de pago inválido. Debe ser: efectivo, tarjeta o transferencia');
    const montoOk = leerMonto(monto);
    const a = await Anticipo.create({
      cliente,
      mascota: await validarMascota(mascota, cliente),
      monto: montoOk,
      conceptos: await leerConceptos(conceptos, montoOk),
      metodo,
      fecha: leerFecha(fecha),
      nota: nota ? String(nota).trim() : undefined,
      usuario: usuarioDe(req.user)
    });
    await a.populate(POBLAR);
    res.status(201).json({ success: true, data: a });
  } catch (e) {
    fallo(res, e, 'Error al registrar anticipo');
  }
});

// PUT /api/anticipos/:id — nota y mascota (cualquiera); monto, método y fecha (solo admin)
router.put('/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) throw err(400, 'Anticipo inválido');
    const a = await Anticipo.findById(req.params.id);
    if (!a) throw err(404, 'Anticipo no encontrado');
    if (a.estado === 'cancelado') throw err(409, 'El anticipo está cancelado; ya no se puede editar');
    const { monto, metodo, fecha, nota, mascota, conceptos } = req.body;
    const sensibles = [monto, metodo, fecha].some(v => v !== undefined);
    if (sensibles && req.user.role !== 'admin') throw err(403, 'Solo un administrador puede cambiar el monto, el método o la fecha');
    if (monto !== undefined) {
      const m = leerMonto(monto);
      if (m < r2(a.usado) - 0.001) throw err(400, `Ya se usaron $${r2(a.usado).toFixed(2)} de este anticipo en ventas; el monto no puede ser menor`);
      a.monto = m;
    }
    if (metodo !== undefined) {
      if (!Anticipo.METODOS.includes(metodo)) throw err(400, 'Método de pago inválido');
      a.metodo = metodo;
    }
    if (fecha !== undefined) a.fecha = leerFecha(fecha);
    if (nota !== undefined) a.nota = String(nota || '').trim() || undefined;
    if (mascota !== undefined) a.mascota = await validarMascota(mascota || undefined, a.cliente);
    // Conceptos: se reemplazan si se envían ([] los quita). Si baja el monto, los que ya tenía no pueden pasarse de él.
    if (conceptos !== undefined) {
      a.conceptos = await leerConceptos(conceptos, a.monto);
    } else if (a.conceptos?.length) {
      const suma = r2(a.conceptos.reduce((s, c) => s + c.monto, 0));
      if (Math.round(suma * 100) > Math.round(r2(a.monto) * 100)) {
        throw err(400, `Los conceptos suman $${suma.toFixed(2)} y el anticipo ahora es de $${r2(a.monto).toFixed(2)}; ajusta los conceptos`);
      }
    }
    a.estado = estadoDe(a);
    await a.save();
    await a.populate(POBLAR);
    res.json({ success: true, data: a });
  } catch (e) {
    fallo(res, e, 'Error al editar anticipo');
  }
});

// POST /api/anticipos/:id/cancelar { motivo } — solo admin. Se le devuelve al cliente lo que no
// se ha usado; lo ya aplicado en ventas se queda en esas ventas.
router.post('/:id/cancelar', requireAdmin, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) throw err(400, 'Anticipo inválido');
    const motivo = String(req.body.motivo || '').trim();
    if (!motivo) throw err(400, 'Escribe el motivo de la cancelación (por ejemplo: se le devolvió el dinero)');
    const a = await Anticipo.findById(req.params.id);
    if (!a) throw err(404, 'Anticipo no encontrado');
    if (a.estado === 'cancelado') throw err(409, 'El anticipo ya está cancelado');
    if (a.restante <= 0) throw err(409, 'Este anticipo ya se usó completo en ventas; para regresarlo cancela la venta');
    a.cancelacion = { fecha: getCurrentDateGMT7(), motivo, montoDevuelto: a.restante, usuario: usuarioDe(req.user) };
    a.estado = 'cancelado';
    await a.save();
    await a.populate(POBLAR);
    res.json({ success: true, data: a });
  } catch (e) {
    fallo(res, e, 'Error al cancelar anticipo');
  }
});

module.exports = router;
