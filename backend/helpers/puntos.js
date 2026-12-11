/**
 * Programa de puntos de lealtad (reglas acordadas con el cliente el 2026-11-28).
 *
 * - Puntos por cada $10 pagados con dinero (cualquier método) según el nivel, redondeado hacia abajo, en artículos
 *   SIN descuento. No dan puntos: lo pagado con puntos, artículos con descuento, ventas con descuento
 *   de empleado, ventas sin cliente ni Mercado Libre con ajuste manual.
 * - 1 punto = $1. Sin mínimo. Solo en artículos sin descuento. Lo que no se usa se conserva.
 * - Ciclo de 6 meses por cliente: empieza el día de su primer punto; al terminar, el saldo vuelve a 0
 *   y el siguiente ciclo empieza ese mismo día.
 * - Niveles según lo consumido en el ciclo (sube en cuanto lo rebasa, incluida la compra que lo rebasa):
 *   puntos por cada $10: bronce 0.5, plata 1 (desde $3,000), oro 1.5 (más de $6,000).
 *   (Cambiado el 2026-12-11; antes 1, 1.5 y 2. Cada venta guarda su multiplicador: las anteriores no cambian.)
 * - Bonos: cumpleaños de cada mascota (10), referido (5 a cada uno en la primera compra del nuevo),
 *   publicaciones y reseñas en redes (1 a 3).
 * - Ajustes manuales: motivo y PIN de 4 dígitos. El saldo nunca queda negativo.
 *
 * Fechas: "reloj de Tepic guardado como UTC" (igual que las ventas).
 * Cada cambio de saldo es un MovimientoPuntos; Cliente.puntos.saldo es su suma. Los movimientos se
 * escriben en transacción junto con el $inc del saldo: dos operaciones simultáneas sobre el mismo
 * cliente chocan (WriteConflict) y una se aborta, así no se gastan dos veces los mismos puntos.
 */
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Cliente = require('../models/Cliente');
const Venta = require('../models/Venta');
const Mascota = require('../models/Mascota');
const MovimientoPuntos = require('../models/MovimientoPuntos');
const ConfiguracionPuntos = require('../models/ConfiguracionPuntos');
const { getCurrentDateGMT7 } = require('./timezone');

const REGLAS = {
  pesosPorPunto: 10,
  valorPunto: 1,
  mesesCiclo: 6,
  // De mayor a menor: el primero que se cumple
  niveles: [
    { nivel: 'oro', multiplicador: 1.5, cumple: (c) => c > 6000, desde: 6000.01 },
    { nivel: 'plata', multiplicador: 1, cumple: (c) => c >= 3000, desde: 3000 },
    { nivel: 'bronce', multiplicador: 0.5, cumple: () => true, desde: 0 }
  ],
  bonoCumpleanos: 10,
  bonoReferido: 5,
  diasAvisoVencimiento: 15,
  redes: {
    instagram: { puntos: 1, nombre: 'Instagram (historia o publicación)' },
    tiktok: { puntos: 1, nombre: 'TikTok (video o mención)' },
    facebook_publicacion: { puntos: 1, nombre: 'Facebook: historia o publicación' },
    facebook_calificacion: { puntos: 1, nombre: 'Facebook: solo calificación' },
    facebook_resena: { puntos: 2, nombre: 'Facebook: reseña escrita' },
    facebook_resena_foto: { puntos: 3, nombre: 'Facebook: reseña + foto' },
    google_calificacion: { puntos: 1, nombre: 'Google: solo calificación' },
    google_resena: { puntos: 2, nombre: 'Google: reseña' },
    google_resena_foto: { puntos: 3, nombre: 'Google: reseña + foto' }
  }
};

const errorHttp = (status, message) => Object.assign(new Error(message), { httpStatus: status });
const r2 = (n) => Math.round((n || 0) * 100) / 100;

// Suma meses en el calendario (31 ago + 6 meses = 28/29 feb)
function sumarMeses(fecha, meses) {
  const d = new Date(fecha);
  const dia = d.getUTCDate();
  const r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + meses, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const ultimo = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(dia, ultimo));
  return r;
}
const finCiclo = (inicio) => sumarMeses(inicio, REGLAS.mesesCiclo);

function nivelPara(consumo) {
  const n = REGLAS.niveles.find(x => x.cumple(consumo));
  return { nivel: n.nivel, multiplicador: n.multiplicador };
}

