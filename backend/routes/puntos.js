// Programa de puntos de lealtad (ver helpers/puntos.js para las reglas)
const express = require('express');
const mongoose = require('mongoose');
const { requireAdmin } = require('../middleware/auth');
const puntos = require('../helpers/puntos');

const router = express.Router();

const responderError = (res, e, mensaje) => {
  if (e.httpStatus) return res.status(e.httpStatus).json({ success: false, message: e.message });
  console.error(mensaje, e);
  return res.status(500).json({ success: false, message: mensaje });
};
const idValido = (id) => mongoose.Types.ObjectId.isValid(id);

// Reglas visibles en pantalla y si ya hay PIN
router.get('/config', async (req, res) => {
  try {
    const c = await puntos.configuracion();
    res.json({
      success: true,
      data: {
        pinConfigurado: !!c.pinHash,
        inicioPrograma: c.inicioPrograma,
        reglas: {
          pesosPorPunto: puntos.REGLAS.pesosPorPunto,
          valorPunto: puntos.REGLAS.valorPunto,
          mesesCiclo: puntos.REGLAS.mesesCiclo,
          niveles: puntos.REGLAS.niveles.map(n => ({ nivel: n.nivel, multiplicador: n.multiplicador, desde: n.desde })),
          bonoCumpleanos: puntos.REGLAS.bonoCumpleanos,
          bonoReferido: puntos.REGLAS.bonoReferido,
          redes: Object.entries(puntos.REGLAS.redes).map(([clave, r]) => ({ clave, ...r }))
        }
      }
    });
  } catch (e) {
    responderError(res, e, 'Error al leer la configuración de puntos');
  }
});

// Cambiar el PIN de ajustes (solo administrador)
router.put('/config/pin', requireAdmin, async (req, res) => {
  try {
    await puntos.cambiarPin(req.body.pin, req.user);
    res.json({ success: true, message: 'PIN de puntos actualizado' });
  } catch (e) {
    responderError(res, e, 'Error al cambiar el PIN');
  }
});

// Saldo, nivel, ciclo, código de recomendación e historial del cliente
router.get('/cliente/:id', async (req, res) => {
  try {
    if (!idValido(req.params.id)) return res.status(400).json({ success: false, message: 'Cliente no válido' });
    await puntos.mantenimiento();
    const data = await puntos.resumenCliente(req.params.id);
    res.json({ success: true, data });
  } catch (e) {
    responderError(res, e, 'Error al consultar los puntos del cliente');
  }
});

// Dar o quitar puntos a mano (PIN + motivo)
router.post('/cliente/:id/ajuste', async (req, res) => {
  try {
    if (!idValido(req.params.id)) return res.status(400).json({ success: false, message: 'Cliente no válido' });
    const { puntos: cantidad, motivo, pin } = req.body;
    const r = await puntos.ajusteManual(req.params.id, { puntos: cantidad, motivo, pin, usuario: req.user });
    res.json({ success: true, data: r });
  } catch (e) {
    responderError(res, e, 'Error al ajustar los puntos');
  }
});

// Bono por publicación o reseña en redes (PIN)
router.post('/cliente/:id/redes', async (req, res) => {
  try {
    if (!idValido(req.params.id)) return res.status(400).json({ success: false, message: 'Cliente no válido' });
    const { opcion, nota, pin } = req.body;
    const r = await puntos.bonoRedes(req.params.id, { opcion, nota, pin, usuario: req.user });
    res.json({ success: true, data: r });
  } catch (e) {
    responderError(res, e, 'Error al dar el bono de redes');
  }
});

// Registrar quién recomendó al cliente (código de recomendación)
router.put('/cliente/:id/referido', async (req, res) => {
  try {
    if (!idValido(req.params.id)) return res.status(400).json({ success: false, message: 'Cliente no válido' });
    const padrino = await puntos.asignarReferido(req.params.id, req.body.codigo, req.body.recomendadoPor);
    res.json({ success: true, data: { referidoPor: padrino } });
  } catch (e) {
    responderError(res, e, 'Error al registrar la recomendación');
  }
});

// Reporte: puntos en circulación y movimientos del periodo (?desde=AAAA-MM-DD&hasta=AAAA-MM-DD)
router.get('/reporte', async (req, res) => {
  try {
    await puntos.mantenimiento();
    const data = await puntos.reporte({ desde: req.query.desde, hasta: req.query.hasta });
    res.json({ success: true, data });
  } catch (e) {
    responderError(res, e, 'Error al generar el reporte de puntos');
  }
});

module.exports = router;
