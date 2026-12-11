// Programa de puntos de lealtad. Datos inventados; BD aislada de Jest.
const h = require('./helpers/app');
const MovimientoPuntos = require('../models/MovimientoPuntos');
const puntos = require('../helpers/puntos');

let admin, base, prod, prod2;

// Estas pruebas revisan el funcionamiento (canje, cancelación, edición, ciclos...) con las tasas
// originales x1 / x1.5 / x2. Las tasas vigentes (0.5 / 1 / 1.5 desde 2026-12-11) se prueban en 86-puntos-tasas.
const tasasVigentes = puntos.REGLAS.niveles.map(n => n.multiplicador);
beforeAll(() => {
  const originales = { bronce: 1, plata: 1.5, oro: 2 };
  puntos.REGLAS.niveles.forEach(n => { n.multiplicador = originales[n.nivel]; });
});
afterAll(() => { puntos.REGLAS.niveles.forEach((n, i) => { n.multiplicador = tasasVigentes[i]; }); });

beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  base = await h.seedBase();
  prod = await h.producto({ name: 'Croquetas Puntos' });
  prod2 = await h.producto({ name: 'Shampoo Puntos' });
  expect((await h.comprar(admin, { proveedor: base.proveedor, productoId: prod._id, quantity: 100, unitCost: 10 })).status).toBe(201);
  expect((await h.comprar(admin, { proveedor: base.proveedor, productoId: prod2._id, quantity: 100, unitCost: 10 })).status).toBe(201);
});
afterAll(h.close);

const linea = (unitPrice, quantity = 1, extra = {}) => ({ type: 'producto', item: String(prod._id), quantity, unitPrice, ...extra });
const linea2 = (unitPrice, quantity = 1, extra = {}) => ({ type: 'producto', item: String(prod2._id), quantity, unitPrice, ...extra });
const cliente = () => String(base.cliente._id);
const saldo = async (id = base.cliente._id) => (await h.models.Cliente.findById(id).lean()).puntos?.saldo || 0;
const pagar = (amount) => ({ payments: [{ method: 'efectivo', amount }] });
const editar = (id, body) => h.request(h.app).put(`/api/ventas/${id}`).set(h.auth(admin.token)).send(body);
const cancelar = (id) => h.request(h.app).delete(`/api/ventas/${id}`).set(h.auth(admin.token));
const api = () => h.request(h.app);

async function ponerPin(pin = '1234') {
  const r = await api().put('/api/puntos/config/pin').set(h.auth(admin.token)).send({ pin });
  expect(r.status).toBe(200);
}

test('gana 1 punto por cada $10 (redondeo hacia abajo); sin cliente no gana', async () => {
  const r = await h.vender(admin.token, [linea(95)], { customer: cliente() });
  expect(r.status).toBe(201);
  expect(r.body.data.puntos).toMatchObject({ canjeados: 0, ganados: 9, nivel: 'bronce', multiplicador: 1, saldoDespues: 9 });
  expect(await saldo()).toBe(9);

  const sin = await h.vender(admin.token, [linea(200)]);
  expect(sin.status).toBe(201);
  expect(await MovimientoPuntos.countDocuments({ venta: sin.body.data._id })).toBe(0);
});

test('los artículos con descuento y el descuento de empleado no generan puntos', async () => {
  const r = await h.vender(admin.token, [linea(100), linea2(100, 1, { discountType: 'porcentaje', discountValue: 10 })], { customer: cliente(), ...pagar(190) });
  expect(r.status).toBe(201);
  expect(r.body.data.puntos.ganados).toBe(10);

  const emp = await h.vender(admin.token, [linea(100)], { customer: cliente(), employeeDiscountApplied: true, employeeDiscountPercentage: 20, ...pagar(80) });
  expect(emp.status).toBe(201);
  expect(emp.body.data.puntos.ganados).toBe(0);
});

test('canje: 1 punto = $1, baja el total, lo pagado con puntos no genera puntos y el resto se conserva', async () => {
  await h.vender(admin.token, [linea(3000)], { customer: cliente(), ...pagar(3000) }); // plata: 3000 → 450 pts
  expect(await saldo()).toBe(450);

  const r = await h.vender(admin.token, [linea(200)], { customer: cliente(), puntosCanjear: 200, ...pagar(0) });
  expect(r.status).toBe(201);
  expect(r.body.data.total).toBe(0);
  expect(r.body.data.puntos).toMatchObject({ canjeados: 200, ganados: 0, saldoDespues: 250 });
  expect(r.body.data.items[0].descuentoPuntos).toBe(200);
  expect(await saldo()).toBe(250);
});

