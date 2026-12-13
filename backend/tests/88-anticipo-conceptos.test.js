// Anticipo con conceptos: a qué productos/servicios va y cuánto a cada uno (no pueden pasar del monto;
// lo que sobra queda sin asignar, a favor del cliente).
// Datos inventados; BD aislada de Jest.
const h = require('./helpers/app');
const Anticipo = require('../models/Anticipo');
const { Servicio } = h.models;

let admin, empleado, base, prod, bano;

beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  empleado = await h.login('user');
  base = await h.seedBase();
  prod = await h.producto({ name: 'Croqueta Demo 15 kg', price: 650 });
  bano = await Servicio.create({ name: 'Baño completo', price: 300, duration: 60, category: base.categoria._id });
});
afterAll(h.close);

const api = (m, url, token = admin.token) => h.request(h.app)[m](url).set(h.auth(token));
const registrar = (body, token) => api('post', '/api/anticipos', token).send({ cliente: String(base.cliente._id), metodo: 'efectivo', ...body });
const conceptos = (mBano, mCroqueta, cantidad = 1) => [
  { tipo: 'servicio', id: String(bano._id), cantidad: 1, monto: mBano },
  { tipo: 'producto', id: String(prod._id), cantidad, monto: mCroqueta }
];

test('se registra con sus conceptos (nombre del catálogo) y salen en los pendientes del cliente', async () => {
  const r = await registrar({ monto: 500, conceptos: conceptos(300, 200, 2) }, empleado.token);
  expect(r.status).toBe(201);
  expect(r.body.data.conceptos).toEqual([
    { tipo: 'servicio', servicio: String(bano._id), nombre: 'Baño completo', cantidad: 1, monto: 300 },
    { tipo: 'producto', producto: String(prod._id), nombre: 'Croqueta Demo 15 kg', cantidad: 2, monto: 200 }
  ]);
  const p = await api('get', `/api/anticipos/cliente/${base.cliente._id}/pendientes`);
  expect(p.body.data[0].conceptos.map(c => c.nombre)).toEqual(['Baño completo', 'Croqueta Demo 15 kg']);
  const b = await api('get', '/api/anticipos?search=croqueta');
  expect(b.body.data).toHaveLength(1);
});

test('los conceptos pueden sumar menos que el anticipo (el resto queda sin asignar)', async () => {
  const r = await registrar({ monto: 500, conceptos: conceptos(225, 105) });
  expect(r.status).toBe(201);
  expect(r.body.data).toMatchObject({ monto: 500, restante: 500 });
  expect(r.body.data.conceptos.map(c => c.monto)).toEqual([225, 105]);
});

test('si los conceptos pasan del anticipo, se rechaza y no se registra nada', async () => {
  const r = await registrar({ monto: 500, conceptos: conceptos(300, 250) });
  expect(r.status).toBe(400);
  expect(r.body.message).toMatch(/suman \$550\.00 y el anticipo es de \$500\.00; no pueden pasar del anticipo/);
  expect(await Anticipo.countDocuments()).toBe(0);
});

test('concepto inválido (producto inexistente, cantidad 0 o monto 0) se rechaza', async () => {
  const otro = '64b000000000000000000000';
  expect((await registrar({ monto: 100, conceptos: [{ tipo: 'producto', id: otro, monto: 100 }] })).status).toBe(404);
  expect((await registrar({ monto: 100, conceptos: [{ tipo: 'producto', id: String(prod._id), cantidad: 0, monto: 100 }] })).status).toBe(400);
  expect((await registrar({ monto: 100, conceptos: [{ tipo: 'servicio', id: String(bano._id), monto: 0 }] })).status).toBe(400);
  expect(await Anticipo.countDocuments()).toBe(0);
});

test('sin conceptos funciona como antes y no guarda el campo', async () => {
  const r = await registrar({ monto: 200, nota: 'Plaquitas' });
  expect(r.status).toBe(201);
  const doc = await Anticipo.findById(r.body.data._id).lean();
  expect(doc.conceptos).toBeUndefined();
});

test('al editar: se pueden cambiar o quitar los conceptos; si el admin baja el monto no puede quedar debajo de ellos', async () => {
  const a = (await registrar({ monto: 500, conceptos: conceptos(300, 200) })).body.data;
  let r = await api('put', `/api/anticipos/${a._id}`, empleado.token).send({ conceptos: conceptos(250, 150) });
  expect(r.status).toBe(200);
  expect(r.body.data.conceptos.map(c => c.monto)).toEqual([250, 150]);

  r = await api('put', `/api/anticipos/${a._id}`).send({ monto: 350 });
  expect(r.status).toBe(400);
  expect(r.body.message).toMatch(/ajusta los conceptos/);
  expect((await Anticipo.findById(a._id).lean()).monto).toBe(500);

  r = await api('put', `/api/anticipos/${a._id}`).send({ monto: 600 });
  expect(r.status).toBe(200);
  expect(r.body.data.monto).toBe(600);

  r = await api('put', `/api/anticipos/${a._id}`).send({ conceptos: [] });
  expect(r.status).toBe(200);
  expect((await Anticipo.findById(a._id).lean()).conceptos).toBeUndefined();
});

test('al vender, el anticipo con conceptos se aplica igual que antes (descuenta el total)', async () => {
  expect((await h.comprar(admin, { proveedor: base.proveedor, productoId: prod._id, quantity: 5, unitCost: 400 })).status).toBe(201);
  const a = (await registrar({ monto: 500, conceptos: conceptos(300, 200) })).body.data;
  const v = await h.vender(admin.token, [{ type: 'producto', item: String(prod._id), quantity: 1, unitPrice: 650 }], {
    customer: String(base.cliente._id), anticiposAplicar: [a._id], payments: [{ method: 'efectivo', amount: 150 }]
  });
  expect(v.status).toBe(201);
  const doc = await Anticipo.findById(a._id).lean();
  expect(doc).toMatchObject({ usado: 500, estado: 'aplicado' });
  expect(doc.conceptos).toHaveLength(2);
});
