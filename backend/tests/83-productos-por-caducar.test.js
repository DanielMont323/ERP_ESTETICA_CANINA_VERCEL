// Productos por caducar en Recordatorios: lotes de compras y caducidad del producto. Solo se calcula.
// Corre solo en 127.0.0.1:27018/erp-jest-test (guardia en tests/setup/env.js y helpers/app.js). Datos inventados.
const h = require('./helpers/app');
const { InventoryLayer } = h.models;
const { porCaducar } = require('../helpers/productosPorCaducar');

let admin, base;
const DIA = 86400000;
const hoy = () => new Date(Date.now() - 7 * 3600000).toISOString().slice(0, 10);
const enDias = (n) => new Date(new Date(`${hoy()}T12:00:00Z`).getTime() + n * DIA).toISOString().slice(0, 10);
const comprar = (p, extra) => h.comprar(admin, { proveedor: base.proveedor, productoId: p._id, quantity: 3, unitCost: 40, ...extra });
const bandeja = () => h.request(h.app).get('/api/recordatorios/bandeja?vista=pendientes').set(h.auth(admin.token));

beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  base = await h.seedBase();
});
afterAll(h.close);

test('lote que caduca dentro de los días de aviso sale en la bandeja; uno lejano no', async () => {
  const cerca = await h.producto({ name: 'Croqueta Cerca' });
  const lejos = await h.producto({ name: 'Croqueta Lejos' });
  expect((await comprar(cerca, { expirationDate: enDias(10) })).status).toBe(201);
  expect((await comprar(lejos, { expirationDate: enDias(90) })).status).toBe(201);
  const res = await bandeja();
  expect(res.status).toBe(200);
  const cad = res.body.data.items.filter(i => i.origen === 'caducidad');
  expect(cad).toHaveLength(1);
  expect(cad[0].titulo).toBe('Por caducar: Croqueta Cerca');
  expect(cad[0].dia).toBe(enDias(10));
  expect(cad[0].producto.piezas).toBe(3);
  expect(cad[0].estado).toBe('pendiente');
});

test('caducado con piezas: sale como caducado; al acabarse las piezas desaparece', async () => {
  const p = await h.producto({ name: 'Lata Vieja' });
  const c = await comprar(p, { expirationDate: enDias(-3) });
  const r1 = await porCaducar();
  expect(r1).toHaveLength(1);
  const item = (await bandeja()).body.data.items.find(i => i.origen === 'caducidad');
  expect(item.titulo).toBe('Caducado: Lata Vieja');
  expect(item.estado).toBe('retrasado');
  await InventoryLayer.updateOne({ purchase: c.body.data._id }, { $set: { remainingQuantity: 0 } });
  expect(await porCaducar()).toHaveLength(0);
});

test('respeta los días de aviso del producto y usa la caducidad del producto si no tiene lotes con fecha', async () => {
  const p = await h.producto({ name: 'Vacuna Aviso Corto', alertDays: 5 });
  await comprar(p, { expirationDate: enDias(10) });
  expect(await porCaducar()).toHaveLength(0);
  const suelto = await h.producto({ name: 'Shampoo Suelto', stock: 4, expirationDate: new Date(`${enDias(7)}T12:00:00Z`) });
  const r = await porCaducar();
  expect(r).toHaveLength(1);
  expect(String(r[0].producto._id)).toBe(String(suelto._id));
  expect(r[0].piezas).toBe(4);
});

test('dos lotes con la misma fecha se juntan en un aviso', async () => {
  const p = await h.producto({ name: 'Premio Doble' });
  await comprar(p, { expirationDate: enDias(4) });
  await comprar(p, { expirationDate: enDias(4), quantity: 2 });
  const r = await porCaducar();
  expect(r).toHaveLength(1);
  expect(r[0].piezas).toBe(5);
});