test('no se pueden usar más puntos de los que tiene ni en artículos con descuento', async () => {
  await h.vender(admin.token, [linea(100)], { customer: cliente() }); // 10 pts
  const mucho = await h.vender(admin.token, [linea(100)], { customer: cliente(), puntosCanjear: 50, ...pagar(50) });
  expect(mucho.status).toBe(400);
  expect(mucho.body.message).toMatch(/solo tiene 10 puntos/);

  const conDesc = await h.vender(admin.token, [linea(100, 1, { discountType: 'monto', discountValue: 10 })], { customer: cliente(), puntosCanjear: 5, ...pagar(85) });
  expect(conDesc.status).toBe(400);
  expect(conDesc.body.message).toMatch(/no aplican en artículos con descuento/);
  expect(await saldo()).toBe(10);

  const sinCliente = await h.vender(admin.token, [linea(100)], { puntosCanjear: 5, ...pagar(95) });
  expect(sinCliente.status).toBe(400);
});

test('niveles: sube en cuanto rebasa $3,000 (plata x1.5) y $6,000 (oro x2)', async () => {
  const a = await h.vender(admin.token, [linea(2900)], { customer: cliente(), ...pagar(2900) });
  expect(a.body.data.puntos).toMatchObject({ nivel: 'bronce', ganados: 290 });
  const b = await h.vender(admin.token, [linea(100)], { customer: cliente(), ...pagar(100) }); // llega a 3000
  expect(b.body.data.puntos).toMatchObject({ nivel: 'plata', ganados: 15 });
  const c = await h.vender(admin.token, [linea(3100)], { customer: cliente(), ...pagar(3100) }); // 6100
  expect(c.body.data.puntos).toMatchObject({ nivel: 'oro', ganados: 620 });
});

test('cancelar devuelve lo usado y quita lo ganado sin dejar el saldo negativo', async () => {
  const v1 = await h.vender(admin.token, [linea(500)], { customer: cliente(), ...pagar(500) }); // +50
  const v2 = await h.vender(admin.token, [linea(100)], { customer: cliente(), puntosCanjear: 40, ...pagar(60) }); // -40, +6
  expect(await saldo()).toBe(16);

  expect((await cancelar(v2.body.data._id)).status).toBe(200);
  expect(await saldo()).toBe(50); // +40 devueltos, -6

  // Gasta 45 en otra venta y luego cancela la primera (debía quitar 50 y solo hay 5)
  await h.vender(admin.token, [linea(45)], { customer: cliente(), puntosCanjear: 45, ...pagar(0) });
  expect(await saldo()).toBe(5);
  expect((await cancelar(v1.body.data._id)).status).toBe(200);
  expect(await saldo()).toBe(0);
  const mov = await MovimientoPuntos.findOne({ venta: v1.body.data._id, faltante: { $gt: 0 } }).lean();
  expect(mov).toMatchObject({ puntos: -5, faltante: 45 });
});

test('editar la venta recalcula; cambiar de cliente pasa los puntos al nuevo', async () => {
  const otro = await h.models.Cliente.create({ name: 'Otra Ficticia', phone: '3112220000' });
  const v = await h.vender(admin.token, [linea(300)], { customer: cliente(), ...pagar(300) });
  expect(await saldo()).toBe(30);

  const e1 = await editar(v.body.data._id, { items: [linea(500)], payments: [{ method: 'efectivo', amount: 500 }] });
  expect(e1.status).toBe(200);
  expect(await saldo()).toBe(50);

  const e2 = await editar(v.body.data._id, { customer: String(otro._id), mascota: null });
  expect(e2.status).toBe(200);
  expect(await saldo()).toBe(0);
  expect(await saldo(otro._id)).toBe(50);
});

test('editar para usar puntos baja lo que se cobra', async () => {
  await h.vender(admin.token, [linea(1000)], { customer: cliente(), ...pagar(1000) }); // 100
  const v = await h.vender(admin.token, [linea(100)], { customer: cliente(), ...pagar(100) }); // +10 → 110
  const e = await editar(v.body.data._id, { puntosCanjear: 30, payments: [{ method: 'efectivo', amount: 70 }] });
  expect(e.status).toBe(200);
  expect(e.body.data.total).toBe(70);
  expect(e.body.data.puntos).toMatchObject({ canjeados: 30, ganados: 7 });
  expect(await saldo()).toBe(100 + 7 - 30 + 0); // 110 - 30 - 3
});