function siguienteNivel(consumo) {
  const orden = [...REGLAS.niveles].reverse(); // bronce, plata, oro
  const actual = nivelPara(consumo).nivel;
  const idx = orden.findIndex(n => n.nivel === actual);
  const sig = orden[idx + 1];
  return sig ? { nivel: sig.nivel, faltan: r2(Math.max(0, sig.desde - consumo)) } : null;
}

// Ejecuta fn(session) en una transacción propia (si no viene una de fuera)
async function enTransaccion(session, fn) {
  if (session) return fn(session);
  const s = await mongoose.startSession();
  try {
    let resultado;
    await s.withTransaction(async () => { resultado = await fn(s); });
    return resultado;
  } finally {
    s.endSession();
  }
}

const usuarioDe = (u) => (u ? { id: u._id, nombre: u.name } : undefined);

/**
 * Registra un movimiento y actualiza el saldo del cliente (dentro de la sesión).
 * Si el cliente aún no tiene ciclo y recibe puntos, su ciclo empieza hoy.
 * @returns {number} saldo después del movimiento
 */
async function registrar(cliente, mov, session) {
  const saldoAntes = cliente.puntos?.saldo || 0;
  const saldoDespues = r2(saldoAntes + mov.puntos);
  const fecha = mov.fecha || getCurrentDateGMT7();
  const set = {};
  // El ciclo cuenta por días: empieza a las 00:00 del día del primer punto
  if (!cliente.puntos?.cicloInicio && mov.puntos > 0) set['puntos.cicloInicio'] = new Date(new Date(fecha).toISOString().slice(0, 10) + 'T00:00:00.000Z');
  await MovimientoPuntos.create([{ ...mov, cliente: cliente._id, saldoDespues, fecha }], { session });
  // updateOne (sin validar el documento completo): clientes antiguos pueden tener datos que ya no
  // pasan las validaciones actuales y no se deben tocar.
  await Cliente.updateOne(
    { _id: cliente._id },
    { $inc: { 'puntos.saldo': mov.puntos }, ...(Object.keys(set).length && { $set: set }) },
    { session }
  );
  cliente.puntos = { ...(cliente.puntos || {}), saldo: saldoDespues, ...(set['puntos.cicloInicio'] && { cicloInicio: set['puntos.cicloInicio'] }) };
  return saldoDespues;
}

/**
 * Carga el cliente y, si su ciclo ya terminó, deja el saldo en 0 (movimiento "reinicio") y avanza el
 * ciclo: el siguiente empieza el mismo día en que terminó el anterior.
 */
async function clienteAlDia(clienteId, session, ahora = getCurrentDateGMT7()) {
  const cliente = await Cliente.findById(clienteId).select('name phone isActive puntos codigoReferido referidoPor').session(session).lean();
  if (!cliente) throw errorHttp(404, 'Cliente no encontrado');
  let inicio = cliente.puntos?.cicloInicio;
  if (!inicio) return cliente;
  let movido = false;
  while (ahora >= finCiclo(inicio)) {
    const fin = finCiclo(inicio);
    const saldo = cliente.puntos?.saldo || 0;
    if (saldo !== 0) {
      await registrar(cliente, { tipo: 'reinicio', puntos: -saldo, fecha: fin, motivo: 'Fin del ciclo de 6 meses: el saldo vuelve a 0' }, session);
    }
    inicio = fin;
    movido = true;
  }
  if (movido) {
    await Cliente.updateOne({ _id: cliente._id }, { $set: { 'puntos.cicloInicio': inicio } }, { session });
    cliente.puntos = { ...(cliente.puntos || {}), cicloInicio: inicio };
  }
  return cliente;
}

// Lo consumido por el cliente en su ciclo actual (ventas completadas), sin contar la venta indicada
async function consumoEnCiclo(cliente, session, excluirVenta) {
  const inicio = cliente.puntos?.cicloInicio;
  if (!inicio) return 0;
  const match = {
    customer: new mongoose.Types.ObjectId(String(cliente._id)),
    status: 'completada',
    date: { $gte: new Date(inicio), $lt: finCiclo(inicio) },
    ...(excluirVenta && { _id: { $ne: new mongoose.Types.ObjectId(String(excluirVenta)) } })
  };
  const [r] = await Venta.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: "$total" } } }]).session(session || null);
  return r2(r?.total || 0);
}

