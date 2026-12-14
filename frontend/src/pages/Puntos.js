import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Star, KeyRound } from 'lucide-react';
import { puntosAPI } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { formatCalendarDate } from '../helpers/dateUtils';
import PuntosClienteModal from '../components/PuntosClienteModal';
import BuscarCliente from '../components/BuscarCliente';

const NIVEL = { bronce: 'Bronce', plata: 'Plata', oro: 'Oro' };
const hoyISO = () => new Date(Date.now() - 7 * 3600000).toISOString().slice(0, 10);
const inicioMes = () => `${hoyISO().slice(0, 8)}01`;

const Tarjeta = ({ titulo, valor, detalle }) => (
  <div className="card">
    <div className="card-body">
      <p className="text-sm text-gray-500 dark:text-dark-textSecondary">{titulo}</p>
      <p className="text-2xl font-semibold text-gray-900 dark:text-dark-text">{valor}</p>
      {detalle && <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-1">{detalle}</p>}
    </div>
  </div>
);

// Programa de puntos: reporte de puntos en circulación y usados, reglas y PIN de ajustes
const Puntos = () => {
  const { user } = useAuth();
  const [desde, setDesde] = useState(inicioMes());
  const [hasta, setHasta] = useState(hoyISO());
  const [reporte, setReporte] = useState(null);
  const [config, setConfig] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [pin, setPin] = useState('');
  const [verCliente, setVerCliente] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const [r, c] = await Promise.all([puntosAPI.reporte({ desde, hasta }), puntosAPI.getConfig()]);
      setReporte(r.data.data);
      setConfig(c.data.data);
    } catch (e) {
      toast.error(e.response?.data?.message || 'No se pudo cargar el reporte de puntos');
    } finally {
      setCargando(false);
    }
  }, [desde, hasta]);

  useEffect(() => { cargar(); }, [cargar]);

  const guardarPin = async (e) => {
    e.preventDefault();
    try {
      await puntosAPI.cambiarPin(pin);
      toast.success('PIN guardado');
      setPin('');
      cargar();
    } catch (err) {
      toast.error(err.response?.data?.message || 'No se pudo guardar el PIN');
    }
  };

  const p = reporte?.periodo;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-700 dark:text-dark-text flex items-center gap-2"><Star className="h-6 w-6 text-violet-600" /> Puntos</h1>
        <p className="mt-1 text-sm text-gray-600 dark:text-dark-textSecondary">Programa de lealtad: puntos en circulación, usados y reglas</p>
      </div>

      <div className="card">
        <div className="card-body">
          <label className="form-label">Consultar puntos de un cliente</label>
          {/* key: al cerrar la ficha el buscador vuelve a quedar vacío */}
          <BuscarCliente key={verCliente ? 'abierto' : 'cerrado'} value={null} onChange={(c) => c && setVerCliente(c)} ariaLabel="Buscar cliente para ver sus puntos" placeholder="Buscar cliente por nombre o teléfono" />
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="form-label">Desde</label>
          <input type="date" className="form-input" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </div>
        <div>
          <label className="form-label">Hasta</label>
          <input type="date" className="form-input" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </div>
      </div>

      {cargando && !reporte ? (
        <p className="text-sm text-gray-500">Cargando…</p>
      ) : reporte && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Tarjeta titulo="En circulación (hoy)" valor={`${reporte.enCirculacion.puntos} pts`} detalle={`$${reporte.enCirculacion.pesos.toLocaleString('es-MX')} · ${reporte.enCirculacion.clientes} cliente(s)`} />
            <Tarjeta titulo="Ganados por compras" valor={`${p.ganadosPorCompras} pts`} detalle="En el periodo" />
            <Tarjeta titulo="Usados (descuento)" valor={`${p.usados} pts`} detalle={`$${p.usados.toLocaleString('es-MX')} de descuento`} />
            <Tarjeta titulo="Vencidos" valor={`${p.vencidos} pts`} detalle="Saldos reiniciados al terminar el ciclo" />
            <Tarjeta titulo="Bonos de cumpleaños" valor={`${p.bonos.cumpleanos} pts`} />
            <Tarjeta titulo="Bonos de recomendación" valor={`${p.bonos.referidos} pts`} />
            <Tarjeta titulo="Bonos de redes" valor={`${p.bonos.redes} pts`} />
            <Tarjeta titulo="Ajustes manuales" valor={`+${p.ajustes.dados} / -${p.ajustes.quitados}`} />
          </div>

          <div className="card">
            <div className="card-body">
              <h3 className="font-medium text-gray-900 dark:text-dark-text mb-3">Clientes con más puntos</h3>
              {reporte.clientesConMasPuntos.length === 0 ? (
                <p className="text-sm text-gray-500">Nadie tiene puntos todavía.</p>
              ) : (
                <div className="space-y-1">
                  {reporte.clientesConMasPuntos.map(c => (
                    <button key={c._id} type="button" onClick={() => setVerCliente(c)} className="w-full flex justify-between gap-3 text-sm border-b border-gray-100 dark:border-dark-border py-1.5 text-left hover:bg-gray-50 dark:hover:bg-dark-surface">
                      <span>{c.name} <span className="text-gray-500">· {c.phone}</span></span>
                      <span className="shrink-0"><b>{c.saldo} pts</b> <span className="text-xs text-gray-500">· se reinician {c.vence ? formatCalendarDate(c.vence) : '—'}</span></span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {config && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card">
            <div className="card-body text-sm space-y-1 text-gray-700 dark:text-dark-textSecondary">
              <h3 className="font-medium text-gray-900 dark:text-dark-text mb-2">Reglas</h3>
              <p>• Puntos por cada ${config.reglas.pesosPorPunto} pagados con dinero, en artículos sin descuento, según el nivel (abajo). Se redondea hacia abajo.</p>
              <p>• 1 punto = ${config.reglas.valorPunto}. Se usan como descuento en artículos sin descuento; lo que sobra se conserva.</p>
              <p>• Niveles por consumo en el ciclo: {config.reglas.niveles.slice().reverse().map(n => `${NIVEL[n.nivel]} ${n.multiplicador} pto${n.nivel === 'oro' ? ' (más de $6,000)' : n.desde > 0 ? ` (desde $${Math.round(n.desde).toLocaleString('es-MX')})` : ''}`).join(', ')} por cada ${config.reglas.pesosPorPunto}.</p>
              <p>• Cada {config.reglas.mesesCiclo} meses desde su primer punto el saldo vuelve a 0 (aviso en Recordatorios 15 días antes).</p>
              <p>• Bonos: cumpleaños de cada mascota {config.reglas.bonoCumpleanos} pts; recomendación {config.reglas.bonoReferido} pts a cada uno en la primera compra; redes de 1 a 3 pts.</p>
              <p>• Ventas sin cliente y ventas anteriores al programa no generan puntos.</p>
            </div>
          </div>
          <div className="card">
            <div className="card-body">
              <h3 className="font-medium text-gray-900 dark:text-dark-text mb-2 flex items-center gap-2"><KeyRound className="h-4 w-4" /> PIN para ajustes y bonos</h3>
              <p className="text-sm text-gray-600 dark:text-dark-textSecondary mb-3">
                {config.pinConfigurado ? 'El PIN ya está configurado. Cualquier empleado lo usa para dar o quitar puntos (con motivo).' : 'Aún no hay PIN: sin él no se pueden dar ni quitar puntos a mano.'}
              </p>
              {user?.role === 'admin' ? (
                <form onSubmit={guardarPin} className="flex gap-2">
                  <input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className="form-input" placeholder="Nuevo PIN (4 dígitos)" aria-label="Nuevo PIN" />
                  <button type="submit" className="btn btn-primary" disabled={pin.length !== 4}>{config.pinConfigurado ? 'Cambiar' : 'Guardar'}</button>
                </form>
              ) : (
                <p className="text-xs text-gray-500">Solo el administrador puede cambiar el PIN.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {verCliente && <PuntosClienteModal cliente={verCliente} onClose={() => { setVerCliente(null); cargar(); }} />}
    </div>
  );
};

export default Puntos;
