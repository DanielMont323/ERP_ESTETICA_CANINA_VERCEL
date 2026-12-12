// Mismo producto en una sola compra con dos caducidades distintas (dos renglones = dos lotes).
const h = require('./helpers/app');
const { InventoryLayer, Producto } = h.models;

let admin, base;
beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  base = await h.seedBase();
});
afterAll(h.close);

const dia = d => d && new Date(d).toISOString().slice(0, 10);
const renglon = (p, quantity, expirationDate) => ({ product: p._id, quantity, unitCost: 40, hasTax: false, taxRate: 0.16, costIncludesTax: false, expirationDate });
const comprarRenglones = items => h.request(h.app).post('/api/compras').set(h.auth(admin.token)).send({
  proveedor: base.proveedor._id, type: 'contado', paymentMethod: 'efectivo', user: admin.userId, items
});

test('cada renglón queda como su propio lote con su caducidad; el producto muestra la más próxima', async () => {
  const p = await h.producto();
  const c = await comprarRenglones([renglon(p, 1, '2027-06-30'), renglon(p, 2, '2027-03-31')]);
  expect(c.status).toBe(201);
  expect(c.body.data.items.map(i => dia(i.expirationDate))).toEqual(['2027-06-30', '2027-03-31']);

  const capas = await InventoryLayer.find({ purchase: c.body.data._id, isActive: true }).sort({ compraItemIndex: 1 }).lean();
  expect(capas.map(l => [l.remainingQuantity, dia(l.expirationDate)])).toEqual([[1, '2027-06-30'], [2, '2027-03-31']]);

  const prod = await Producto.findById(p._id).lean();
  expect(prod.stock).toBe(3);
  expect(dia(prod.expirationDate)).toBe('2027-03-31');
});

test('editar una compra con dos lotes del mismo producto cambia solo la caducidad del renglón editado', async () => {
  const p = await h.producto();
  const c = await comprarRenglones([renglon(p, 1, '2027-06-30'), renglon(p, 2, '2027-03-31')]);
  const items = c.body.data.items.map(i => ({ ...i, product: i.product._id || i.product }));
  items[1] = { ...items[1], expirationDate: '2027-04-15' };
  const r = await h.request(h.app).put(`/api/compras/${c.body.data._id}`).set(h.auth(admin.token)).send({ items });
  expect(r.status).toBe(200);
  const capas = await InventoryLayer.find({ purchase: c.body.data._id, isActive: true }).sort({ compraItemIndex: 1 }).lean();
  expect(capas.map(l => [l.remainingQuantity, dia(l.expirationDate)])).toEqual([[1, '2027-06-30'], [2, '2027-04-15']]);
  expect((await Producto.findById(p._id).lean()).stock).toBe(3);
});