// Lo que se puede pagar con puntos en la venta: artículos sin descuento (y sin descuento de empleado)
function montoElegible(venta) {
  if (venta.employeeDiscountApplied === true) return 0;
  return r2((venta.items || []).filter(i => !(i.discountAmount > 0))
    .reduce((s, i) => s + (i.subtotalAfterDiscount || 0) + (i.descuentoPuntos || 0), 0));
}

// Puntos que genera la venta: lo pagado con dinero en artículos sin descuento
function puntosQueGenera(venta, multiplicador) {
  if (venta.saleChannel === 'mercado_libre' && venta.manualFinancials === true) return 0;
  const base = r2(montoElegible(venta) - (venta.puntos?.canjeados || 0));
  if (base <= 0) return 0;
  return Math.floor((base / REGLAS.pesosPorPunto) * multiplicador + 1e-9);
}

// Lee y valida los puntos a canjear que manda la pantalla
function leerCanje(valor) {
  if (valor === undefined || valor === null || valor === '') return 0;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 0) throw errorHttp(400, 'Los puntos a usar deben ser un número entero positivo');
  return n;
}

/**
 * Deja los movimientos de puntos de una venta como deben quedar según su estado actual
 * (crear, editar o cancelar). Es idempotente: compara con lo ya registrado y solo escribe la diferencia.
 * Debe llamarse dentro de la transacción de la venta, después de guardarla.
 * @returns {object|undefined} lo guardado en venta.puntos
 */
async function sincronizarVenta(venta, { session, usuario, nueva = false, ahora = getCurrentDateGMT7() } = {}) {
  const activa = venta.status === 'completada';
  const clienteVenta = venta.customer ? String(venta.customer._id || venta.customer) : null;
  const canjeados = venta.puntos?.canjeados || 0;

  if (!clienteVenta && canjeados > 0) throw errorHttp(400, 'Para usar puntos la venta necesita un cliente');
  if (!activa && nueva) return venta.puntos;

  const previos = await MovimientoPuntos.find({ venta: venta._id }).session(session).lean();
  const porCliente = new Map();
  const acumular = (id) => {
    if (!porCliente.has(id)) porCliente.set(id, { canje: 0, ganado: 0 });
    return porCliente.get(id);
  };
  previos.forEach(m => {
    const a = acumular(String(m.cliente));
    if (m.tipo === 'canje') a.canje += m.puntos;
    if (m.tipo === 'ganado') a.ganado += m.puntos - (m.faltante || 0);
  });
  if (clienteVenta && activa) acumular(clienteVenta);

  const ref = { venta: venta._id, usuario: usuarioDe(usuario) };
  let resultado = venta.puntos ? { ...(venta.puntos.toObject ? venta.puntos.toObject() : venta.puntos) } : {};

  // Primero los clientes que dejan de estar en la venta (o la venta cancelada): se les devuelve el canje y
  // se les quita lo ganado. Al final el cliente actual, para que use su saldo ya corregido.
  const ids = [...porCliente.keys()].sort((a, b) => (a === clienteVenta && activa ? 1 : 0) - (b === clienteVenta && activa ? 1 : 0));
  for (const id of ids) {
    const prev = porCliente.get(id);
    const esActual = activa && id === clienteVenta;
    const cliente = await clienteAlDia(id, session, ahora);

    // 1. Canje (negativo): devolver o cobrar la diferencia
    const canjeObjetivo = esActual ? -canjeados : 0;
    const deltaCanje = r2(canjeObjetivo - prev.canje);
    if (deltaCanje < 0) {
      const saldo = cliente.puntos?.saldo || 0;
      if (-deltaCanje > saldo + 1e-9) {
        throw errorHttp(400, `El cliente solo tiene ${saldo} puntos; no alcanzan para usar ${canjeados}`);
      }
      await registrar(cliente, { ...ref, tipo: 'canje', puntos: deltaCanje, motivo: nueva ? 'Puntos usados en la venta' : 'Puntos usados (venta editada)' }, session);
    } else if (deltaCanje > 0) {
      await registrar(cliente, { ...ref, tipo: 'canje', puntos: deltaCanje, motivo: activa ? 'Se devuelven puntos usados (venta editada)' : 'Se devuelven puntos usados (venta cancelada)' }, session);
    }

    // 2. Nivel y puntos ganados
    let ganadosObjetivo = 0;
    if (esActual) {
      const mismoCliente = prev.ganado !== 0 || previos.some(m => String(m.cliente) === id);
      let multiplicador = venta.puntos?.multiplicador;
      let nivel = venta.puntos?.nivel;
      if (!multiplicador || !mismoCliente) {
        const consumo = r2((await consumoEnCiclo(cliente, session, venta._id)) + (venta.total || 0));
        ({ nivel, multiplicador } = nivelPara(consumo));
      }
      ganadosObjetivo = puntosQueGenera(venta, multiplicador);
      resultado = { ...resultado, canjeados, ganados: ganadosObjetivo, nivel, multiplicador };
    }
    const deltaGanado = r2(ganadosObjetivo - prev.ganado);
    if (deltaGanado > 0) {
      await registrar(cliente, { ...ref, tipo: 'ganado', puntos: deltaGanado, motivo: nueva ? 'Puntos por la compra' : 'Puntos por la compra (venta editada)' }, session);
    } else if (deltaGanado < 0) {
      const saldo = cliente.puntos?.saldo || 0;
      const quitar = Math.min(-deltaGanado, Math.max(0, saldo));
      const faltante = r2(-deltaGanado - quitar);
      const motivo = (activa ? 'Se quitan puntos de la compra (venta editada)' : 'Se quitan puntos de la compra (venta cancelada)')
        + (faltante > 0 ? `. Se debían quitar ${-deltaGanado} pero solo tenía ${quitar}; el saldo no queda negativo` : '');
      await registrar(cliente, { ...ref, tipo: 'ganado', puntos: -quitar, ...(faltante > 0 && { faltante }), motivo }, session);
    }

    if (esActual) resultado.saldoDespues = cliente.puntos?.saldo || 0;
  }

  // 3. Referido: en la primera compra del cliente nuevo, 5 puntos a él y 5 a quien lo recomendó
  if (nueva && activa && clienteVenta) {
    const bono = await bonoReferido(clienteVenta, { session, usuario, ahora });
    if (bono && resultado) resultado.saldoDespues = bono.saldoNuevo;
  }

  if (clienteVenta || venta.puntos) {
    await Venta.updateOne({ _id: venta._id }, { $set: { puntos: resultado } }, { session });
    venta.puntos = resultado;
  }
  return resultado;
}

