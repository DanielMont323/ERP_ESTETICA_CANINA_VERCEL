import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { remindersAPI } from '../services/api';

// "Atender" el aviso de un producto caducado o por caducar: se escribe qué se hizo y el aviso
// pasa a "Completados" con la nota, quién y cuándo. No mueve el inventario.
const OPCIONES = ['Se regresó al proveedor', 'Se remató', 'Se tiró (merma)', 'Se vendió', 'Se revisó: está bien'];

const AtenderCaducidadModal = ({ item, onClose, onListo }) => {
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
      await remindersAPI.atenderCaducidad({ productoId: item.producto.id, dia: item.dia, nota });
      toast.success('Atendido. Lo encuentras en "Completados" con la nota.');
      onListo();
    } catch (e) {
      toast.error(e.response?.data?.message || 'No se pudo atender el aviso');
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto" role="dialog" aria-modal="true" aria-label="Atender aviso de caducidad">
      <div className="flex items-center justify-center min-h-screen px-4 py-6">
        <div className="modal-overlay" onClick={() => !guardando && onClose()} />
        <div className="relative modal-content max-w-md w-full p-6 animate-slide-up space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-gray-800 dark:text-dark-text">{item.titulo}</h3>
              <p className="text-sm text-gray-500 dark:text-dark-textSecondary">{item.descripcion}</p>
            </div>
            <button onClick={onClose} disabled={guardando} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X className="h-5 w-5" /></button>
          </div>
          <div>
            <p className="form-label">¿Qué se hizo?</p>
            <div className="flex flex-wrap gap-2 mb-2">
              {OPCIONES.map(o => (
                <button key={o} type="button" onClick={() => setNota(o)} disabled={guardando}
                  className={`px-2.5 py-1 rounded-full text-sm border ${nota === o ? 'bg-brand-burgundy text-white border-brand-burgundy' : 'border-gray-300 text-gray-700 dark:text-dark-textSecondary hover:border-brand-burgundy'}`}>
                  {o}
                </button>
              ))}
            </div>
            <label className="form-label" htmlFor="nota-caducidad">Nota</label>
            <textarea id="nota-caducidad" className="form-input" rows={3} maxLength={300} value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej. se regresaron 4 piezas al proveedor" />
          </div>
          <p className="text-xs text-gray-500 dark:text-dark-textSecondary">El aviso se quita y queda en "Completados" con la nota. No cambia el inventario: si salieron piezas, regístralo en Ajustes de inventario o en Ventas.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={guardando} className="btn btn-secondary btn-md">Cancelar</button>
            <button type="button" onClick={guardar} disabled={guardando || !nota.trim()} className="btn btn-primary btn-md">
              {guardando ? 'Guardando…' : 'Marcar atendido'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AtenderCaducidadModal;
