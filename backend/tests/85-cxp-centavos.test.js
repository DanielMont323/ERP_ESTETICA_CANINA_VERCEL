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

// Igual que la cuenta real de Vet Shop: montoBase 251.5086…, ya se pagaron 251.50 y queda 0.0086 (se ve $0.01)
async function cuentaConFraccion() {
  return CuentaPorPagar.create({
    proveedor: base.proveedor._id, compra: new mongoose.Types.ObjectId(),
    hasIVA: true, subtotal: 251.5086206896552, ivaAmount: 40.24137931034483,
    monto: 291.75000000000006, montoBase: 251.5086206896552,
    saldo: 0.008620689655202796, dueDate: new Date('2026-12-04T12:00:00Z'), status: 'pendiente',
    payments: [{ amount: 251.5, paymentMethod: 'efectivo', user: admin.user?._id || new mongoose.Types.ObjectId() }]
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
  expect(d.payments.map(p => p.amount)).toEqual([251.5, 0.01]);
});

test('sigue rechazando pagos mayores al saldo en centavos', async () => {
  const c = await cuentaConFraccion();
  const r = await pagar(c._id, 0.02);
  expect(r.status).toBe(400);
  expect(r.body.message).toMatch(/excede/);
  expect((await CuentaPorPagar.findById(c._id).lean()).status).toBe('pendiente');
});

test('rechaza montos en cero o negativos', async () => {
  const c = await cuentaConFraccion();
  expect((await pagar(c._id, 0)).status).toBe(400);
  expect((await pagar(c._id, -5)).status).toBe(400);
});