async function yaExisteClave(clave, session) {
  return !!(await MovimientoPuntos.exists({ clave }).session(session));
}

async function bonoReferido(clienteId, { session, usuario, ahora }) {
  const nuevo = await clienteAlDia(clienteId, session, ahora);
  if (!nuevo.referidoPor || String(nuevo.referidoPor) === String(nuevo._id)) return null;
  const clave = `referido-${nuevo._id}`;
  if (await yaExisteClave(clave, session)) return null;
  const padrino = await clienteAlDia(nuevo.referidoPor, session, ahora).catch(() => null);
  const saldoNuevo = await registrar(nuevo, {
    tipo: 'referido', puntos: REGLAS.bonoReferido, clave, referido: nuevo._id, usuario: usuarioDe(usuario),
    motivo: `Bono de bienvenida por recomendación${padrino ? ` de ${padrino.name}` : ''}`
  }, session);
  if (padrino && padrino.isActive !== false) {
    await registrar(padrino, {
      tipo: 'referido', puntos: REGLAS.bonoReferido, clave: `${clave}-padrino`, referido: nuevo._id, usuario: usuarioDe(usuario),
      motivo: `Bono por recomendar a ${nuevo.name}`
    }, session);
  }
  return { saldoNuevo };
}

// ---------- PIN ----------
async function configuracion(session) {
  let c = await ConfiguracionPuntos.findOne({ clave: 'principal' }).session(session || null);
  if (!c) {
    c = (await ConfiguracionPuntos.create([{ clave: 'principal', inicioPrograma: getCurrentDateGMT7() }], session ? { session } : {}))[0];
  }
  return c;
}

async function validarPin(pin) {
  const c = await configuracion();
  if (!c.pinHash) throw errorHttp(400, 'Primero el administrador debe configurar el PIN de puntos (Configuración)');
  if (!/^\d{4}$/.test(String(pin || '')) || !(await bcrypt.compare(String(pin), c.pinHash))) {
    throw errorHttp(403, 'PIN incorrecto');
  }
}

