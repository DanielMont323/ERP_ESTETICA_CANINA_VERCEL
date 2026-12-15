// "Notificar cliente" por WhatsApp: registra el aviso y reagenda el recordatorio a hoy + 7 días
// (entrada en el historial "reagendado"); la próxima dosis del carnet no se toca. Datos inventados.
const h = require('./helpers/app');
const CarnetVacunacion = require('../models/CarnetVacunacion');
const { hoyTepic, NOTA_AVISO_WHATSAPP } = require('../helpers/recordatoriosBandeja');

let admin, base;
const DIA = 86400000;
const dia = (delta) => new Date(new Date(`${hoyTepic()}T12:00:00Z`).getTime() + delta * DIA);
const diaISO = (delta) => dia(delta).toISOString().slice(0, 10);
const bandeja = () => h.request(h.app).get('/api/recordatorios/bandeja?vista=pendientes').set(h.auth(admin.token));
const avisar = (aplicaciones) =>
  h.request(h.app).post('/api/recordatorios/carnet/avisar-whatsapp').set(h.auth(admin.token)).send({ aplicaciones });

beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  base = await h.seedBase();
});
afterAll(h.close);

const carnet = (vacunas) => CarnetVacunacion.create({
  mascota: base.mascota._id, nombreMascota: 'Firulais', especie: 'perro', raza: 'Mestizo',
  propietario: base.cliente._id, nombrePropietario: 'Cliente Prueba', vacunas
});

test('avisar reagenda a 1 semana, registra el aviso y no toca la próxima dosis', async () => {
  const c = await carnet([
    { vacuna: 'Rabia', nombre: 'Rabia', tipo: 'vacuna', fecha: dia(-300), proximaDosis: dia(1) },
    { vacuna: 'Desp', nombre: 'Desp', tipo: 'desparasitante', fecha: dia(-60), proximaDosis: dia(1) }
  ]);
  const aps = c.vacunas.map(a => ({ carnetId: String(c._id), aplicacionId: String(a._id) }));
  const r = await avisar(aps);
  expect(r.status).toBe(200);
  expect(r.body.data.avisados).toHaveLength(2);

  const items = (await bandeja()).body.data.items.filter(i => String(i.carnetId) === String(c._id));
  expect(items).toHaveLength(2);
  for (const it of items) {
    expect(it.dia).toBe(diaISO(7));
    expect(it.fechaOriginal.slice(0, 10)).toBe(diaISO(1));
    expect(it.avisosWhatsapp).toMatchObject({ veces: 1 });
    expect(it.duenoNotificado).toBeTruthy();
  }

  // Segundo aviso (no confirmó): se cuenta y vuelve a correr la semana; duenoNotificado conserva el primero
  const primero = (await CarnetVacunacion.findById(c._id).lean()).vacunas[0].duenoNotificado.fecha.toISOString();
  expect((await avisar([aps[0]])).status).toBe(200);
  const db = (await CarnetVacunacion.findById(c._id).lean()).vacunas[0];
  expect(db.proximaDosis.toISOString()).toBe(dia(1).toISOString());
  expect(db.reagendado).toHaveLength(2);
  expect(db.reagendado.every(x => x.nota === NOTA_AVISO_WHATSAPP)).toBe(true);
  expect(db.duenoNotificado.fecha.toISOString()).toBe(primero);
  const it = (await bandeja()).body.data.items.find(i => i.aplicacionId === String(db._id));
  expect(it.avisosWhatsapp.veces).toBe(2);
});

test('no reagenda recordatorios ya completados y valida los datos', async () => {
  const c = await carnet([{ vacuna: 'Rabia', nombre: 'Rabia', fecha: dia(-300), proximaDosis: dia(-2) }]);
  const ap = c.vacunas[0];
  expect((await avisar([])).status).toBe(400);
  expect((await avisar([{ carnetId: 'x', aplicacionId: 'y' }])).status).toBe(400);
  expect((await h.request(h.app).patch(`/api/recordatorios/carnet/${c._id}/${ap._id}/atender`).set(h.auth(admin.token))).status).toBe(200);
  expect((await avisar([{ carnetId: String(c._id), aplicacionId: String(ap._id) }])).status).toBe(409);
  const db = (await CarnetVacunacion.findById(c._id).lean()).vacunas[0];
  expect(db.reagendado || []).toHaveLength(0);
});
