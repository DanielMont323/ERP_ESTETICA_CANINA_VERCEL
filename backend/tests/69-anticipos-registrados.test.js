// Anticipos registrados (colección anticipos): se registran antes de la venta, se aplican al venderle
// al cliente, se liberan al editar o cancelar la venta y cuentan como dinero el día en que se recibieron.
// Datos inventados; BD aislada de Jest.
const h = require('./helpers/app');
const Anticipo = require('../models/Anticipo');

let admin, empleado, base, prod;

beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  empleado = await h.login('user');
  base = await h.seedBase();
  prod = await h.producto({ name: 'Plaquita Demo' });
  expect((await h.comprar(admin, { proveedor: base.proveedor, productoId: prod._id, quantity: 20, unitCost: 50 })).status).toBe(201);
});
afterAll(h.close);

const api = (m, url, token = admin.token) => h.request(h.app)[m](url).set(h.auth(token));
const linea = (quantity = 1, unitPrice = 202) => ({ type: 'producto', item: String(prod._id), quantity, unitPrice });
const registrar = (body, token) => api('post', '/api/anticipos', token).send({ cliente: String(base.cliente._id), metodo: 'efectivo', ...body });
const recargar = async (id) => (await Anticipo.findById(id)).toObject();

test('registrar un anticipo: lo puede hacer un empleado y queda pendiente con su saldo', async () => {
  const r = await registrar({ monto: 200, nota: 'Plaquitas', mascota: String(base.mascota._id) }, empleado.token);
  expect(r.status).toBe(201);
  expect(r.body.data).toMatchObject({ monto: 200, usado: 0, restante: 200, estado: 'pendiente', metodo: 'efectivo', nota: 'Plaquitas' });
  expect(r.body.data.cliente.name).toBe('Cliente Prueba');

  const p = await api('get', `/api/anticipos/cliente/${base.cliente._id}/pendientes`);
  expect(p.body.saldo).toBe(200);
  expect(p.body.data).toHaveLength(1);

  expect((await registrar({ monto: 0 })).status).toBe(400);
  expect((await registrar({ monto: 100, metodo: 'cheque' })).status).toBe(400);
  expect((await api('post', '/api/anticipos').send({ monto: 100, metodo: 'efectivo' })).status).toBe(400);
});

test('al vender se aplica: la venta conserva su total y solo se cobra el resto', async () => {
  const a = (await registrar({ monto: 200 })).body.data;
  const r = await h.vender(admin.token, [linea(2)], {
    customer: String(base.cliente._id),
    anticiposAplicar: [a._id],
    payments: [{ method: 'efectivo', amount: 204 }]
  });
  expect(r.status).toBe(201);
  expect(r.body.data.total).toBe(404);
  expect(r.body.data.anticipo.monto).toBe(200);
  expect(r.body.data.anticipo.aplicados).toHaveLength(1);
  expect(r.body.data.change).toBe(0);

  const doc = await recargar(a._id);
  expect(doc.estado).toBe('aplicado');
  expect(doc.usado).toBe(200);
  expect(doc.aplicaciones).toHaveLength(1);
  // Ya no se puede usar otra vez
  const otra = await h.vender(admin.token, [linea(1)], { customer: String(base.cliente._id), anticiposAplicar: [a._id], payments: [{ method: 'efectivo', amount: 2 }] });
  expect(otra.status).toBe(409);
});

test('si el anticipo es mayor que la venta, lo que sobra queda a favor del cliente', async () => {
  const a = (await registrar({ monto: 500 })).body.data;
  const r = await h.vender(admin.token, [linea(1)], { customer: String(base.cliente._id), anticiposAplicar: [a._id], payments: [{ method: 'efectivo', amount: 0 }] });
  expect(r.status).toBe(201);
  expect(r.body.data.anticipo.monto).toBe(202);
  const doc = await recargar(a._id);
  expect(doc).toMatchObject({ estado: 'pendiente', usado: 202, restante: 298 });
});