async function cambiarPin(pin, usuario) {
  if (!/^\d{4}$/.test(String(pin || ''))) throw errorHttp(400, 'El PIN debe tener 4 dígitos');
  const c = await configuracion();
  c.pinHash = await bcrypt.hash(String(pin), 10);
  c.pinActualizado = { fecha: new Date(), usuario: usuario?._id, nombre: usuario?.name };
  await c.save();
}

// ---------- Ajustes y bonos manuales ----------
async function ajusteManual(clienteId, { puntos, motivo, pin, usuario }) {
  const n = Number(puntos);
  if (!Number.isInteger(n) || n === 0) throw errorHttp(400, 'Indica cuántos puntos dar (positivo) o quitar (negativo), sin decimales');
  if (!String(motivo || '').trim()) throw errorHttp(400, 'El motivo es obligatorio');
  await validarPin(pin);
  return enTransaccion(null, async (session) => {
    const cliente = await clienteAlDia(clienteId, session);
    const saldo = cliente.puntos?.saldo || 0;
    if (n < 0 && -n > saldo) throw errorHttp(400, `El cliente solo tiene ${saldo} puntos; no se le pueden quitar ${-n}`);
    const saldoNuevo = await registrar(cliente, { tipo: 'ajuste', puntos: n, motivo: String(motivo).trim(), usuario: usuarioDe(usuario) }, session);
    return { saldo: saldoNuevo };
  });
}

async function bonoRedes(clienteId, { opcion, nota, pin, usuario }) {
  const r = REGLAS.redes[opcion];
  if (!r) throw errorHttp(400, 'Opción de redes no válida');
  await validarPin(pin);
  return enTransaccion(null, async (session) => {
    const cliente = await clienteAlDia(clienteId, session);
    const motivo = `${r.nombre}${String(nota || '').trim() ? ` · ${String(nota).trim()}` : ''}`;
    const saldoNuevo = await registrar(cliente, { tipo: 'redes', puntos: r.puntos, motivo, usuario: usuarioDe(usuario) }, session);
    return { saldo: saldoNuevo, puntos: r.puntos };
  });
}

// ---------- Procesos automáticos (se ejecutan al consultar; no hay tareas programadas) ----------
const hoyDia = (fecha) => new Date(fecha).toISOString().slice(0, 10);

/**
 * Bono de cumpleaños: 10 puntos al dueño por cada mascota activa que ya cumplió años este año
 * (desde que arrancó el programa). Una vez por mascota por año.
 */
async function procesarCumpleanos(ahora = getCurrentDateGMT7()) {
  const config = await configuracion();
  const inicio = hoyDia(config.inicioPrograma || ahora);
  const hoy = hoyDia(ahora);
  const anio = new Date(ahora).getUTCFullYear();
  const mascotas = await Mascota.find({ isActive: { $ne: false }, birthDate: { $ne: null }, owner: { $ne: null } })
    .select('name birthDate owner').lean();
  const dadas = new Set((await MovimientoPuntos.find({ tipo: 'cumpleanos', clave: { $regex: `-${anio}$` } }).select('clave').lean()).map(m => m.clave));
  let otorgados = 0;
  for (const m of mascotas) {
    const n = new Date(m.birthDate);
    const ultimoDia = new Date(Date.UTC(anio, n.getUTCMonth() + 1, 0)).getUTCDate();
    const cumple = new Date(Date.UTC(anio, n.getUTCMonth(), Math.min(n.getUTCDate(), ultimoDia), 12));
    const dia = hoyDia(cumple);
    if (dia > hoy || dia < inicio) continue;
    const clave = `cumple-${m._id}-${anio}`;
    if (dadas.has(clave)) continue;
    try {
      await enTransaccion(null, async (session) => {
        if (await yaExisteClave(clave, session)) return;
        const cliente = await clienteAlDia(m.owner, session, ahora);
        if (cliente.isActive === false) return;
        await registrar(cliente, { tipo: 'cumpleanos', puntos: REGLAS.bonoCumpleanos, clave, mascota: m._id, motivo: `Cumpleaños de ${m.name}` }, session);
        otorgados += 1;
      });
    } catch (e) {
      if (e.httpStatus !== 404) console.error('Bono de cumpleaños', clave, e.message);
    }
  }
  return otorgados;
}

