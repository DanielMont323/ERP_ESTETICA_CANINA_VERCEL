// Tasas vigentes de puntos (2026-12-11): por cada $10 → bronce 0.5, plata 1, oro 1.5. Redondeo hacia abajo.
const h = require('./helpers/app');
const Venta = require('../models/Venta');

let admin, base, prod;
beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  base = await h.seedBase();
  prod = await h.producto({ name: 'Croquetas Tasas' });
  expect((await h.comprar(admin, { proveedor: base.proveedor, productoId: prod._id, quantity: 100, unitCost: 10 })).status).toBe(201);
});
afterAll(h.close);

const linea = (unitPrice) => ({ type: 'producto', item: String(prod._id), quantity: 1, unitPrice });
const vender = (monto) => h.vender(admin.token, [linea(monto)], { customer: String(base.cliente._id), payments: [{ method: 'efectivo', amount: monto }] });

test('bronce 0.5, plata 1 y oro 1.5 puntos por cada $10', async () => {
  const a = await vender(95); // 9.5 × 0.5 = 4.75 → 4
  expect(a.body.data.puntos).toMatchObject({ nivel: 'bronce', multiplicador: 0.5, ganados: 4 });
  const b = await vender(2905); // llega a $3,000 → plata: 290.5 × 1 = 290
  expect(b.body.data.puntos).toMatchObject({ nivel: 'plata', multiplicador: 1, ganados: 290 });
  const c = await vender(3100); // $6,100 → oro: 310 × 1.5 = 465
  expect(c.body.data.puntos).toMatchObject({ nivel: 'oro', multiplicador: 1.5, ganados: 465 });
});

test('una venta hecha con la tasa anterior conserva sus puntos al editarla', async () => {
  const v = await vender(500);
  expect(v.body.data.puntos.ganados).toBe(25);
  // Simula una venta registrada antes del cambio (bronce x1 → 50 puntos)
  await Venta.updateOne({ _id: v.body.data._id }, { $set: { 'puntos.multiplicador': 1, 'puntos.ganados': 50 } });
  const e = await h.request(h.app).put(`/api/ventas/${v.body.data._id}`).set(h.auth(admin.token))
    .send({ notes: 'solo cambio la nota' });
  expect(e.status).toBe(200);
  const d = await Venta.findById(v.body.data._id).lean();
  expect(d.puntos).toMatchObject({ multiplicador: 1, ganados: 50 });
});
