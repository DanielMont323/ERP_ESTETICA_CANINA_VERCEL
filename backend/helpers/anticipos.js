// Anticipos registrados (colección anticipos): aplicarlos a una venta, liberarlos al editar o
// cancelar la venta, y sumar el dinero que entró por anticipos en un periodo.
const mongoose = require('mongoose');
const Anticipo = require('../models/Anticipo');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const errorHttp = (status, message) => Object.assign(new Error(message), { httpStatus: status });
const usuarioDe = (user) => (user ? { id: user._id, nombre: user.name } : undefined);

// Estado según lo usado (un anticipo cancelado se queda cancelado)
const estadoDe = (a) => (a.cancelacion ? 'cancelado' : (r2(a.usado) >= r2(a.monto) - 0.001 ? 'aplicado' : 'pendiente'));

// Lista de ids que manda la pantalla -> ids únicos válidos. undefined = no se envió.
function leerIds(valor) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return [];
  if (!Array.isArray(valor)) throw errorHttp(400, 'Los anticipos a aplicar deben ser una lista');
  const ids = [...new Set(valor.map(String))];
  if (ids.some(id => !mongoose.Types.ObjectId.isValid(id))) throw errorHttp(400, 'Anticipo inválido');
  return ids;
}

const sumaAplicados = (venta) => r2((venta.anticipo?.aplicados || []).reduce((s, a) => s + (a.monto || 0), 0));

// Parte del anticipo de la venta que se escribió a mano (no viene de un anticipo registrado)
function parteManual(venta) {
  if (!venta.anticipo) return null;
  const monto = r2((venta.anticipo.monto || 0) - sumaAplicados(venta));
  if (monto <= 0) return null;
  return venta.anticipo.nota ? { monto, nota: venta.anticipo.nota } : { monto };
}

// Junta lo escrito a mano y los anticipos aplicados en venta.anticipo
function armarAnticipoVenta(manual, aplicados) {
  const montoAplicado = r2((aplicados || []).reduce((s, a) => s + a.monto, 0));
  const monto = r2((manual?.monto || 0) + montoAplicado);
  if (monto <= 0) return undefined;
  return {
    monto,
    ...(manual?.nota && { nota: manual.nota }),
    ...(aplicados && aplicados.length > 0 && { aplicados })
  };
}

// Aplica a la venta los anticipos indicados (del más antiguo al más nuevo) hasta cubrir
// lo que falta: total - lo escrito a mano. Lo que sobre queda a favor del cliente.
// estricto: si un anticipo no está disponible (otro cliente, cancelado, ya usado) se rechaza;
// sin estricto se ignora (al re-aplicar en una edición).
async function aplicarEnVenta(venta, ids, { session, montoManual = 0, estricto = true } = {}) {
  if (!ids || ids.length === 0) return [];
  if (!venta.customer && !estricto) return [];
  if (!venta.customer) throw errorHttp(400, 'Para aplicar un anticipo la venta necesita un cliente');
  const cliente = venta.customer._id || venta.customer;
  const anticipos = await Anticipo.find({ _id: { $in: ids }, cliente, estado: 'pendiente' })
    .sort({ fecha: 1, _id: 1 }).session(session || null);
  if (estricto && anticipos.length !== ids.length) {
    throw errorHttp(409, 'Uno de los anticipos ya no está disponible (se usó, se canceló o es de otro cliente). Vuelve a elegir el cliente.');
  }
  let falta = r2((venta.total || 0) - montoManual);
  const aplicados = [];
  for (const a of anticipos) {
    if (falta <= 0) break;
    const usa = r2(Math.min(a.restante, falta));
    if (usa <= 0) continue;
    a.usado = r2(a.usado + usa);
    a.aplicaciones.push({ venta: venta._id, monto: usa, fecha: venta.date || new Date() });
    a.estado = estadoDe(a);
    await a.save({ session });
    aplicados.push({ anticipo: a._id, monto: usa, metodo: a.metodo, fecha: a.fecha });
    falta = r2(falta - usa);
  }
  return aplicados;
}

// Quita de los anticipos lo que usó esta venta (al editarla o cancelarla): vuelve a quedar a favor
async function liberarDeVenta(ventaId, aplicados, { session } = {}) {
  for (const ap of aplicados || []) {
    const a = await Anticipo.findById(ap.anticipo).session(session || null);
    if (!a) continue;
    const suyas = a.aplicaciones.filter(x => String(x.venta) === String(ventaId));
    if (suyas.length === 0) continue;
    a.aplicaciones = a.aplicaciones.filter(x => String(x.venta) !== String(ventaId));
    a.usado = r2(Math.max(0, a.usado - suyas.reduce((s, x) => s + x.monto, 0)));
    a.estado = estadoDe(a);
    await a.save({ session });
  }
}

// Dinero que entró (o salió, por devoluciones) por anticipos en el rango, por método de pago:
// [{ _id: metodo, total, count }]. El anticipo cuenta el día en que se recibió.
async function dineroPorMetodo(rango) {
  const enRango = (campo) => (rango ? { [campo]: { $gte: rango.start, $lte: rango.end } } : {});
  const [recibidos, devueltos] = await Promise.all([
    Anticipo.aggregate([
      { $match: enRango('fecha') },
      { $group: { _id: '$metodo', total: { $sum: '$monto' }, count: { $sum: 1 } } }
    ]),
    Anticipo.aggregate([
      { $match: { 'cancelacion.montoDevuelto': { $gt: 0 }, ...enRango('cancelacion.fecha') } },
      { $group: { _id: '$metodo', total: { $sum: '$cancelacion.montoDevuelto' } } }
    ])
  ]);
  const porMetodo = new Map();
  for (const r of recibidos) porMetodo.set(r._id, { _id: r._id, total: r.total, count: r.count });
  for (const d of devueltos) {
    const m = porMetodo.get(d._id) || { _id: d._id, total: 0, count: 0 };
    m.total = r2(m.total - d.total);
    porMetodo.set(d._id, m);
  }
  return [...porMetodo.values()];
}

// Suma a la lista de ventas por método de pago lo que entró por anticipos
function sumarAMetodos(lista, extra) {
  const res = lista.map(x => ({ ...x }));
  for (const e of extra) {
    const m = res.find(x => x._id === e._id);
    if (m) { m.total = r2(m.total + e.total); m.count += e.count; } else res.push({ ...e, total: r2(e.total) });
  }
  return res.filter(x => Math.abs(x.total) > 0.001 || x.count > 0);
}

module.exports = {
  r2, errorHttp, usuarioDe, estadoDe, leerIds, sumaAplicados, parteManual, armarAnticipoVenta,
  aplicarEnVenta, liberarDeVenta, dineroPorMetodo, sumarAMetodos
};
