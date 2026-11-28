const mongoose = require('mongoose');

// Configuración del programa de puntos (colección nueva autorizada el 2026-11-28). Un solo documento.
const configuracionPuntosSchema = new mongoose.Schema({
  clave: { type: String, default: 'principal' },
  // PIN de 4 dígitos para ajustes manuales (guardado cifrado con bcrypt; nunca en claro)
  pinHash: { type: String },
  pinActualizado: {
    fecha: { type: Date },
    usuario: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
    nombre: { type: String }
  },
  // Día en que arrancó el programa: los cumpleaños anteriores no dan bono
  inicioPrograma: { type: Date }
});

module.exports = mongoose.model('ConfiguracionPuntos', configuracionPuntosSchema, 'configuracionpuntos');
