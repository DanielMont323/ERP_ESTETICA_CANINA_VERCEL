// Búsqueda de Ajuste de inventario: /api/productos/search?flexible=true (SKU completo o parcial, nombre y proveedor)
const h = require('./helpers/app');
const { Proveedor } = h.models;

let admin, base;
beforeEach(async () => {
  await h.resetAislado();
  admin = await h.login('admin');
  base = await h.seedBase();
});
afterAll(h.close);

const buscar = (params) => h.request(h.app).get('/api/productos/search').query(params).set(h.auth(admin.token));
const nombres = async (params) => {
  const r = await buscar({ flexible: true, ...params });
  expect(r.status).toBe(200);
  return r.body.data.map(p => p.name).sort();
};

test('encuentra por SKU completo, parcial, sin importar mayúsculas ni espacios, y por nombre', async () => {
  await h.producto({ name: 'Nexgard Verde', sku: '7730997410959' });
  await h.producto({ name: 'Nexgard Morada', sku: '7730997410942' });
  await h.producto({ name: 'Traje (chico)', sku: 'BañoMacho01' });
  expect(await nombres({ q: '7730997410959' })).toEqual(['Nexgard Verde']);
  expect(await nombres({ q: ' 7730997410959 ' })).toEqual(['Nexgard Verde']);
  expect(await nombres({ q: '77309974' })).toEqual(['Nexgard Morada', 'Nexgard Verde']);
  expect(await nombres({ q: '0942' })).toEqual(['Nexgard Morada']);
  expect(await nombres({ q: 'bañomacho01' })).toEqual(['Traje (chico)']);
  expect(await nombres({ q: 'nexgard' })).toEqual(['Nexgard Morada', 'Nexgard Verde']);
  expect(await nombres({ q: '(chico' })).toEqual(['Traje (chico)']);
  expect(await nombres({ q: '9999999999999' })).toEqual([]);
});

test('SKU exacto gana aunque sea parte de otro', async () => {
  await h.producto({ name: 'Corto', sku: '001' });
  await h.producto({ name: 'Largo', sku: '7500010000' });
  expect(await nombres({ q: '001' })).toEqual(['Corto']);
});

test('acepta el cero inicial que agregan o quitan los lectores (UPC / EAN)', async () => {
  await h.producto({ name: 'Doce', sku: '734448060998' });
  await h.producto({ name: 'Trece', sku: '0681307436220' });
  expect(await nombres({ q: '0734448060998' })).toEqual(['Doce']);
  expect(await nombres({ q: '681307436220' })).toEqual(['Trece']);
});

test('filtra por proveedor, con y sin texto', async () => {
  const otro = await Proveedor.create({ name: 'Otro', contact: 'X', phone: '3119999999', creditDays: 0 });
  await h.producto({ name: 'Croqueta A', sku: '1111111111111', supplier: base.proveedor._id });
  await h.producto({ name: 'Croqueta B', sku: '2222222222222', supplier: otro._id });
  await h.producto({ name: 'Archivada', sku: '3333333333333', supplier: otro._id, isDeleted: true });
  expect(await nombres({ supplier: String(otro._id) })).toEqual(['Croqueta B']);
  expect(await nombres({ q: 'croqueta', supplier: String(otro._id) })).toEqual(['Croqueta B']);
  expect(await nombres({ q: '1111111111111', supplier: String(otro._id) })).toEqual([]);
  expect((await buscar({ flexible: true, supplier: 'x' })).status).toBe(400);
  expect((await buscar({ flexible: true })).status).toBe(400);
});

test('la búsqueda normal (Ventas y Compras) no cambia: SKU parcial no encuentra', async () => {
  await h.producto({ name: 'Nexgard Verde', sku: '7730997410959' });
  expect((await buscar({ q: '7730997410959' })).body.data).toHaveLength(1);
  expect((await buscar({ q: '77309974' })).body.data).toHaveLength(0);
});
