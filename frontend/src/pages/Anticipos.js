import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsPDF from 'jspdf';
import toast from 'react-hot-toast';
import { Wallet, Plus, Search, X, Printer, Download, Share2, Pencil, Ban } from 'lucide-react';
import { anticiposAPI, customersAPI, petsAPI, productsAPI, servicesAPI } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { formatCalendarDate, hoyTepicISO } from '../helpers/dateUtils';
import Autocomplete from '../components/Autocomplete';

// Anticipos: dinero que el cliente deja antes de la venta (por ejemplo al encargar un pedido).
// Cuenta como dinero recibido el día del anticipo; al venderle al cliente se aplica solo.

const METODO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
const ESTADO = {
  pendiente: { texto: 'Pendiente', clase: 'bg-amber-100 text-amber-800' },
  aplicado: { texto: 'Aplicado', clase: 'bg-green-100 text-green-800' },
  cancelado: { texto: 'Cancelado', clase: 'bg-gray-200 text-gray-700' }
};
const PESTANAS = [['pendiente', 'Pendientes'], ['aplicado', 'Aplicados'], ['cancelado', 'Cancelados'], ['', 'Todos']];
const dinero = n => `$${(Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const folioDe = a => String(a?._id || '').slice(-6).toUpperCase();
const fechaISO = f => { const d = new Date(f); return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10); };

// Comprobante de 80 mm para el cliente
function crearComprobante(a) {
  const ancho = 80;
  const pdf = new jsPDF({ unit: 'mm', format: [ancho, 140 + (a.conceptos?.length ? 11 + a.conceptos.length * 9 : 0)] });
  let y = 10;
  const centro = (t, tam = 9, negrita = false) => { pdf.setFont('helvetica', negrita ? 'bold' : 'normal'); pdf.setFontSize(tam); pdf.text(t, ancho / 2, y, { align: 'center' }); y += tam * 0.5; };
  const fila = (izq, der, negrita = false) => { pdf.setFont('helvetica', negrita ? 'bold' : 'normal'); pdf.setFontSize(9); pdf.text(izq, 6, y); pdf.text(der, ancho - 6, y, { align: 'right' }); y += 5; };
  const linea = () => { pdf.setLineDashPattern([1, 1], 0); pdf.line(6, y - 2, ancho - 6, y - 2); y += 3; };
  centro('Barber Dog', 14, true);
  centro('Estética canina · Tepic, Nay.', 8);
  y += 3;
  centro('COMPROBANTE DE ANTICIPO', 10, true);
  y += 2;
  linea();
  fila('Folio', folioDe(a));
  fila('Fecha', formatCalendarDate(a.fecha));
  fila('Cliente', (a.cliente?.name || '').slice(0, 28));
  if (a.mascota?.name) fila('Mascota', a.mascota.name.slice(0, 28));
  fila('Método', METODO[a.metodo] || a.metodo);
  linea();
  if (a.conceptos?.length) {
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8); pdf.text('A cuenta de:', 6, y); y += 4.5;
    a.conceptos.forEach(c => {
      const nombre = `${c.nombre}${c.cantidad > 1 ? ` x${c.cantidad}` : ''}`;
      const partes = pdf.splitTextToSize(nombre, ancho - 34);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8);
      pdf.text(partes, 6, y); pdf.text(dinero(c.monto), ancho - 6, y, { align: 'right' });
      y += partes.length * 4 + 0.5;
    });
    if (sinAsignar(a) > 0) {
      pdf.text('Sin asignar (a favor)', 6, y); pdf.text(dinero(sinAsignar(a)), ancho - 6, y, { align: 'right' }); y += 4.5;
    }
    linea();
  }
  fila('Anticipo', dinero(a.monto), true);
  if (a.usado > 0) fila('Usado en compras', dinero(a.usado));
  if (a.estado !== 'cancelado') fila('Saldo a favor', dinero(a.restante), true);
  else fila('Devuelto', dinero(a.cancelacion?.montoDevuelto));
  if (a.nota) {
    linea();
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8);
    const partes = pdf.splitTextToSize(`Concepto: ${a.nota}`, ancho - 12);
    pdf.text(partes, 6, y); y += partes.length * 4;
  }
  y += 4;
  centro('Se descuenta de su próxima compra.', 8);
  centro('¡Gracias por su preferencia!', 8);
  return pdf;
}

const ComprobanteModal = ({ anticipo, onClose }) => {
  const nombre = `anticipo-${folioDe(anticipo)}.pdf`;
  const imprimir = () => {
    const url = URL.createObjectURL(crearComprobante(anticipo).output('blob'));
    const marco = document.createElement('iframe');
    Object.assign(marco.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    marco.src = url;
    marco.onload = () => {
      try { marco.contentWindow.focus(); marco.contentWindow.print(); } catch (e) { window.open(url, '_blank'); }
      setTimeout(() => { marco.remove(); URL.revokeObjectURL(url); }, 60000);
    };
    document.body.appendChild(marco);
  };
  const descargar = () => { crearComprobante(anticipo).save(nombre); toast.success('Comprobante descargado'); };
  const compartir = async () => {
    try {
      const archivo = new File([crearComprobante(anticipo).output('blob')], nombre, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
        await navigator.share({ files: [archivo], title: `Anticipo ${folioDe(anticipo)}`, text: 'Comprobante de tu anticipo en Barber Dog' });
      } else {
        crearComprobante(anticipo).save(nombre);
        toast('Este equipo no permite compartir; se descargó el PDF');
      }
    } catch (e) {
      if (e?.name !== 'AbortError') toast.error('No se pudo compartir');
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div className="modal-overlay" onClick={onClose} />
      <div className="relative modal-content max-w-sm w-full p-5 space-y-3 animate-slide-up" data-testid="comprobante-anticipo">
        <div className="flex justify-between items-center">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-dark-text">Comprobante de anticipo</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X className="h-5 w-5" /></button>
        </div>
        <div className="text-sm space-y-1 text-gray-800 dark:text-dark-text border rounded-lg p-3 dark:border-dark-border">
          <p><b>{anticipo.cliente?.name}</b>{anticipo.mascota?.name ? ` · ${anticipo.mascota.name}` : ''}</p>
          <p>{formatCalendarDate(anticipo.fecha)} · {METODO[anticipo.metodo]} · Folio {folioDe(anticipo)}</p>
          <p className="text-lg font-semibold">{dinero(anticipo.monto)}</p>
          {anticipo.conceptos?.length > 0 && (
            <ul className="text-gray-700 dark:text-dark-text">
              {anticipo.conceptos.map((c, i) => <li key={i} className="flex justify-between gap-2"><span>{c.nombre}{c.cantidad > 1 ? ` x${c.cantidad}` : ''}</span><span>{dinero(c.monto)}</span></li>)}
              {sinAsignar(anticipo) > 0 && <li className="flex justify-between gap-2 text-gray-500"><span>Sin asignar (a favor)</span><span>{dinero(sinAsignar(anticipo))}</span></li>}
            </ul>
          )}
          {anticipo.nota && <p className="text-gray-600 dark:text-dark-textSecondary">{anticipo.nota}</p>}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button className="btn btn-secondary flex items-center justify-center gap-1" onClick={imprimir}><Printer className="h-4 w-4" /> Imprimir</button>
          <button className="btn btn-secondary flex items-center justify-center gap-1" onClick={descargar}><Download className="h-4 w-4" /> PDF</button>
          <button className="btn btn-primary flex items-center justify-center gap-1" onClick={compartir}><Share2 className="h-4 w-4" /> Enviar</button>
        </div>
      </div>
    </div>
  );
};

// Lista de conceptos para mostrar: "Baño completo x1 $300.00"
const textoConcepto = c => `${c.nombre}${c.cantidad > 1 ? ` x${c.cantidad}` : ''} ${dinero(c.monto)}`;
// Parte del anticipo que no se asignó a ningún concepto (queda a favor)
const sinAsignar = a => (a.conceptos?.length ? Math.round((a.monto - a.conceptos.reduce((s, c) => s + c.monto, 0)) * 100) / 100 : 0);

// A qué productos/servicios va el anticipo y cuánto a cada uno. Deben sumar el monto del anticipo.
const ConceptosAnticipo = ({ conceptos, setConceptos, monto }) => {
  const opciones = useRef({});
  const [llave, setLlave] = useState(0);
  const total = Math.round((parseFloat(monto) || 0) * 100) / 100;
  const asignado = Math.round(conceptos.reduce((s, c) => s + (parseFloat(c.monto) || 0), 0) * 100) / 100;
  const falta = Math.round((total - asignado) * 100) / 100;

  const buscar = async (q) => {
    const [p, s] = await Promise.all([
      productsAPI.getAll({ search: q, limit: 15 }).then(r => r.data.data || []).catch(() => []),
      servicesAPI.getAll({ search: q, limit: 15, active: true }).then(r => r.data.data || []).catch(() => [])
    ]);
    const lista = [
      ...s.map(x => ({ tipo: 'servicio', id: x._id, nombre: x.name, precio: x.price })),
      ...p.map(x => ({ tipo: 'producto', id: x._id, nombre: x.name, precio: x.price }))
    ];
    lista.forEach(o => { opciones.current[`${o.tipo}:${o.id}`] = o; });
    return lista;
  };

  const agregar = (clave) => {
    const o = opciones.current[clave];
    if (!o) return;
    // Se sugiere el precio del catálogo, sin pasar de lo que queda por asignar
    const precio = Number(o.precio) || 0;
    let sugerido = precio > 0 ? precio : (falta > 0 ? falta : '');
    if (sugerido !== '' && falta > 0 && sugerido > falta) sugerido = falta;
    setConceptos([...conceptos, { tipo: o.tipo, id: o.id, nombre: o.nombre, precio, cantidad: 1, monto: sugerido === '' ? '' : String(sugerido) }]);
    setLlave(k => k + 1);
  };
  const cambiar = (i, cambios) => setConceptos(conceptos.map((c, j) => (j === i ? { ...c, ...cambios } : c)));
  // Al cambiar la cantidad, si el monto era el precio × cantidad, se actualiza solo
  const cambiarCantidad = (i, valor) => {
    const c = conceptos[i];
    const antes = Math.round((c.precio || 0) * (parseInt(c.cantidad, 10) || 0) * 100) / 100;
    const n = parseInt(valor, 10);
    const cambios = { cantidad: valor };
    if (c.precio > 0 && n > 0 && Math.round((parseFloat(c.monto) || 0) * 100) === Math.round(antes * 100)) {
      cambios.monto = String(Math.round(c.precio * n * 100) / 100);
    }
    cambiar(i, cambios);
  };

  return (
    <div className="space-y-2 border rounded-lg p-3 dark:border-dark-border" data-testid="conceptos-anticipo">
      <label className="form-label mb-0">¿A qué va el anticipo? (opcional)</label>
      <Autocomplete
        key={llave}
        placeholder="Buscar producto o servicio"
        fetchOptions={buscar}
        displayValue={(o) => o ? `${o.tipo === 'servicio' ? 'Servicio' : 'Producto'} · ${o.nombre}${o.precio ? ` · ${dinero(o.precio)}` : ''}` : ''}
        getOptionValue={(o) => `${o.tipo}:${o.id}`}
        value={null}
        onChange={(clave) => clave && agregar(clave)}
      />
      {conceptos.map((c, i) => (
        <div key={`${c.tipo}-${c.id}-${i}`} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex-1 min-w-[140px] text-gray-800 dark:text-dark-text">
            <span className="text-xs text-gray-500">{c.tipo === 'servicio' ? 'Servicio' : 'Producto'} · </span>{c.nombre}
          </span>
          <label className="flex items-center gap-1 text-xs text-gray-500">Cant.
            <input type="number" min="1" step="1" className="form-input w-16 py-1" value={c.cantidad} onChange={(e) => cambiarCantidad(i, e.target.value)} aria-label={`Cantidad de ${c.nombre}`} />
          </label>
          <label className="flex items-center gap-1 text-xs text-gray-500">$
            <input type="number" min="0" step="0.01" className="form-input w-24 py-1" value={c.monto} onChange={(e) => cambiar(i, { monto: e.target.value })} aria-label={`Anticipo para ${c.nombre}`} />
          </label>
          <button type="button" className="text-red-600" onClick={() => setConceptos(conceptos.filter((_, j) => j !== i))} aria-label={`Quitar ${c.nombre}`}><X className="h-4 w-4" /></button>
        </div>
      ))}
      {conceptos.length > 0 && (
        <p className={`text-xs font-medium ${falta < -0.005 ? 'text-red-600' : 'text-green-700'}`} data-testid="cuadre-conceptos">
          Asignado {dinero(asignado)} de {dinero(total)}
          {falta < -0.005
            ? ` · se pasa por ${dinero(-falta)}: baja algún monto o sube el anticipo`
            : falta > 0.005 ? ` · ${dinero(falta)} quedan a favor sin asignar` : ' ✓'}
        </p>
      )}
    </div>
  );
};

// Alta y edición. En edición, el monto, el método y la fecha solo los cambia el administrador.
const FormularioAnticipo = ({ anticipo, esAdmin, onClose, onGuardado }) => {
  const editando = !!anticipo;
  const [cliente, setCliente] = useState(anticipo?.cliente || null);
  const [mascotas, setMascotas] = useState([]);
  const [mascota, setMascota] = useState(anticipo?.mascota?._id || '');
  const [monto, setMonto] = useState(anticipo ? String(anticipo.monto) : '');
  const [metodo, setMetodo] = useState(anticipo?.metodo || 'efectivo');
  const [fecha, setFecha] = useState(anticipo ? fechaISO(anticipo.fecha) : hoyTepicISO());
  const [nota, setNota] = useState(anticipo?.nota || '');
  const [conceptos, setConceptos] = useState(() => (anticipo?.conceptos || []).map(c => ({
    tipo: c.tipo, id: c[c.tipo]?._id || c[c.tipo], nombre: c.nombre, cantidad: c.cantidad || 1, monto: String(c.monto)
  })));
  const [guardando, setGuardando] = useState(false);
  const bloqueado = editando && !esAdmin;

  useEffect(() => {
    setMascotas([]);
    if (!cliente?._id) return;
    petsAPI.getAll({ owner: cliente._id, active: true, limit: 100 })
      .then(r => setMascotas(r.data.data || []))
      .catch(() => {});
  }, [cliente?._id]);

  const buscarClientes = async (q) => {
    try { return (await customersAPI.getAll({ search: q, limit: 50 })).data.data; } catch (e) { return []; }
  };

  const guardar = async (e) => {
    e.preventDefault();
    if (!cliente?._id) { toast.error('Elige el cliente'); return; }
    if (!(parseFloat(monto) > 0)) { toast.error('Escribe el monto del anticipo'); return; }
    const listaConceptos = conceptos.map(c => ({ tipo: c.tipo, id: c.id, cantidad: parseInt(c.cantidad, 10), monto: parseFloat(c.monto) }));
    if (listaConceptos.length > 0) {
      const suma = Math.round(listaConceptos.reduce((s, c) => s + (c.monto || 0), 0) * 100);
      if (suma > Math.round(parseFloat(monto) * 100)) { toast.error(`Lo asignado (${dinero(suma / 100)}) no puede pasar del anticipo (${dinero(monto)})`); return; }
    }
    setGuardando(true);
    try {
      let r;
      if (editando) {
        const datos = { nota, mascota: mascota || null, conceptos: listaConceptos };
        if (esAdmin) Object.assign(datos, { monto: parseFloat(monto), metodo, fecha });
        r = await anticiposAPI.update(anticipo._id, datos);
        toast.success('Anticipo actualizado');
      } else {
        r = await anticiposAPI.create({ cliente: cliente._id, mascota: mascota || undefined, monto: parseFloat(monto), metodo, fecha, nota, conceptos: listaConceptos });
        toast.success('Anticipo registrado');
      }
      onGuardado(r.data.data, !editando);
    } catch (err) {
      toast.error(err.response?.data?.message || 'No se pudo guardar el anticipo');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div className="modal-overlay" onClick={onClose} />
      <form onSubmit={guardar} className="relative modal-content max-w-md w-full p-5 space-y-3 animate-slide-up max-h-[92vh] overflow-y-auto" data-testid="form-anticipo">
        <div className="flex justify-between items-center">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-dark-text">{editando ? 'Editar anticipo' : 'Registrar anticipo'}</h3>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X className="h-5 w-5" /></button>
        </div>
        <div>
          <label className="form-label">Cliente *</label>
          {editando ? (
            <p className="text-sm font-medium">{cliente?.name} · {cliente?.phone}</p>
          ) : (
            <Autocomplete
              placeholder="Buscar cliente por nombre o teléfono"
              fetchOptions={buscarClientes}
              displayValue={(item) => item ? `${item.name || ''} - ${item.phone || ''}` : ''}
              getOptionValue={(item) => item._id}
              value={cliente}
              onChange={async (id) => {
                if (!id) { setCliente(null); return; }
                try { setCliente((await customersAPI.getById(id)).data.data); } catch (e) { setCliente(null); }
              }}
            />
          )}
        </div>
        {mascotas.length > 0 && (
          <div>
            <label className="form-label">Mascota (opcional)</label>
            <select className="form-input" value={mascota} onChange={(e) => setMascota(e.target.value)}>
              <option value="">— Sin mascota —</option>
              {mascotas.map(m => <option key={m._id} value={m._id}>{m.name}{m.breed ? ` - ${m.breed}` : ''}</option>)}
            </select>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="form-label">Monto *</label>
            <input type="number" min="0" step="0.01" className="form-input" value={monto} onChange={(e) => setMonto(e.target.value)} disabled={bloqueado} placeholder="0.00" aria-label="Monto del anticipo" />
          </div>
          <div>
            <label className="form-label">Método *</label>
            <select className="form-input" value={metodo} onChange={(e) => setMetodo(e.target.value)} disabled={bloqueado} aria-label="Método de pago">
              {Object.entries(METODO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="form-label">Fecha en que lo dio</label>
          <input type="date" className="form-input" value={fecha} max={hoyTepicISO()} onChange={(e) => setFecha(e.target.value)} disabled={bloqueado} />
        </div>
        <ConceptosAnticipo conceptos={conceptos} setConceptos={setConceptos} monto={monto} />
        <div>
          <label className="form-label">Concepto o nota</label>
          <input type="text" className="form-input" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej. plaquitas Hueso y Circular" />
        </div>
        {bloqueado && <p className="text-xs text-gray-500">Solo el administrador puede cambiar el monto, el método o la fecha.</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={guardando}>{guardando ? 'Guardando…' : editando ? 'Guardar' : 'Registrar anticipo'}</button>
        </div>
      </form>
    </div>
  );
};

const Anticipos = () => {
  const { user } = useAuth();
  const esAdmin = user?.role === 'admin';
  const [estado, setEstado] = useState('pendiente');
  const [busqueda, setBusqueda] = useState('');
  const [buscar, setBuscar] = useState('');
  const [page, setPage] = useState(1);
  const [lista, setLista] = useState([]);
  const [paginacion, setPaginacion] = useState({ pages: 1, total: 0 });
  const [resumen, setResumen] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [formulario, setFormulario] = useState(null); // { anticipo? }
  const [comprobante, setComprobante] = useState(null);

  useEffect(() => { const t = setTimeout(() => { setBuscar(busqueda.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [busqueda]);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await anticiposAPI.getAll({ estado: estado || undefined, search: buscar || undefined, page, limit: 50 });
      setLista(r.data.data);
      setPaginacion(r.data.pagination);
      setResumen(r.data.resumen);
    } catch (e) {
      toast.error(e.response?.data?.message || 'No se pudieron cargar los anticipos');
    } finally {
      setCargando(false);
    }
  }, [estado, buscar, page]);

  useEffect(() => { cargar(); }, [cargar]);

  const cancelar = async (a) => {
    const motivo = window.prompt(`Cancelar el anticipo de ${a.cliente?.name}.\nSe le devuelven ${dinero(a.restante)}. Escribe el motivo:`, 'Se le devolvió el dinero');
    if (motivo === null) return;
    try {
      await anticiposAPI.cancelar(a._id, motivo);
      toast.success('Anticipo cancelado');
      cargar();
    } catch (e) {
      toast.error(e.response?.data?.message || 'No se pudo cancelar');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-700 dark:text-dark-text flex items-center gap-2"><Wallet className="h-6 w-6 text-amber-600" /> Anticipos</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-dark-textSecondary">Dinero que dejan los clientes antes de la venta. Al venderles se descuenta solo.</p>
        </div>
        <button className="btn btn-primary flex items-center gap-2" onClick={() => setFormulario({})}><Plus className="h-4 w-4" /> Registrar anticipo</button>
      </div>

      {resumen && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="card"><div className="card-body">
            <p className="text-sm text-gray-500 dark:text-dark-textSecondary">Saldo a favor de clientes</p>
            <p className="text-2xl font-semibold text-gray-900 dark:text-dark-text" data-testid="saldo-anticipos">{dinero(resumen.saldoPendiente)}</p>
            <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-1">{resumen.pendientes} anticipo(s) por usar</p>
          </div></div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {PESTANAS.map(([valor, texto]) => (
          <button key={texto} className={`btn btn-sm ${estado === valor ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setEstado(valor); setPage(1); }}>{texto}</button>
        ))}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input className="form-input pl-10" placeholder="Buscar por cliente, teléfono, nota o producto" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </div>
      </div>

      <div className="card">
        <div className="card-body p-0">
          {cargando && lista.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">Cargando…</p>
          ) : lista.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">No hay anticipos {estado ? ESTADO[estado].texto.toLowerCase() + 's' : ''}.</p>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-dark-border" data-testid="lista-anticipos">
              {lista.map(a => (
                <div key={a._id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-gray-900 dark:text-dark-text">{a.cliente?.name}</span>
                      {a.mascota?.name && <span className="text-sm text-gray-500">· {a.mascota.name}</span>}
                      <span className={`text-xs px-2 py-0.5 rounded-full ${ESTADO[a.estado].clase}`}>{ESTADO[a.estado].texto}</span>
                    </div>
                    <p className="text-sm text-gray-600 dark:text-dark-textSecondary">
                      {formatCalendarDate(a.fecha)} · {METODO[a.metodo]} · Folio {folioDe(a)}{a.usuario?.nombre ? ` · lo registró ${a.usuario.nombre}` : ''}
                    </p>
                    {a.nota && <p className="text-sm text-gray-700 dark:text-dark-text">{a.nota}</p>}
                    {a.conceptos?.length > 0 && (
                      <p className="text-sm text-gray-700 dark:text-dark-text">Para: {a.conceptos.map(textoConcepto).join(' · ')}{sinAsignar(a) > 0 ? ` · Sin asignar ${dinero(sinAsignar(a))}` : ''}</p>
                    )}
                    {a.aplicaciones?.length > 0 && (
                      <p className="text-xs text-gray-500 mt-0.5">
                        Usado en: {a.aplicaciones.map(x => `venta del ${formatCalendarDate(x.venta?.date || x.fecha)} (${dinero(x.monto)})`).join(', ')}
                      </p>
                    )}
                    {a.cancelacion && (
                      <p className="text-xs text-gray-500 mt-0.5">Cancelado el {formatCalendarDate(a.cancelacion.fecha)}: {a.cancelacion.motivo} · devuelto {dinero(a.cancelacion.montoDevuelto)}</p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-lg font-semibold text-gray-900 dark:text-dark-text">{dinero(a.monto)}</p>
                    {a.estado === 'pendiente' && a.usado > 0 && <p className="text-xs text-gray-500">Le quedan {dinero(a.restante)}</p>}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button className="btn btn-secondary btn-sm" title="Comprobante" aria-label="Comprobante" onClick={() => setComprobante(a)}><Printer className="h-4 w-4" /></button>
                    {a.estado !== 'cancelado' && (
                      <button className="btn btn-secondary btn-sm" title="Editar" aria-label="Editar" onClick={() => setFormulario({ anticipo: a })}><Pencil className="h-4 w-4" /></button>
                    )}
                    {esAdmin && a.estado === 'pendiente' && (
                      <button className="btn btn-secondary btn-sm text-red-600" title="Cancelar y devolver" aria-label="Cancelar anticipo" onClick={() => cancelar(a)}><Ban className="h-4 w-4" /></button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {paginacion.pages > 1 && (
        <div className="flex justify-center items-center gap-3">
          <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Anterior</button>
          <span className="text-sm">Página {page} de {paginacion.pages}</span>
          <button className="btn btn-secondary btn-sm" disabled={page >= paginacion.pages} onClick={() => setPage(p => p + 1)}>Siguiente</button>
        </div>
      )}

      {formulario && (
        <FormularioAnticipo
          anticipo={formulario.anticipo}
          esAdmin={esAdmin}
          onClose={() => setFormulario(null)}
          onGuardado={(a, nuevo) => { setFormulario(null); cargar(); if (nuevo) setComprobante(a); }}
        />
      )}
      {comprobante && <ComprobanteModal anticipo={comprobante} onClose={() => setComprobante(null)} />}
    </div>
  );
};

export default Anticipos;
