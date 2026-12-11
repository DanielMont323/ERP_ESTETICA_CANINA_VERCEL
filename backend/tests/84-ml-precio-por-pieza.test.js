// Mercado Libre con valores manuales: dos piezas del mismo producto, cada una con su precio
const h = require('./helpers/app');
const Venta = require('../models/Venta');
const { InventoryMovement } = h.models;

let admin, base;
const pieza = (p, unitPrice) => ({
  type: 'producto', item: p._id.toString(), quantity: 1, unitPrice,
  subtotalBeforeDiscount: unitPrice, subtotalAfterDiscount: unitPrice
});

beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  base = await h.seedBase();
});
afterAll(h.close);

test('dos costales iguales con precio distinto: se guardan los dos precios y salen 2 del inventario', async () => {
  const p = await h.producto();
  expect((await h.comprar(admin, { proveedor: base.proveedor, productoId: p._id, quantity: 5, unitCost: 400 })).status).toBe(201);

  const res = await h.request(h.app).post('/api/ventas').set(h.auth(admin.token)).send({
    items: [pieza(p, 650), pieza(p, 599.5)],
    payments: [{ method: 'transferencia', amount: 1249.5 }],
    saleChannel: 'mercado_libre', manualFinancials: true,
    subtotal: 1249.5, total: 1249.5, netIncome: 1050
  });
  expect(res.status).toBe(201);

  const v = await Venta.findById(res.body.data._id).lean();
  expect(v.items.map(i => i.unitPrice)).toEqual([650, 599.5]);
  expect(v.items.map(i => i.subtotalAfterDiscount)).toEqual([650, 599.5]);
  expect(v).toMatchObject({ subtotal: 1249.5, total: 1249.5, netIncome: 1050, manualFinancials: true });

  const s = await h.stockYCapas(p._id);
  expect(s).toMatchObject({ stock: 3, capas: 3 });
  const movs = await InventoryMovement.find({ sale: v._id, type: 'salida' }).lean();
  expect(movs.reduce((t, m) => t + Math.abs(m.quantity), 0)).toBe(2);
});

test('dos renglones del mismo producto no pueden sacar más de lo que hay', async () => {
  const p = await h.producto();
  expect((await h.comprar(admin, { proveedor: base.proveedor, productoId: p._id, quantity: 1, unitCost: 400 })).status).toBe(201);

  const res = await h.request(h.app).post('/api/ventas').set(h.auth(admin.token)).send({
    items: [pieza(p, 650), pieza(p, 600)],
    payments: [{ method: 'transferencia', amount: 1250 }],
    saleChannel: 'mercado_libre', manualFinancials: true,
    subtotal: 1250, total: 1250, netIncome: 1000
  });
  expect(res.status).toBeGreaterThanOrEqual(400);
  expect(await Venta.countDocuments()).toBe(0);
  expect(await h.stockYCapas(p._id)).toMatchObject({ stock: 1, capas: 1 });
});
