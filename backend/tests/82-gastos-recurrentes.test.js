// Gastos mensuales y anuales: aviso en Recordatorios hasta que se registra el pago en Costos.
// Corre solo en 127.0.0.1:27018/erp-jest-test (guardia en tests/setup/env.js y helpers/app.js). Datos inventados.
const h = require('./helpers/app');
const Costo = require('../models/Costo');
const { porPagar, ocurrencias } = require('../helpers/gastosRecurrentes');

let admin;
const D = (s) => new Date(`${s}T00:00:00Z`);
// "Ahora" = ese día a las 10:00 en Tepic (17:00 UTC)
const A = (s) => new Date(`${s}T17:00:00Z`);
const costo = (extra) => Costo.create({ description: 'Renta local', type: 'fijo', category: 'renta', amount: 8000, frequency: 'mensual', date: D('2026-11-10'), ...extra });
const bandeja = () => h.request(h.app).get('/api/recordatorios/bandeja?vista=pendientes').set(h.auth(admin.token));

beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
});
afterAll(h.close);

describe('fechas en que toca pagar', () => {
  test('mensual del 31 cae el último día en meses cortos', () => {
    const f = ocurrencias(D('2026-01-31'), 'mensual', D('2026-01-01'), D('2026-04-30')).map(d => d.toISOString().slice(0, 10));
    expect(f).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
  });
  test('anual: el mismo día del año siguiente', () => {
    const f = ocurrencias(D('2026-03-15'), 'anual', D('2026-01-01'), D('2028-12-31')).map(d => d.toISOString().slice(0, 10));
    expect(f).toEqual(['2027-03-15', '2028-03-15']);
  });
});

