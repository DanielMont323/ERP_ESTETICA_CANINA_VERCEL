import React, { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { customersAPI } from '../services/api';

// Buscador de clientes por nombre o teléfono. value = cliente elegido ({_id, name, phone}) o null.
const BuscarCliente = ({ value, onChange, excluirId, placeholder = 'Buscar por nombre o teléfono', ariaLabel = 'Buscar cliente', autoFocus }) => {
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState([]);
  const [abierto, setAbierto] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const pedido = useRef(0);

  useEffect(() => {
    const t = texto.trim();
    if (t.length < 2) { setResultados([]); return undefined; }
    const id = ++pedido.current;
    const timer = setTimeout(async () => {
      setBuscando(true);
      try {
        const seguro = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const r = await customersAPI.getAll({ search: seguro, limit: 8, active: true });
        if (id === pedido.current) setResultados((r.data.data || []).filter(c => String(c._id) !== String(excluirId || '')));
      } catch (e) {
        if (id === pedido.current) setResultados([]);
      } finally {
        if (id === pedido.current) setBuscando(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [texto, excluirId]);

  if (value) {
    return (
      <div className="form-input flex items-center justify-between gap-2" data-testid="cliente-elegido">
        <span className="truncate">{value.name}{value.phone ? <span className="text-gray-500"> · {value.phone}</span> : null}</span>
        <button type="button" onClick={() => { onChange(null); setTexto(''); }} className="text-gray-400 hover:text-gray-700 shrink-0" aria-label="Quitar cliente">
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none z-10" />
      <input
        type="text"
        value={texto}
        onChange={(e) => { setTexto(e.target.value); setAbierto(true); }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        className="form-input pl-9"
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        autoFocus={autoFocus}
      />
      </div>
      {abierto && texto.trim().length >= 2 && (
        <ul className="mt-1 w-full max-h-56 overflow-auto rounded-md border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-card shadow-lg text-sm" role="listbox">
          {buscando && resultados.length === 0 && <li className="px-3 py-2 text-gray-500">Buscando…</li>}
          {!buscando && resultados.length === 0 && <li className="px-3 py-2 text-gray-500">No se encontró ningún cliente</li>}
          {resultados.map(c => (
            <li key={c._id} role="option" aria-selected="false">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onChange({ _id: c._id, name: c.name, phone: c.phone }); setAbierto(false); }}
                className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-dark-surface"
              >
                {c.name} <span className="text-gray-500">· {c.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default BuscarCliente;