test('el ciclo termina a los 6 meses: el saldo vuelve a 0 y el nuevo ciclo empieza ese día', async () => {
  const inicio = new Date('2026-01-10T00:00:00Z');
  await h.models.Cliente.updateOne({ _id: base.cliente._id }, { $set: { 'puntos.saldo': 80, 'puntos.cicloInicio': inicio } });
  await MovimientoPuntos.create({ cliente: base.cliente._id, tipo: 'ajuste', puntos: 80, motivo: 'prueba', fecha: inicio });
  const c = await puntos.enTransaccion(null, (s) => puntos.clienteAlDia(base.cliente._id, s, new Date('2026-07-15T12:00:00Z')));
  expect(c.puntos.saldo).toBe(0);
  expect(new Date(c.puntos.cicloInicio).toISOString()).toBe('2026-07-10T00:00:00.000Z');
  expect(await MovimientoPuntos.countDocuments({ cliente: base.cliente._id, tipo: 'reinicio', puntos: -80 })).toBe(1);
});

test('ajuste manual requiere PIN y motivo; no deja saldo negativo', async () => {
  const sinPin = await api().post(`/api/puntos/cliente/${cliente()}/ajuste`).set(h.auth(admin.token)).send({ puntos: 10, motivo: 'Cortesía', pin: '1234' });
  expect(sinPin.status).toBe(400); // aún no hay PIN configurado
  await ponerPin('4321');
  const mal = await api().post(`/api/puntos/cliente/${cliente()}/ajuste`).set(h.auth(admin.token)).send({ puntos: 10, motivo: 'Cortesía', pin: '0000' });
  expect(mal.status).toBe(403);
  const sinMotivo = await api().post(`/api/puntos/cliente/${cliente()}/ajuste`).set(h.auth(admin.token)).send({ puntos: 10, pin: '4321' });
  expect(sinMotivo.status).toBe(400);
  const ok = await api().post(`/api/puntos/cliente/${cliente()}/ajuste`).set(h.auth(admin.token)).send({ puntos: 10, motivo: 'Cortesía', pin: '4321' });
  expect(ok.status).toBe(200);
  expect(ok.body.data.saldo).toBe(10);
  const quitarMucho = await api().post(`/api/puntos/cliente/${cliente()}/ajuste`).set(h.auth(admin.token)).send({ puntos: -20, motivo: 'Error', pin: '4321' });
  expect(quitarMucho.status).toBe(400);

  // Un usuario normal también puede (con PIN), pero no cambiar el PIN
  const emp = await h.login('user');
  const r = await api().post(`/api/puntos/cliente/${cliente()}/redes`).set(h.auth(emp.token)).send({ opcion: 'google_resena_foto', pin: '4321' });
  expect(r.status).toBe(200);
  expect(r.body.data.saldo).toBe(13);
  expect((await api().put('/api/puntos/config/pin').set(h.auth(emp.token)).send({ pin: '1111' })).status).toBe(403);
});

test('referido: 5 puntos a cada uno en la primera compra del nuevo', async () => {
  const resumen = await api().get(`/api/puntos/cliente/${cliente()}`).set(h.auth(admin.token));
  expect(resumen.status).toBe(200);
  const codigo = resumen.body.data.codigoReferido;
  expect(codigo).toMatch(/^[A-Z0-9]{5,7}$/);

  const nuevo = await h.models.Cliente.create({ name: 'Nuevo Ficticio', phone: '3113330000' });
  const asignar = await api().put(`/api/puntos/cliente/${nuevo._id}/referido`).set(h.auth(admin.token)).send({ codigo: codigo.toLowerCase() });
  expect(asignar.status).toBe(200);

  const v = await h.vender(admin.token, [linea(100)], { customer: String(nuevo._id) });
  expect(v.status).toBe(201);
  expect(await saldo(nuevo._id)).toBe(15); // 10 de la compra + 5
  expect(await saldo()).toBe(5);
  // La segunda compra ya no da bono
  await h.vender(admin.token, [linea(100)], { customer: String(nuevo._id) });
  expect(await saldo()).toBe(5);
});

