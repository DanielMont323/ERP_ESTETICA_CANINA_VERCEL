import React, { useRef, useState } from 'react';
import { useKeyboardFormNavigation } from '../hooks/useKeyboardFormNavigation';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { costsAPI } from '../services/api';
import { hoyTepicISO, formatCalendarDate } from '../helpers/dateUtils';
import { etiqueta } from '../helpers/etiquetas';

// Fecha sugerida: hoy, salvo que el pago sea de otro mes (atrasado) → el día que tocaba,
// para que el gasto quede en el mes que corresponde en Rentabilidad.
const fechaSugerida = (item) => {
  const hoy = hoyTepicISO();
  if (['mensual', 'bimestral'].includes(item.gasto.frecuencia) && item.dia.slice(0, 7) !== hoy.slice(0, 7)) return item.dia;
  return hoy;
};

// Registra en Costos el pago de un gasto mensual, bimestral o anual que avisó Recordatorios
const RegistrarGastoModal = ({ item, onClose, onGuardado }) => {
  const g = item.gasto;
  const [monto, setMonto] = useState(String(g.monto ?? ''));
  const [fecha, setFecha] = useState(fechaSugerida(item));
  const [guardando, setGuardando] = useState(false);
  const formRef = useRef(null);
  useKeyboardFormNavigation(formRef, true); // + y - del teclado numérico

  const guardar = async (e) => {
    e.preventDefault();
    const amount = Number(monto);
    if (!(amount >= 0) || monto === '') { toast.error('Escribe el monto pagado'); return; }
    setGuardando(true);
    try {
      await costsAPI.create({
        description: g.descripcion,
        type: g.tipo,
        category: g.categoria,
        frequency: g.frecuencia,
        amount,
        date: fecha,
        notes: g.notas || undefined
      });
      toast.success(`Pago de "${g.descripcion}" registrado en Costos`);
      onGuardado();
    } catch (err) {
      toast.error(err.response?.data?.message || 'No se pudo registrar el pago');
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex items-center justify-center min-h-screen px-4">
        <div className="modal-overlay" onClick={onClose} />
        <div className="relative bg-white dark:bg-dark-card rounded-lg shadow-xl w-full max-w-md" role="dialog" aria-label="Registrar pago">
          <form ref={formRef} onSubmit={guardar}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-dark-border">
              <h3 className="text-lg font-medium text-gray-900 dark:text-dark-text">Registrar pago</h3>
              <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X className="h-5 w-5" /></button>
            </div>
            <div className="px-5 py-4 space-y-3">
              <div className="text-sm text-gray-700 dark:text-dark-textSecondary space-y-0.5">
                <p className="font-medium text-gray-900 dark:text-dark-text">{g.descripcion}</p>
                <p>{etiqueta(g.categoria)} · {etiqueta(g.tipo)} · {etiqueta(g.frecuencia)}</p>
                <p>Tocaba el {formatCalendarDate(item.fecha)}</p>
              </div>
              <div>
                <label className="form-label" htmlFor="gasto-monto">Monto pagado</label>
                <input id="gasto-monto" type="number" step="0.01" min="0" inputMode="decimal" className="form-input" value={monto} onChange={(e) => setMonto(e.target.value)} autoFocus />
                <p className="text-xs text-gray-500 mt-1">Viene el monto del último pago; cámbialo si esta vez fue distinto.</p>
              </div>
              <div>
                <label className="form-label" htmlFor="gasto-fecha">Fecha del pago</label>
                <input id="gasto-fecha" type="date" className="form-input" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-200 dark:border-dark-border">
              <button type="button" onClick={onClose} className="btn btn-secondary">Cancelar</button>
              <button type="submit" disabled={guardando} className="btn btn-primary">{guardando ? 'Guardando…' : 'Registrar pago'}</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default RegistrarGastoModal;
