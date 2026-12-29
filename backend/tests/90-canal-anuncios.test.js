// Canal de venta "Anuncios": se guarda, se puede poner al editar y sale en los reportes por canal
const h = require('./helpers/app');
const Venta = require('../models/Venta');

let admin, base, p;
beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  base = await h.seedBase();
  p = await h.producto();
  expect((await h.comprar(admin, { proveedor: base.proveedor, productoId: p._id, quantity: 5, unitCost: 50 })).status).toBe(201);
});
afterAll(h.close);

const linea = () => ({ type: 'producto', item: p._id.toString(), quantity: 1, unitPrice: 100 });

test('se registra una venta por anuncios y aparece en el resumen por canal', async () => {
  const r = await h.vender(admin.token, [linea()], { saleChannel: 'anuncios' });
  expect(r.status).toBe(201);
  expect((await Venta.findById(r.body.data._id).lean()).saleChannel).toBe('anuncios');

  const hoy = new Date(Date.now() - 7 * 3600000).toISOString().slice(0, 10);
  const rep = await h.request(h.app).get('/api/reports/sales-summary').query({ startDate: hoy, endDate: hoy }).set(h.auth(admin.token));
  expect(rep.status).toBe(200);
  expect(rep.body.data.salesByChannel).toEqual([expect.objectContaining({ _id: 'anuncios', count: 1, total: 100 })]);
});

test('un canal que no existe se rechaza', async () => {
  const r = await h.vender(admin.token, [linea()], { saleChannel: 'inventado' });
  expect(r.status).toBeGreaterThanOrEqual(400);
  expect(await Venta.countDocuments()).toBe(0);
});