test('referido eligiendo al cliente (sin código) y "¿cómo nos conociste?" al crear', async () => {
  const creado = await api().post('/api/clientes').set(h.auth(admin.token))
    .send({ name: 'Recomendada Ficticia', phone: '3113330001', comoNosConocio: 'Recomendación de un cliente', puntos: { saldo: 999 } });
  expect(creado.status).toBe(201);
  expect(creado.body.data.comoNosConocio).toBe('Recomendación de un cliente');
  expect(creado.body.data.puntos?.saldo).toBeUndefined(); // los puntos no se ponen desde el formulario
  const nuevoId = creado.body.data._id;

  const ruta = `/api/puntos/cliente/${nuevoId}/referido`;
  expect((await api().put(ruta).set(h.auth(admin.token)).send({ recomendadoPor: nuevoId })).status).toBe(400);
  const asignar = await api().put(ruta).set(h.auth(admin.token)).send({ recomendadoPor: cliente() });
  expect(asignar.status).toBe(200);
  expect(asignar.body.data.referidoPor.name).toBe(base.cliente.name);
  expect((await api().put(ruta).set(h.auth(admin.token)).send({ recomendadoPor: cliente() })).status).toBe(400); // ya tiene

  await h.vender(admin.token, [linea(100)], { customer: String(nuevoId) });
  expect(await saldo(nuevoId)).toBe(15);
  expect(await saldo()).toBe(5);

  const editado = await api().put(`/api/clientes/${nuevoId}`).set(h.auth(admin.token)).send({ comoNosConocio: 'Instagram' });
  expect(editado.body.data.comoNosConocio).toBe('Instagram');
});

test('cumpleaños: 10 puntos por mascota, una vez al año, desde que arrancó el programa', async () => {
  await puntos.configuracion(); // inicio del programa = hoy
  const hoy = new Date(Date.now() - 7 * 3600000);
  await h.models.Mascota.updateOne({ _id: base.mascota._id }, { $set: { birthDate: new Date(Date.UTC(2020, hoy.getUTCMonth(), hoy.getUTCDate(), 12)) } });
  await h.models.Mascota.create({ name: 'Segunda', type: 'perro', breed: 'Mestizo', weight: 5, gender: 'hembra', owner: base.cliente._id, birthDate: new Date(Date.UTC(2021, hoy.getUTCMonth(), hoy.getUTCDate(), 12)) });
  expect(await puntos.procesarCumpleanos()).toBe(2);
  expect(await puntos.procesarCumpleanos()).toBe(0);
  expect(await saldo()).toBe(20);
});

test('aviso en recordatorios cuando los puntos están por vencer', async () => {
  const inicio = new Date(Date.now() - 7 * 3600000 - 175 * 86400000); // vence en ~8 días
  await h.models.Cliente.updateOne({ _id: base.cliente._id }, { $set: { 'puntos.saldo': 30, 'puntos.cicloInicio': inicio } });
  const r = await api().get('/api/recordatorios/bandeja').set(h.auth(admin.token));
  expect(r.status).toBe(200);
  const aviso = r.body.data.items.find(i => i.origen === 'puntos');
  expect(aviso).toBeTruthy();
  expect(aviso.titulo).toMatch(/Cliente Prueba \(30 pts\)/);
});

test('reporte: en circulación, usados y ganados', async () => {
  await h.vender(admin.token, [linea(500)], { customer: cliente(), ...pagar(500) });
  await h.vender(admin.token, [linea(100)], { customer: cliente(), puntosCanjear: 20, ...pagar(80) });
  const r = await api().get('/api/puntos/reporte').set(h.auth(admin.token));
  expect(r.status).toBe(200);
  expect(r.body.data.enCirculacion).toMatchObject({ puntos: 38, clientes: 1 });
  expect(r.body.data.periodo).toMatchObject({ ganadosPorCompras: 58, usados: 20 });
});

test('desde Clientes no se pueden cambiar los puntos ni el código', async () => {
  const r = await api().put(`/api/clientes/${cliente()}`).set(h.auth(admin.token)).send({ name: 'Cliente Prueba', phone: '3111111111', puntos: { saldo: 9999 }, codigoReferido: 'TRAMPA' });
  expect(r.status).toBe(200);
  const c = await h.models.Cliente.findById(base.cliente._id).lean();
  expect(c.puntos?.saldo || 0).toBe(0);
  expect(c.codigoReferido).toBeUndefined();
  const nuevo = await api().post('/api/clientes').set(h.auth(admin.token)).send({ name: 'Otro', phone: '3114440000', puntos: { saldo: 500 } });
  expect(nuevo.status).toBe(201);
  expect(nuevo.body.data.puntos?.saldo).toBeUndefined();
});