test('varios anticipos se usan del más antiguo al más nuevo, junto con lo escrito a mano', async () => {
  const viejo = (await registrar({ monto: 100, fecha: '2026-11-20' })).body.data;
  const nuevo = (await registrar({ monto: 300, fecha: '2026-11-25' })).body.data;
  const r = await h.vender(admin.token, [linea(2)], {
    customer: String(base.cliente._id),
    anticipo: { monto: 50, nota: 'en libreta' },
    anticiposAplicar: [nuevo._id, viejo._id],
    payments: [{ method: 'transferencia', amount: 0 }]
  });
  expect(r.status).toBe(201);
  // 404 = 50 a mano + 100 del viejo + 254 del nuevo
  expect(r.body.data.anticipo.monto).toBe(404);
  expect(r.body.data.anticipo.nota).toBe('en libreta');
  expect((await recargar(viejo._id)).estado).toBe('aplicado');
  expect(await recargar(nuevo._id)).toMatchObject({ estado: 'pendiente', restante: 46 });
});

test('un anticipo de otro cliente o una venta sin cliente se rechazan', async () => {
  const otro = await h.models.Cliente.create({ name: 'Otro Cliente', phone: '3112222222' });
  const a = (await registrar({ monto: 100, cliente: String(otro._id) })).body.data;
  const r = await h.vender(admin.token, [linea(1)], { customer: String(base.cliente._id), anticiposAplicar: [a._id], payments: [{ method: 'efectivo', amount: 102 }] });
  expect(r.status).toBe(409);
  const sin = await h.vender(admin.token, [linea(1)], { anticiposAplicar: [a._id], payments: [{ method: 'efectivo', amount: 102 }] });
  expect(sin.status).toBe(400);
  expect((await recargar(a._id)).usado).toBe(0);
});

test('cancelar la venta regresa el anticipo a favor del cliente', async () => {
  const a = (await registrar({ monto: 200 })).body.data;
  const v = (await h.vender(admin.token, [linea(2)], { customer: String(base.cliente._id), anticiposAplicar: [a._id], payments: [{ method: 'efectivo', amount: 204 }] })).body.data;
  expect((await api('delete', `/api/ventas/${v._id}`)).status).toBe(200);
  expect(await recargar(a._id)).toMatchObject({ estado: 'pendiente', usado: 0, restante: 200, aplicaciones: [] });
});

test('al editar la venta se reajusta el anticipo al total nuevo, o se quita', async () => {
  const a = (await registrar({ monto: 300 })).body.data;
  const v = (await h.vender(admin.token, [linea(2)], { customer: String(base.cliente._id), anticiposAplicar: [a._id], payments: [{ method: 'efectivo', amount: 104 }] })).body.data;
  expect((await recargar(a._id)).usado).toBe(300);

  // Baja a 1 pieza (202): el anticipo cubre todo y sobran 98
  let r = await api('put', `/api/ventas/${v._id}`).send({ items: [linea(1)], payments: [{ method: 'efectivo', amount: 0 }] });
  expect(r.status).toBe(200);
  expect(r.body.data.anticipo.monto).toBe(202);
  expect(await recargar(a._id)).toMatchObject({ usado: 202, restante: 98, estado: 'pendiente' });

  // Se quita el anticipo de la venta
  r = await api('put', `/api/ventas/${v._id}`).send({ anticiposAplicar: [], payments: [{ method: 'efectivo', amount: 202 }] });
  expect(r.status).toBe(200);
  expect(r.body.data.anticipo).toBeUndefined();
  expect(await recargar(a._id)).toMatchObject({ usado: 0, estado: 'pendiente', aplicaciones: [] });
});

