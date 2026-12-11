import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { X, Star, Copy } from 'lucide-react';
import { puntosAPI } from '../services/api';
import { formatCalendarDate } from '../helpers/dateUtils';
import { useEscapeKey } from '../hooks/useEscapeKey';
import BuscarCliente from './BuscarCliente';

const NIVEL = { bronce: 'Bronce', plata: 'Plata', oro: 'Oro' };
const TIPO = {
  ganado: 'Compra',
  canje: 'Usados',
  cumpleanos: 'Cumpleaños',
  referido: 'Recomendación',
  redes: 'Redes',
  ajuste: 'Ajuste',
  reinicio: 'Fin de ciclo'
};
const pts = (n) => `${n > 0 ? '+' : ''}${n}`;

// Puntos de lealtad de un cliente: saldo, nivel, historial, código de recomendación, bonos y ajustes
const PuntosClienteModal = ({ cliente, onClose }) => {
  const [datos, setDatos] = useState(null);
  const [config, setConfig] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [modo, setModo] = useState(null); // 'redes' | 'ajuste' | 'referido'
  const [form, setForm] = useState({ opcion: '', nota: '', puntos: '', motivo: '', pin: '', codigo: '' });
  const [padrino, setPadrino] = useState(null); // cliente que lo recomendó
  useEscapeKey(onClose, true);

  const cargar = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([puntosAPI.getCliente(cliente._id), puntosAPI.getConfig()]);
      setDatos(r.data.data);
      setConfig(c.data.data);
    } catch (e) {
      toast.error(e.response?.data?.message || 'No se pudieron cargar los puntos');
    } finally {
      setCargando(false);
    }
  }, [cliente._id]);

  useEffect(() => { cargar(); }, [cargar]);

  const abrir = (m) => {
    setModo(modo === m ? null : m);
    setForm({ opcion: '', nota: '', puntos: '', motivo: '', pin: '', codigo: '' });
    setPadrino(null);
  };

  const enviar = async (e) => {
    e.preventDefault();
    setOcupado(true);
    try {
      if (modo === 'redes') {
        const r = await puntosAPI.redes(cliente._id, { opcion: form.opcion, nota: form.nota, pin: form.pin });
        toast.success(`Se dieron ${r.data.data.puntos} punto(s)`);
      } else if (modo === 'ajuste') {
        await puntosAPI.ajuste(cliente._id, { puntos: parseInt(form.puntos, 10), motivo: form.motivo, pin: form.pin });
        toast.success('Puntos ajustados');
      } else if (modo === 'referido') {
        if (!padrino) { toast.error('Busca y elige al cliente que lo recomendó'); return; }
        const r = await puntosAPI.asignarReferido(cliente._id, { recomendadoPor: padrino._id });
        toast.success(`Recomendado por ${r.data.data.referidoPor.name}. Ambos ganan puntos en su primera compra.`);
      }
      setModo(null);
      await cargar();
    } catch (err) {
      toast.error(err.response?.data?.message || 'No se pudo guardar');
    } finally {
      setOcupado(false);
    }
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(datos.codigoReferido);
      toast.success('Código copiado');
    } catch {
      toast(datos.codigoReferido);
    }
  };

  const pinInput = (
    <input
      type="password"
      inputMode="numeric"
      maxLength={4}
      value={form.pin}
      onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, '') })}
      className="form-input"
      placeholder="PIN (4 dígitos)"
      aria-label="PIN"
      required
    />
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div className="modal-overlay" onClick={onClose} />
      <div className="relative modal-content max-w-2xl w-full max-h-[90vh] overflow-y-auto animate-slide-up">
        <div className="p-5 border-b border-gray-200 dark:border-dark-border flex items-center justify-between">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-dark-text flex items-center gap-2">
            <Star className="h-5 w-5 text-violet-600" /> Puntos de {cliente.name}
          </h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800" aria-label="Cerrar"><X className="h-5 w-5" /></button>
        </div>

        <div className="p-5 space-y-4">
          {cargando ? (
            <p className="text-sm text-gray-500">Cargando…</p>
          ) : !datos ? null : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded-xl bg-violet-50 dark:bg-dark-bg p-3">
                  <p className="text-xs text-gray-500">Saldo</p>
                  <p className="text-2xl font-bold text-violet-700 dark:text-violet-300" data-testid="saldo-puntos">{datos.saldo} pts</p>
                  <p className="text-xs text-gray-500">= ${datos.saldo}.00</p>
                </div>
                <div className="rounded-xl bg-gray-50 dark:bg-dark-bg p-3">
                  <p className="text-xs text-gray-500">Nivel</p>
                  <p className="text-lg font-semibold">{NIVEL[datos.nivel]} <span className="text-sm font-normal">{datos.multiplicador} pto por cada $10</span></p>
                  {datos.siguienteNivel && <p className="text-xs text-gray-500">Faltan ${datos.siguienteNivel.faltan.toLocaleString('es-MX')} para {NIVEL[datos.siguienteNivel.nivel]}</p>}
                </div>
                <div className="rounded-xl bg-gray-50 dark:bg-dark-bg p-3">
                  <p className="text-xs text-gray-500">Consumo del ciclo</p>
                  <p className="text-lg font-semibold">${datos.consumoCiclo.toLocaleString('es-MX')}</p>
                </div>
                <div className="rounded-xl bg-gray-50 dark:bg-dark-bg p-3">
                  <p className="text-xs text-gray-500">Se reinician</p>
                  <p className="text-lg font-semibold">{datos.cicloFin ? formatCalendarDate(datos.cicloFin) : '—'}</p>
                  {!datos.cicloFin && <p className="text-xs text-gray-500">Empieza con su primer punto</p>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-gray-600 dark:text-dark-textSecondary">Código para recomendar:</span>
                <button type="button" onClick={copiar} className="badge badge-info inline-flex items-center gap-1 font-mono text-sm" title="Copiar">
                  {datos.codigoReferido} <Copy className="h-3.5 w-3.5" />
                </button>
                <span className="text-gray-600 dark:text-dark-textSecondary ml-2">
                  {datos.referidoPor ? <>Lo recomendó: <b>{datos.referidoPor.name}</b></> : 'Nadie lo ha recomendado'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" className={`btn btn-sm ${modo === 'redes' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => abrir('redes')}>Bono por redes</button>
                <button type="button" className={`btn btn-sm ${modo === 'ajuste' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => abrir('ajuste')}>Dar / quitar puntos</button>
                {!datos.referidoPor && (
                  <button type="button" className={`btn btn-sm ${modo === 'referido' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => abrir('referido')}>¿Quién lo recomendó?</button>
                )}
              </div>
              {config && !config.pinConfigurado && modo && modo !== 'referido' && (
                <p className="text-xs text-red-600">Aún no hay PIN de puntos: el administrador lo configura en Configuración.</p>
              )}

              {modo && (
                <form onSubmit={enviar} className="rounded-xl border border-gray-200 dark:border-dark-border p-3 space-y-2">
                  {modo === 'redes' && (
                    <>
                      <select value={form.opcion} onChange={(e) => setForm({ ...form, opcion: e.target.value })} className="form-input" required aria-label="Publicación o reseña">
                        <option value="">¿Qué publicó o calificó?</option>
                        {(config?.reglas?.redes || []).map(r => <option key={r.clave} value={r.clave}>{r.nombre} ({r.puntos} pt{r.puntos > 1 ? 's' : ''})</option>)}
                      </select>
                      <input value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} className="form-input" placeholder="Nota (opcional, ej. envió captura por WhatsApp)" />
                      {pinInput}
                    </>
                  )}
                  {modo === 'ajuste' && (
                    <>
                      <input type="number" step="1" value={form.puntos} onChange={(e) => setForm({ ...form, puntos: e.target.value })} className="form-input" placeholder="Puntos (ej. 20 para dar, -20 para quitar)" required aria-label="Puntos" />
                      <input value={form.motivo} onChange={(e) => setForm({ ...form, motivo: e.target.value })} className="form-input" placeholder="Motivo (obligatorio)" required aria-label="Motivo" />
                      {pinInput}
                    </>
                  )}
                  {modo === 'referido' && (
                    <BuscarCliente value={padrino} onChange={setPadrino} excluirId={cliente._id} ariaLabel="Cliente que lo recomendó" placeholder="Busca a quien lo recomendó (nombre o teléfono)" autoFocus />
                  )}
                  <div className="flex justify-end gap-2">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setModo(null)}>Cancelar</button>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={ocupado}>Guardar</button>
                  </div>
                </form>
              )}

              <div>
                <h4 className="font-medium text-gray-900 dark:text-dark-text mb-2">Historial</h4>
                {datos.movimientos.length === 0 ? (
                  <p className="text-sm text-gray-500">Todavía no tiene movimientos de puntos.</p>
                ) : (
                  <div className="space-y-1">
                    {datos.movimientos.map(m => (
                      <div key={m._id} className="flex items-start justify-between gap-3 text-sm border-b border-gray-100 dark:border-dark-border py-1.5">
                        <div className="min-w-0">
                          <p className="text-gray-800 dark:text-dark-text">
                            <span className="badge badge-gray mr-1">{TIPO[m.tipo] || m.tipo}</span>
                            {m.motivo}
                          </p>
                          <p className="text-xs text-gray-500">
                            {formatCalendarDate(m.fecha)}{m.venta?.total !== undefined ? ` · Venta $${m.venta.total}` : ''}{m.usuario?.nombre ? ` · ${m.usuario.nombre}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`font-semibold ${m.puntos >= 0 ? 'text-success-600' : 'text-danger-600'}`}>{pts(m.puntos)}</p>
                          <p className="text-xs text-gray-500">Saldo {m.saldoDespues}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default PuntosClienteModal;
