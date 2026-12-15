// "Atender" un aviso de caducidad con nota: se guarda como recordatorio completado (campos existentes),
// el aviso deja de salir y queda en Completados con la nota, quién y cuándo. Datos inventados.
const h = require('./helpers/app');
const Recordatorio = require('../models/Recordatorio');
const Producto = require('../models/Producto');
const { hoyTepic } = require('../helpers/recordatoriosBandeja');

let admin;
const diaISO = (delta) => new Date(new Date(`${hoyTepic()}T12:00:00Z`).getTime() + delta * 86400000).toISOString().slice(0, 10);
const bandeja = (vista = 'pendientes') => h.request(h.app).get(`/api/recordatorios/bandeja?vista=${vista}`).set(h.auth(admin.token));
const atender = (body) => h.request(h.app).post('/api/recordatorios/caducidad/atender').set(h.auth(admin.token)).send(body);

beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
});
afterAll(h.close);

test('atender con nota quita el aviso y lo deja en Completados', async () => {
  const p = await h.producto({ name: 'Croqueta Caducada', stock: 3, expirationDate: new Date(`${diaISO(-2)}T12:00:00Z`) });
  const item = (await bandeja()).body.data.items.find(i => i.origen === 'caducidad' && String(i.producto.id) === String(p._id));
  expect(item).toBeTruthy();

  expect((await atender({ productoId: String(p._id), dia: item.dia, nota: '  ' })).status).toBe(400);
  const r = await atender({ productoId: String(p._id), dia: item.dia, nota: 'Se regresó al proveedor' });
  expect(r.status).toBe(201);
  expect((await atender({ productoId: String(p._id), dia: item.dia, nota: 'otra vez' })).status).toBe(409);

  expect((await bandeja()).body.data.items.some(i => i.origen === 'caducidad' && String(i.producto.id) === String(p._id))).toBe(false);
  const hecho = (await bandeja('completados')).body.data.items.find(i => i.caducidadAtendida);
  expect(hecho).toMatchObject({ titulo: 'Caducidad atendida: Croqueta Caducada', descripcion: 'Se regresó al proveedor', estado: 'completado' });
  expect(hecho.completado.nombre).toBeTruthy();

  // No toca inventario
  expect((await Producto.findById(p._id).lean()).stock).toBe(3);
  expect(await Recordatorio.countDocuments()).toBe(1);
});

test('si cambia la fecha de caducidad, el aviso nuevo sí sale', async () => {
  const p = await h.producto({ name: 'Shampoo', stock: 2, expirationDate: new Date(`${diaISO(5)}T12:00:00Z`) });
  expect((await atender({ productoId: String(p._id), dia: diaISO(5), nota: 'Se remató' })).status).toBe(201);
  await Producto.updateOne({ _id: p._id }, { expirationDate: new Date(`${diaISO(10)}T12:00:00Z`) });
  const item = (await bandeja()).body.data.items.find(i => i.origen === 'caducidad' && String(i.producto.id) === String(p._id));
  expect(item.dia).toBe(diaISO(10));
});
