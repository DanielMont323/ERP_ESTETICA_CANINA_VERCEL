// Cuentas por pagar: saldos con fracciones de centavo (costos con IVA incluido)
const mongoose = require('mongoose');
const h = require('./helpers/app');
const CuentaPorPagar = require('../models/CuentaPorPagar');

let admin, base;
beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  base = await h.seedBase();
});
afterAll(h.close);

// Cuenta con costos con IVA incluido: total 291.75 (base 251.5086… + IVA), ya se pagaron 291.7414 y queda 0.0086 (se ve $0.01)
async function cuentaConFraccion() {
  return CuentaPorPagar.create({
    proveedor: base.proveedor._id, compra: new mongoose.Types.ObjectId(),
    hasIVA: true, subtotal: 251.5086206896552, ivaAmount: 40.24137931034483,
    monto: 291.75000000000006, montoBase: 251.5086206896552,
    saldo: 0.008620689655202796, dueDate: new Date('2026-12-04T12:00:00Z'), status: 'pendiente',
    payments: [{ amount: 291.7414, paymentMethod: 'efectivo', user: admin.user?._id || new mongoose.Types.ObjectId() }]
  });
}
const pagar = (id, amount) => h.request(h.app).patch(`/api/cuentas-por-pagar/${id}/pagar`).set(h.auth(admin.token))
  .send({ amount, paymentMethod: 'efectivo', user: String(new mongoose.Types.ObjectId()) });

test('pagar $0.01 de un saldo de $0.0086 (se ve $0.01) liquida la cuenta', async () => {
  const c = await cuentaConFraccion();
  const r = await pagar(c._id, 0.01);
  expect(r.status).toBe(200);
  const d = await CuentaPorPagar.findById(c._id).lean();
  expect(d.status).toBe('pagado');
  expect(d.saldo).toBe(0);
  expect(d.payments.map(p => p.amount)).toEqual([291.7414, 0.01]);
});

test('sigue rechazando pagos mayores al saldo en centavos', async () => {
  const c = await cuentaConFraccion();
  const r = await pagar(c._id, 0.02);
  expect(r.status).toBe(400);
  expect(r.body.message).toMatch(/excede/);
  expect((await CuentaPorPagar.findById(c._id).lean()).status).toBe('pendiente');
});

test('filtro de cuentas con IVA y sin IVA', async () => {
  await cuentaConFraccion();
  await CuentaPorPagar.create({ proveedor: base.proveedor._id, compra: new mongoose.Types.ObjectId(), subtotal: 100, monto: 100, montoBase: 100, saldo: 100, dueDate: new Date('2026-12-04T12:00:00Z') });
  const listar = async (q) => (await h.request(h.app).get(`/api/cuentas-por-pagar${q}`).set(h.auth(admin.token))).body;
  const con = await listar('?iva=con');
  expect(con.data.map(c => c.hasIVA)).toEqual([true]);
  expect(con.pagination.total).toBe(1);
  expect((await listar('?iva=sin')).data.map(c => c.montoBase)).toEqual([100]);
  expect((await listar('')).data).toHaveLength(2);
});

test('rechaza montos en cero o negativos', async () => {
  const c = await cuentaConFraccion();
  expect((await pagar(c._id, 0)).status).toBe(400);
  expect((await pagar(c._id, -5)).status).toBe(400);
});

// Cuenta con IVA como la de Invett (compra 243922): base 766.57 + IVA 122.65, pronto pago 5% (38.33) hasta el 17/dic
async function cuentaConIVA(deadline) {
  return CuentaPorPagar.create({
    proveedor: base.proveedor._id, compra: new mongoose.Types.ObjectId(),
    hasIVA: true, ivaRate: 0.16, subtotal: 766.57, ivaAmount: 122.65, monto: 850.8927, montoBase: 766.57,
    descuentoDisponible: 38.3285, discountDeadline: deadline, saldo: 850.8927,
    dueDate: deadline, status: 'pendiente'
  });
}
const calendario = (dias) => { const d = new Date(Date.now() - 7 * 3600000); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + dias, 12)); };

test('cuenta con IVA: con pronto pago vigente se paga el total con IVA menos el descuento', async () => {
  const c = await cuentaConIVA(calendario(0)); // vence hoy: el descuento vale todo el día
  const r = await pagar(c._id, 850.89);
  expect(r.status).toBe(200);
  const d = await CuentaPorPagar.findById(c._id).lean();
  expect(d.status).toBe('pagado');
  expect(d.saldo).toBe(0);
  expect(Math.round(d.monto * 100) / 100).toBe(850.89); // total con IVA menos descuento (antes quedaba 728.24)
  const lista = await h.request(h.app).get('/api/cuentas-por-pagar').set(h.auth(admin.token));
  const x = lista.body.data.find(a => String(a._id) === String(c._id));
  expect(x.saldoExigible).toBe(0);
});

test('cuenta con IVA: sin descuento vigente se debe base + IVA y no deja pagar de más', async () => {
  const c = await cuentaConIVA(calendario(-1)); // el descuento venció ayer
  expect((await pagar(c._id, 889.23)).status).toBe(400);
  const r = await pagar(c._id, 889.22);
  expect(r.status).toBe(200);
  expect((await CuentaPorPagar.findById(c._id).lean()).status).toBe('pagado');
});

test('la lista manda lo que se debe hoy (importeExigible y saldoExigible con IVA)', async () => {
  const c = await cuentaConIVA(calendario(0));
  const r = await h.request(h.app).get('/api/cuentas-por-pagar').set(h.auth(admin.token));
  const x = r.body.data.find(a => String(a._id) === String(c._id));
  expect(x.importeExigible).toBe(850.89);
  expect(x.saldoExigible).toBe(850.89);
  expect(x.discountInfo.available).toBe(true);
});