// Reinicia los ciclos que ya terminaron (para que reportes y avisos muestren saldos reales)
async function reiniciarCiclosVencidos(ahora = getCurrentDateGMT7()) {
  const limite = sumarMeses(ahora, -REGLAS.mesesCiclo);
  const vencidos = await Cliente.find({ 'puntos.cicloInicio': { $lte: limite } }).select('_id').lean();
  for (const c of vencidos) {
    try {
      await enTransaccion(null, (session) => clienteAlDia(c._id, session, ahora));
    } catch (e) {
      console.error('Reinicio de ciclo de puntos', String(c._id), e.message);
    }
  }
  return vencidos.length;
}

// Corre cumpleaños y reinicios como máximo cada 10 minutos por proceso
let ultimoMantenimiento = 0;
async function mantenimiento({ forzar = false } = {}) {
  if (!forzar && Date.now() - ultimoMantenimiento < 10 * 60000) return;
  ultimoMantenimiento = Date.now();
  try {
    await reiniciarCiclosVencidos();
    await procesarCumpleanos();
  } catch (e) {
    console.error('Mantenimiento de puntos', e.message);
  }
}

// Clientes con puntos que se reinician en los próximos 15 días (para la bandeja de recordatorios)
async function porVencer(ahora = getCurrentDateGMT7()) {
  const clientes = await Cliente.find({ 'puntos.saldo': { $gt: 0 }, 'puntos.cicloInicio': { $ne: null }, isActive: { $ne: false } })
    .select('name phone puntos').lean();
  const limite = new Date(ahora.getTime() + REGLAS.diasAvisoVencimiento * 86400000);
  return clientes
    .map(c => ({ cliente: c, vence: finCiclo(c.puntos.cicloInicio) }))
    .filter(x => x.vence > ahora && x.vence <= limite);
}

// ---------- Consultas ----------
async function resumenCliente(clienteId, { limite = 100 } = {}) {
  const cliente = await enTransaccion(null, (session) => clienteAlDia(clienteId, session));
  if (!cliente.codigoReferido) {
    cliente.codigoReferido = await asignarCodigo(cliente);
  }
  const consumo = await consumoEnCiclo(cliente);
  const movimientos = await MovimientoPuntos.find({ cliente: cliente._id })
    .sort({ fecha: -1, _id: -1 }).limit(limite)
    .populate('venta', 'date total')
    .populate('mascota', 'name')
    .lean();
  const referidoPor = cliente.referidoPor ? await Cliente.findById(cliente.referidoPor).select('name codigoReferido').lean() : null;
  const inicio = cliente.puntos?.cicloInicio || null;
  return {
    cliente: { _id: cliente._id, name: cliente.name, phone: cliente.phone },
    saldo: cliente.puntos?.saldo || 0,
    cicloInicio: inicio,
    cicloFin: inicio ? finCiclo(inicio) : null,
    consumoCiclo: consumo,
    ...nivelPara(consumo),
    siguienteNivel: siguienteNivel(consumo),
    codigoReferido: cliente.codigoReferido,
    referidoPor,
    movimientos
  };
}

// Código de recomendación: iniciales del nombre + 4 caracteres; se revisa que no se repita
async function asignarCodigo(cliente) {
  const letras = String(cliente.name || 'BD').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3) || 'BD';
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let intento = 0; intento < 10; intento++) {
    let codigo = letras;
    for (let i = 0; i < 4; i++) codigo += abc[Math.floor(Math.random() * abc.length)];
    if (!(await Cliente.exists({ codigoReferido: codigo }))) {
      const r = await Cliente.updateOne({ _id: cliente._id, codigoReferido: { $in: [null, ''] } }, { $set: { codigoReferido: codigo } });
      if (r.modifiedCount === 1) return codigo;
      return (await Cliente.findById(cliente._id).select('codigoReferido').lean()).codigoReferido;
    }
  }
  throw errorHttp(500, 'No se pudo generar el código de recomendación');
}