test('cancelar un anticipo devuelve lo no usado; solo admin y con motivo', async () => {
  const a = (await registrar({ monto: 500 })).body.data;
  await h.vender(admin.token, [linea(1)], { customer: String(base.cliente._id), anticiposAplicar: [a._id], payments: [{ method: 'efectivo', amount: 0 }] });
  expect((await api('post', `/api/anticipos/${a._id}/cancelar`, empleado.token).send({ motivo: 'x' })).status).toBe(403);
  expect((await api('post', `/api/anticipos/${a._id}/cancelar`).send({})).status).toBe(400);
  const r = await api('post', `/api/anticipos/${a._id}/cancelar`).send({ motivo: 'Se le devolvió' });
  expect(r.status).toBe(200);
  expect(r.body.data.estado).toBe('cancelado');
  expect(r.body.data.cancelacion.montoDevuelto).toBe(298);
  expect((await api('get', `/api/anticipos/cliente/${base.cliente._id}/pendientes`)).body.data).toHaveLength(0);
});

test('editar anticipo: el empleado solo cambia la nota; el monto no baja de lo ya usado', async () => {
  const a = (await registrar({ monto: 300 })).body.data;
  expect((await api('put', `/api/anticipos/${a._id}`, empleado.token).send({ monto: 400 })).status).toBe(403);
  expect((await api('put', `/api/anticipos/${a._id}`, empleado.token).send({ nota: 'Pedido de collar' })).body.data.nota).toBe('Pedido de collar');
  await h.vender(admin.token, [linea(1)], { customer: String(base.cliente._id), anticiposAplicar: [a._id], payments: [{ method: 'efectivo', amount: 0 }] });
  expect((await api('put', `/api/anticipos/${a._id}`).send({ monto: 100 })).status).toBe(400);
  const r = await api('put', `/api/anticipos/${a._id}`).send({ monto: 202 });
  expect(r.body.data.estado).toBe('aplicado');
});

test('reporte por método de pago: el anticipo cuenta el día que se dio y la venta solo el resto', async () => {
  const a = (await registrar({ monto: 200, metodo: 'transferencia', fecha: '2026-11-20' })).body.data;
  await h.vender(admin.token, [linea(2)], {
    customer: String(base.cliente._id), anticiposAplicar: [a._id], date: '2026-11-25',
    payments: [{ method: 'efectivo', amount: 300 }]
  });
  const metodos = async (startDate, endDate) => {
    const r = await api('get', `/api/reports/sales-summary?startDate=${startDate}&endDate=${endDate}`);
    expect(r.status).toBe(200);
    return Object.fromEntries(r.body.data.salesByPaymentMethod.map(m => [m._id, m.total]));
  };
  expect(await metodos('2026-11-20', '2026-11-20')).toEqual({ transferencia: 200 });
  expect(await metodos('2026-11-25', '2026-11-25')).toEqual({ efectivo: 204 });
  expect(await metodos('2026-11-01', '2026-11-30')).toEqual({ transferencia: 200, efectivo: 204 });

  // Lo anotado a mano (sin registro) sigue contando el día de la venta, aparte
  await h.vender(admin.token, [linea(1)], { anticipo: { monto: 100 }, date: '2026-11-26', payments: [{ method: 'efectivo', amount: 102 }] });
  expect(await metodos('2026-11-26', '2026-11-26')).toEqual({ efectivo: 102, 'anticipo anotado': 100 });

  const b = await api('get', '/api/reports/sales-behavior?startDate=2026-11-01&endDate=2026-11-30');
  expect(b.status).toBe(200);
});

test('lista de anticipos con resumen del saldo a favor', async () => {
  await registrar({ monto: 100 });
  const b = (await registrar({ monto: 50 })).body.data;
  await api('post', `/api/anticipos/${b._id}/cancelar`).send({ motivo: 'devuelto' });
  const r = await api('get', '/api/anticipos?estado=pendiente');
  expect(r.body.data).toHaveLength(1);
  expect(r.body.resumen).toEqual({ saldoPendiente: 100, pendientes: 1 });
  const busca = await api('get', '/api/anticipos?search=cliente prueba');
  expect(busca.body.data).toHaveLength(2);
});
