import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { remindersAPI } from '../services/api';
import { formatCalendarDate } from '../helpers/dateUtils';

// Cancela el aviso de un gasto mensual, bimestral o anual (por ejemplo, la luz el mes que no llega recibo).
// No registra ningún pago ni cambia Costos; se puede deshacer desde "Completados".
const CancelarGastoModal = ({ item, onClose, onListo }) => {
  const [alcance, setAlcance] = useState('este');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const esc = e => { if (e.key === 'Escape' && !guardando) onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose, guardando]);

  const guardar = async () => {
    setGuardando(true);
    try {
      await remindersAPI.cancelarGasto({ costoId: item.gasto.costoId, dia: item.dia, alcance, nota });
      toast.success('Aviso cancelado. Lo encuentras en "Completados" por si quieres deshacerlo.');
      onListo();
    } catch (e) {
      toast.error(e.response?.data?.message || 'No se pudo cancelar el aviso');
      setGuardando(false);
    }
  };

  const opciones = [
    { id: 'este', titulo: `Solo este aviso (${formatCalendarDate(item.fecha)})`, ayuda: 'El siguiente pago sí se avisa. Úsalo si este mes no toca pagar.' },
    { id: 'todos', titulo: 'Ya no avisar de este gasto', ayuda: 'Se quitan todos sus avisos. Vuelven si registras otro pago mensual, bimestral o anual con el mismo nombre en Costos.' }
  ];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto" role="dialog" aria-modal="true" aria-label="Cancelar aviso de gasto">
      <div className="flex items-center justify-center min-h-screen px-4 py-6">
        <div className="modal-overlay" onClick={() => !guardando && onClose()} />
        <div className="relative modal-content max-w-md w-full p-6 animate-slide-up space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-gray-800 dark:text-dark-text">Cancelar aviso: {item.gasto.descripcion}</h3>
              <p className="text-sm text-gray-500 dark:text-dark-textSecondary">{item.descripcion}</p>
            </div>
            <button type="button" onClick={onClose} disabled={guardando} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X className="h-5 w-5" /></button>
          </div>
          <div className="space-y-2" role="radiogroup" aria-label="Qué avisos cancelar">
            {opciones.map(o => (
              <label key={o.id} className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer ${alcance === o.id ? 'border-brand-burgundy ring-1 ring-brand-burgundy' : 'border-gray-200 dark:border-dark-border'}`}>
                <input type="radio" name="alcance" className="mt-1" checked={alcance === o.id} onChange={() => setAlcance(o.id)} disabled={guardando} />
                <span>
                  <span className="block font-medium text-gray-900 dark:text-dark-text">{o.titulo}</span>
                  <span className="block text-xs text-gray-500 dark:text-dark-textSecondary">{o.ayuda}</span>
                </span>
              </label>
            ))}
          </div>
          <div>
            <label className="form-label" htmlFor="nota-gasto">Nota (opcional)</label>
            <input id="nota-gasto" type="text" className="form-input" maxLength={300} value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej. este mes no llegó recibo" />
          </div>
          <p className="text-xs text-gray-500 dark:text-dark-textSecondary">No se registra ningún pago ni se cambia nada en Costos.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={guardando} className="btn btn-secondary btn-md">Regresar</button>
            <button type="button" onClick={guardar} disabled={guardando} className="btn btn-primary btn-md">{guardando ? 'Guardando…' : 'Cancelar aviso'}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CancelarGastoModal;