describe('gastos por pagar', () => {
  test('mensual: avisa 5 días antes, no antes', async () => {
    await costo();
    expect(await porPagar(A('2026-12-04'))).toHaveLength(0);
    const r = await porPagar(A('2026-12-05'));
    expect(r).toHaveLength(1);
    expect(r[0].fecha.toISOString().slice(0, 10)).toBe('2026-12-10');
  });

  test('al registrar el pago del mes el aviso desaparece y el monto nuevo es la referencia', async () => {
    await costo();
    await costo({ date: D('2026-12-09'), amount: 8500 });
    expect(await porPagar(A('2026-12-20'))).toHaveLength(0);
    const ene = await porPagar(A('2027-01-06'));
    expect(ene).toHaveLength(1);
    expect(ene[0].plantilla.amount).toBe(8500);
    expect(ene[0].fecha.toISOString().slice(0, 10)).toBe('2027-01-09');
  });

  test('atrasados: sigue avisando (hasta 2 meses) y la descripción no distingue mayúsculas', async () => {
    await costo();
    const r = await porPagar(A('2027-01-12'));
    expect(r.map(x => x.fecha.toISOString().slice(0, 10))).toEqual(['2026-12-10', '2027-01-10']);
    await Costo.create({ description: '  renta LOCAL ', type: 'fijo', category: 'renta', amount: 8000, frequency: 'mensual', date: D('2026-12-28') });
    // diciembre ya está; la plantilla pasa al 28, así que enero toca el 28
    expect(await porPagar(A('2027-01-12'))).toHaveLength(0);
  });

  test('si el último registro es "único" deja de avisar; inactivos no cuentan', async () => {
    await costo();
    await costo({ date: D('2026-11-20'), frequency: 'único' });
    await costo({ description: 'Internet', category: 'servicios', amount: 500, date: D('2026-11-12'), isActive: false });
    expect(await porPagar(A('2026-12-12'))).toHaveLength(0);
  });

  test('bimestral: avisa cada 2 meses, y al pagar tarde o temprano cuenta desde ese pago', async () => {
    const luz = (date, extra) => costo({ description: 'Luz', category: 'servicios', amount: 1874, date: D(date), ...extra });
    await luz('2026-08-18', { frequency: 'mensual' }); // registro viejo, antes de existir "bimestral"
    const c = await luz('2026-10-18', { frequency: 'bimestral' });
    expect(c.nextDueDate.toISOString().slice(0, 7)).toBe('2026-12');
    expect(await porPagar(A('2026-11-25'))).toHaveLength(0);
    expect(await porPagar(A('2026-12-12'))).toHaveLength(0);
    const dia = async (hoy) => (await porPagar(A(hoy))).map(x => x.fecha.toISOString().slice(0, 10));
    expect(await dia('2026-12-13')).toEqual(['2026-12-18']);
    expect(await dia('2026-12-28')).toEqual(['2026-12-18']);
    await luz('2027-01-03', { frequency: 'bimestral' });
    expect(await dia('2027-02-20')).toEqual([]);
    expect(await dia('2027-03-01')).toEqual(['2027-03-03']);
  });

  test('se puede guardar y cambiar a bimestral desde Costos', async () => {
    const c = await costo({ description: 'Agua' });
    const r = await h.request(h.app).put(`/api/costos/${c._id}`).set(h.auth(admin.token)).send({ frequency: 'bimestral' });
    expect(r.status).toBe(200);
    expect(r.body.data.frequency).toBe('bimestral');
    const nuevo = await h.request(h.app).post('/api/costos').set(h.auth(admin.token)).send({ description: 'Gas', type: 'fijo', category: 'servicios', amount: 1, date: '2026-12-01', frequency: 'bimestral' });
    expect(nuevo.status).toBe(201);
  });

  test('anual: avisa 15 días antes y se quita con un pago cercano', async () => {
    await costo({ description: 'Licencia municipal', category: 'impuestos', amount: 3000, frequency: 'anual', date: D('2026-01-20') });
    expect(await porPagar(A('2027-01-04'))).toHaveLength(0);
    expect(await porPagar(A('2027-01-05'))).toHaveLength(1);
    await costo({ description: 'Licencia municipal', category: 'impuestos', amount: 3200, frequency: 'anual', date: D('2027-01-25') });
    expect(await porPagar(A('2027-01-26'))).toHaveLength(0);
  });

  describe('cancelar avisos', () => {
    const Recordatorio = require('../models/Recordatorio');
    const hoy = () => new Date(Date.now() - 7 * 3600000).toISOString().slice(0, 10);
    const hace = (meses) => { const d = new Date(`${hoy().slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - meses); return d; };
    const cancelar = (body) => h.request(h.app).post('/api/recordatorios/gasto/cancelar').set(h.auth(admin.token)).send(body);
    const gastos = async () => (await bandeja()).body.data.items.filter(i => i.origen === 'gasto');
    // Como la luz real: guardada "mensual" pero se paga cada 2 meses. Toca el día 1.
    const luz = () => costo({ description: 'Luz', category: 'servicios', amount: 1874, date: hace(2), createdAt: hace(2) });

    test('solo este aviso: se quita ese mes, los demás siguen, y no cambia Costos', async () => {
      const c = await luz();
      const antes = await gastos();
      expect(antes.length).toBeGreaterThanOrEqual(2);
      const body = { costoId: String(c._id), dia: antes[0].dia, alcance: 'este', nota: 'Es bimestral' };
      expect((await cancelar(body)).status).toBe(201);
      expect((await gastos()).map(g => g.dia)).toEqual(antes.slice(1).map(g => g.dia));
      expect((await cancelar(body)).status).toBe(409);
      expect(await Costo.countDocuments()).toBe(1);

      const hechos = (await h.request(h.app).get('/api/recordatorios/bandeja?vista=completados').set(h.auth(admin.token))).body.data.items;
      expect(hechos).toHaveLength(1);
      expect(hechos[0]).toMatchObject({ titulo: 'Aviso cancelado: Luz', gastoCancelado: true });
      expect(hechos[0].descripcion).toMatch(/Es bimestral/);

      // Deshacer: borrar la cancelación regresa el aviso
      expect((await h.request(h.app).delete(`/api/recordatorios/${hechos[0].recordatorioId}`).set(h.auth(admin.token))).status).toBe(200);
      expect((await gastos()).map(g => g.dia)).toEqual(antes.map(g => g.dia));
    });

    test('ya no avisar: quita todos los de ese gasto, no los de otros, y regresa al registrar otro pago', async () => {
      const c = await luz();
      await costo({ date: hace(1) });
      const g = (await gastos()).find(x => x.gasto.descripcion === 'Luz');
      expect((await cancelar({ costoId: String(c._id), dia: g.dia, alcance: 'todos' })).status).toBe(201);
      const quedan = await gastos();
      expect(quedan.length).toBeGreaterThan(0);
      expect(quedan.every(x => x.gasto.descripcion === 'Renta local')).toBe(true);

      await Costo.create({ description: 'luz', type: 'fijo', category: 'servicios', amount: 1900, frequency: 'mensual', date: hace(1) });
      expect((await gastos()).some(x => x.gasto.descripcion === 'luz')).toBe(true);
    });

    test('rechaza datos inválidos', async () => {
      const c = await luz();
      expect((await cancelar({ costoId: String(c._id), dia: '2020-01-01', alcance: 'este' })).status).toBe(409);
      expect((await cancelar({ costoId: 'x', dia: hoy(), alcance: 'este' })).status).toBe(409);
      expect((await cancelar({ costoId: String(c._id), dia: hoy() })).status).toBe(400);
      expect(await Recordatorio.countDocuments()).toBe(0);
    });
  });

  test('sale en la bandeja como gasto con los datos para registrarlo', async () => {
    const hoy = new Date(Date.now() - 7 * 3600000).toISOString().slice(0, 10);
    // Un mes antes; si ese mes no tiene el día 29, 30 o 31, su último día
    const base = D(hoy);
    base.setUTCDate(0);
    base.setUTCDate(Math.min(base.getUTCDate(), Number(hoy.slice(8))));
    await costo({ date: base });
    const res = await bandeja();
    expect(res.status).toBe(200);
    const g = res.body.data.items.filter(i => i.origen === 'gasto');
    expect(g).toHaveLength(1);
    expect(g[0].titulo).toBe('Pagar: Renta local');
    expect(g[0].gasto).toMatchObject({ descripcion: 'Renta local', tipo: 'fijo', categoria: 'renta', frecuencia: 'mensual', monto: 8000 });
    expect(['hoy', 'retrasado']).toContain(g[0].estado);
  });
});