// Registra quién recomendó al cliente (solo si aún no tiene y todavía no recibe el bono)
// Quién recomendó al cliente: se elige al cliente (recomendadoPor = su _id) o se escribe su código
async function asignarReferido(clienteId, codigo, recomendadoPor) {
  const cod = String(codigo || '').trim().toUpperCase();
  const porId = recomendadoPor && mongoose.Types.ObjectId.isValid(recomendadoPor) ? String(recomendadoPor) : null;
  if (!cod && !porId) throw errorHttp(400, 'Elige al cliente que lo recomendó');
  const cliente = await Cliente.findById(clienteId).select('referidoPor name').lean();
  if (!cliente) throw errorHttp(404, 'Cliente no encontrado');
  if (cliente.referidoPor) throw errorHttp(400, 'Este cliente ya tiene registrado quién lo recomendó');
  const padrino = porId
    ? await Cliente.findById(porId).select('name').lean()
    : await Cliente.findOne({ codigoReferido: cod }).select('name').lean();
  if (!padrino) throw errorHttp(404, porId ? 'No se encontró al cliente que lo recomendó' : 'No existe un cliente con ese código');
  if (String(padrino._id) === String(clienteId)) throw errorHttp(400, 'Un cliente no se puede recomendar a sí mismo');
  const compras = await Venta.countDocuments({ customer: clienteId, status: 'completada', puntos: { $exists: true } });
  if (compras > 0) throw errorHttp(400, 'El código de recomendación se registra antes de la primera compra del cliente');
  await Cliente.updateOne({ _id: clienteId }, { $set: { referidoPor: padrino._id } });
  return padrino;
}

async function reporte({ desde, hasta } = {}) {
  await reiniciarCiclosVencidos();
  const [circ] = await Cliente.aggregate([
    { $match: { 'puntos.saldo': { $gt: 0 } } },
    { $group: { _id: null, puntos: { $sum: '$puntos.saldo' }, clientes: { $sum: 1 } } }
  ]);
  const match = {};
  if (desde || hasta) {
    match.fecha = {};
    if (desde) match.fecha.$gte = new Date(`${desde}T00:00:00.000Z`);
    if (hasta) match.fecha.$lte = new Date(`${hasta}T23:59:59.999Z`);
  }
  const porTipo = await MovimientoPuntos.aggregate([
    { $match: match },
    { $group: { _id: '$tipo', positivos: { $sum: { $cond: [{ $gt: ['$puntos', 0] }, '$puntos', 0] } }, negativos: { $sum: { $cond: [{ $lt: ['$puntos', 0] }, '$puntos', 0] } }, movimientos: { $sum: 1 } } }
  ]);
  const t = Object.fromEntries(porTipo.map(x => [x._id, x]));
  const g = (tipo) => t[tipo] || { positivos: 0, negativos: 0, movimientos: 0 };
  const top = await Cliente.find({ 'puntos.saldo': { $gt: 0 } }).sort({ 'puntos.saldo': -1 }).limit(20).select('name phone puntos').lean();
  return {
    enCirculacion: { puntos: r2(circ?.puntos || 0), pesos: r2((circ?.puntos || 0) * REGLAS.valorPunto), clientes: circ?.clientes || 0 },
    periodo: {
      ganadosPorCompras: r2(g('ganado').positivos + g('ganado').negativos),
      usados: r2(-(g('canje').negativos + g('canje').positivos)),
      bonos: {
        cumpleanos: r2(g('cumpleanos').positivos),
        referidos: r2(g('referido').positivos),
        redes: r2(g('redes').positivos)
      },
      ajustes: { dados: r2(g('ajuste').positivos), quitados: r2(-g('ajuste').negativos) },
      vencidos: r2(-g('reinicio').negativos)
    },
    clientesConMasPuntos: top.map(c => ({ _id: c._id, name: c.name, phone: c.phone, saldo: c.puntos?.saldo || 0, vence: c.puntos?.cicloInicio ? finCiclo(c.puntos.cicloInicio) : null }))
  };
}

module.exports = {
  REGLAS,
  finCiclo,
  sumarMeses,
  nivelPara,
  leerCanje,
  montoElegible,
  puntosQueGenera,
  sincronizarVenta,
  clienteAlDia,
  ajusteManual,
  bonoRedes,
  cambiarPin,
  configuracion,
  procesarCumpleanos,
  reiniciarCiclosVencidos,
  mantenimiento,
  porVencer,
  resumenCliente,
  asignarReferido,
  reporte,
  enTransaccion
};
