import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useKeyboardFormNavigation } from '../hooks/useKeyboardFormNavigation';
import { salesAPI, productsAPI, servicesAPI, customersAPI, petsAPI, authAPI, remindersAPI, productCategoriesAPI, puntosAPI, anticiposAPI } from '../services/api';
import { useSearchParams } from 'react-router-dom';
import { avisarCambioRecordatorios } from '../helpers/alertasRecordatorios';
import { etiqueta } from '../helpers/etiquetas';
import toast from 'react-hot-toast';
import { alDobleClic } from '../helpers/dobleClic';
import { SkeletonTable } from '../components/Skeleton';
import Autocomplete from '../components/Autocomplete';
import {
  Plus,
  Search,
  ShoppingCart,
  DollarSign,
  Trash2,
  PlusCircle,
  MinusCircle,
  Edit,
  X,
  XCircle,
  ChevronDown,
  ChevronRight,
  Receipt
} from 'lucide-react';
import TicketVentaModal from '../components/TicketVentaModal';
import { useAuth } from '../contexts/AuthContext';
import { formatCalendarDate, hoyTepicISO } from '../helpers/dateUtils';

// Servicio con cantidad > 1 (ej. "Baño x2"): una mascota por unidad. La unidad 1 usa item.mascota y las
// demás item.mascotasUnidades[i]. Al guardar se registra una línea por mascota (igual que agregar el servicio
// varias veces), así el historial médico y los reportes siguen funcionando sin cambios en el servidor.
// ¿Se pide una mascota por cada unidad? Sí por omisión (Baño x2 → Bruno e Inoue), salvo el transporte (20 km son
// un solo servicio para una mascota). La casilla "Una mascota por unidad" del carrito lo cambia (item.porUnidad).
const pideMascotaPorUnidad = (item) => item.porUnidad ?? !/transporte/i.test(`${item.category?.name || ''} ${item.name || item.item?.name || ''}`);

const mascotasDeServicio = (item) => {
  const q = Math.max(1, Number(item.quantity) || 1);
  if (!pideMascotaPorUnidad(item)) return [item.mascota || ''];
  return Array.from({ length: q }, (_, i) => (i === 0 ? item.mascota : item.mascotasUnidades?.[i]) || '');
};

const separarServiciosPorMascota = (items) => items.flatMap(item => {
  const q = Number(item.quantity) || 1;
  if (item.type !== 'servicio' || q <= 1 || !pideMascotaPorUnidad(item)) return [item];
  const r2 = n => Math.round(n * 100) / 100;
  const precio = r2(Number(item.unitPrice) || 0);
  const montoTotal = item.discountType === 'monto' ? r2(Math.min(Number(item.discountValue) || 0, q * precio)) : 0;
  return mascotasDeServicio(item).map((mascota, i) => {
    let valor = Number(item.discountValue) || 0;
    let descuento = 0;
    if (item.discountType === 'porcentaje') {
      descuento = r2(precio * (Math.min(Math.max(valor, 0), 100) / 100));
    } else if (item.discountType === 'monto') {
      const parte = r2(montoTotal / q);
      descuento = i === q - 1 ? r2(montoTotal - parte * (q - 1)) : parte;
      valor = descuento;
    }
    return {
      ...item,
      quantity: 1,
      mascota,
      mascotasUnidades: undefined,
      discountValue: valor,
      discountAmount: descuento,
      subtotalBeforeDiscount: precio,
      subtotalAfterDiscount: r2(precio - descuento)
    };
  });
});

// Para mostrar una venta: junta las líneas del mismo artículo y precio (un servicio con cantidad > 1 se guarda
// como una línea por unidad). "20 × Transporte Carro" en lugar de veinte "1 × Transporte Carro". Solo visual.
const agruparItemsVenta = (items = []) => {
  const grupos = [];
  items.forEach(it => {
    const clave = `${it.type}|${String(it.item?._id || it.item || '')}|${Number(it.unitPrice) || 0}`;
    const importe = Number(it.subtotalAfterDiscount ?? it.subtotal ?? (it.quantity || 0) * (it.unitPrice || 0)) || 0;
    const mascota = it.mascota?.name;
    const g = grupos.find(x => x.clave === clave);
    if (g) {
      g.quantity += Number(it.quantity) || 0;
      g.importe += importe;
      if (mascota && !g.mascotas.includes(mascota)) g.mascotas.push(mascota);
    } else {
      grupos.push({ clave, item: it.item, type: it.type, unitPrice: it.unitPrice, quantity: Number(it.quantity) || 0, importe, mascotas: mascota ? [mascota] : [] });
    }
  });
  return grupos;
};

// Anticipo que el cliente dio antes de la venta: no cambia el total, solo lo que se cobra hoy.
const montoAnticipo = (v) => Math.max(0, Math.round((parseFloat(v) || 0) * 100) / 100);
// Anticipos registrados del cliente (módulo Anticipos): lo que se aplica de los marcados, sin pasar de "maximo"
const aplicadoRegistrado = (lista, sel, maximo) => Math.round(Math.max(0, Math.min(
  (lista || []).filter(a => sel.includes(a._id)).reduce((s, a) => s + (a.restante || 0), 0),
  maximo
)) * 100) / 100;

// Mascotas del cliente con su peso, a la vista antes de agregar el servicio
const PesoMascotas = ({ mascotas, clienteId }) => {
  const delCliente = mascotas.filter(m => String(m.owner?._id || m.owner) === String(clienteId));
  if (delCliente.length === 0) return null;
  return (
    <div data-peso-mascotas>
      <p className="form-label">Peso de {delCliente.length === 1 ? 'su mascota' : 'sus mascotas'}</p>
      <ul className="flex flex-wrap gap-2">
        {delCliente.map(m => (
          <li key={m._id} className="flex items-center gap-3 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-surface px-3 py-2">
            <span className="min-w-0">
              <span className="block font-medium text-gray-900 dark:text-dark-text">{m.name}</span>
              {m.breed && <span className="block text-xs text-gray-500 dark:text-dark-textSecondary">{m.breed}</span>}
            </span>
            <span className={`whitespace-nowrap font-bold ${m.weight ? 'text-lg text-brand-burgundy' : 'text-sm text-warning-700'}`}>
              {m.weight ? `${m.weight} kg` : 'Sin peso'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

// Mascota en los selectores de la venta: nombre, raza y peso (para cobrar según el tamaño)
const etiquetaMascota = (p) => (p ? `${p.name || ''}${p.breed ? ` - ${p.breed}` : ''}${p.weight ? ` · ${p.weight} kg` : ''}` : '');

// Puntos de lealtad: 1 punto = $1, solo en artículos sin descuento (y sin descuento de empleado)
const puntosEnteros = (v) => Math.max(0, Math.floor(parseFloat(v) || 0));
const montoParaPuntos = (carrito, descuentoEmpleado) => (descuentoEmpleado ? 0 : Math.round(carrito
  .filter(i => !((i.discountAmount || 0) > 0))
  .reduce((s, i) => s + (i.subtotalAfterDiscount ?? (i.quantity * i.unitPrice)), 0) * 100) / 100);
const NOMBRE_NIVEL = { bronce: 'Bronce', plata: 'Plata', oro: 'Oro' };

// Bloque del formulario para usar puntos (venta nueva y edición)
const CampoPuntos = ({ resumen, disponibles, valor, onValor, elegible, cargando }) => {
  if (cargando) return <p className="text-xs text-gray-500">Consultando puntos del cliente…</p>;
  if (!resumen) return null;
  const usar = puntosEnteros(valor);
  const maximo = Math.min(disponibles, Math.floor(elegible));
  const ganaria = Math.floor(Math.max(0, elegible - usar) / 10 * (resumen.multiplicador || 1));
  return (
    <div className="border border-violet-200 bg-violet-50 dark:bg-dark-card dark:border-dark-border rounded-xl p-3 space-y-2" data-testid="campo-puntos">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="form-label mb-0">Puntos del cliente</span>
        <span className="text-sm font-semibold text-violet-700 dark:text-violet-300">
          {disponibles} pts · Nivel {NOMBRE_NIVEL[resumen.nivel] || resumen.nivel}
        </span>
      </div>
      {disponibles > 0 && (
        <div className="flex gap-2">
          <input
            type="number"
            min="0"
            step="1"
            value={valor}
            onChange={(e) => onValor(e.target.value)}
            placeholder="Puntos a usar"
            className="form-input"
            aria-label="Puntos a usar"
          />
          <button type="button" className="btn btn-secondary whitespace-nowrap" onClick={() => onValor(String(maximo))} disabled={maximo <= 0}>
            Usar {maximo}
          </button>
        </div>
      )}
      {usar > maximo && (
        <p className="text-xs text-red-600">
          {usar > disponibles ? `Solo tiene ${disponibles} puntos` : `Máximo ${maximo}: los puntos no aplican en artículos con descuento`}
        </p>
      )}
      {usar > 0 && usar <= maximo && (
        <p className="text-xs text-gray-700 dark:text-dark-text">Descuento por puntos: ${usar}.00 · Le quedarán {disponibles - usar} pts</p>
      )}
      <p className="text-xs text-gray-500">Con esta compra ganará aprox. {ganaria} pts</p>
    </div>
  );
};

// Bloque del formulario para capturar el anticipo (venta nueva y edición)
const CampoAnticipo = ({ monto, nota, onMonto, onNota, total, registrados = [], seleccion = [], onSeleccion }) => {
  const valor = montoAnticipo(monto);
  const aplicado = aplicadoRegistrado(registrados, seleccion, total - valor);
  const saldoRegistrado = Math.round(registrados.reduce((s, a) => s + (a.restante || 0), 0) * 100) / 100;
  const fmt = (n) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);
  return (
    <div className="border border-amber-200 bg-amber-50 dark:bg-dark-card dark:border-dark-border rounded-xl p-3 space-y-2" data-testid="campo-anticipo">
      {registrados.length > 0 && (
        <div className="space-y-1.5 pb-2 border-b border-amber-200 dark:border-dark-border" data-testid="anticipos-registrados">
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Este cliente tiene {fmt(saldoRegistrado)} de anticipo</p>
          {registrados.map(a => (
            <label key={a._id} className="flex items-start gap-2 text-sm text-gray-800 dark:text-dark-text cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={seleccion.includes(a._id)}
                onChange={(e) => onSeleccion(e.target.checked ? [...seleccion, a._id] : seleccion.filter(id => id !== a._id))}
              />
              <span>
                <b>{fmt(a.restante)}</b> · {a.fecha ? formatCalendarDate(a.fecha) : ''} · {a.metodo}
                {a.mascota?.name ? ` · ${a.mascota.name}` : ''}{a.nota ? ` · ${a.nota}` : ''}
                {a.conceptos?.length > 0 && (
                  <span className="block text-xs text-gray-600 dark:text-dark-textSecondary">
                    A cuenta de: {a.conceptos.map(c => `${c.nombre}${c.cantidad > 1 ? ` x${c.cantidad}` : ''} ${fmt(c.monto)}`).join(' · ')}
                    {(() => { const libre = Math.round((a.monto - a.conceptos.reduce((s, c) => s + c.monto, 0)) * 100) / 100; return libre > 0 ? ` · Sin asignar ${fmt(libre)}` : ''; })()}
                  </span>
                )}
              </span>
            </label>
          ))}
          {aplicado > 0 && <p className="text-xs text-gray-700 dark:text-dark-textSecondary">Se aplican {fmt(aplicado)} en esta venta{saldoRegistrado - aplicado > 0.009 ? `; le quedan ${fmt(saldoRegistrado - aplicado)} a favor` : ''}</p>}
        </div>
      )}
      <label className="form-label mb-0">{registrados.length > 0 ? 'Otro anticipo no registrado (opcional)' : 'Anticipo recibido antes (opcional)'}</label>
      <input
        type="number"
        min="0"
        step="0.01"
        value={monto}
        onChange={(e) => onMonto(e.target.value)}
        placeholder="Monto del anticipo"
        className="form-input"
      />
      {valor > 0 && (
        <input
          type="text"
          value={nota}
          onChange={(e) => onNota(e.target.value)}
          placeholder="Nota (ej. lo dio el 20/11 en efectivo)"
          className="form-input"
        />
      )}
      {valor > total + 0.01 ? (
        <p className="text-xs text-red-600">El anticipo es mayor que el total de la venta</p>
      ) : (valor > 0 || aplicado > 0) && (
        <p className="text-sm font-medium text-gray-800 dark:text-dark-text">
          Por pagar hoy: {fmt(Math.round((total - valor - aplicado) * 100) / 100)}
        </p>
      )}
    </div>
  );
};

const Sales = () => {
  const { user } = useAuth();
  const [sales, setSales] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    total: 0,
    pages: 1
  });
  const [products, setProducts] = useState([]);
  const [services, setServices] = useState([]);
  const [pets, setPets] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedSeller, setSelectedSeller] = useState('');
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingSale, setEditingSale] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  // Texto que se manda al servidor: espera a que se deje de escribir para no pedir en cada tecla
  const [busqueda, setBusqueda] = useState('');
  const [selectedDate, setSelectedDate] = useState(''); // Vacío por defecto para mostrar todas
  const [dateRange, setDateRange] = useState({
    startDate: '',
    endDate: '',
    useRange: false
  });
  
  const [cart, setCart] = useState([]);
  const [editCart, setEditCart] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [editCustomer, setEditCustomer] = useState(null);
  const [selectedPet, setSelectedPet] = useState('');
  const [editPet, setEditPet] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [selectedSearchIndex, setSelectedSearchIndex] = useState(-1);
  const [editSearchQuery, setEditSearchQuery] = useState('');
  const [editSearchResults, setEditSearchResults] = useState([]);
  const [editSelectedSearchIndex, setEditSelectedSearchIndex] = useState(-1);
  const [paymentMethod, setPaymentMethod] = useState('efectivo');
  const [editPaymentMethod, setEditPaymentMethod] = useState('efectivo');
  const [payments, setPayments] = useState([{ method: 'efectivo', amount: 0 }]);
  const [editPayments, setEditPayments] = useState([{ method: 'efectivo', amount: 0 }]);
  const [employeeDiscountApplied, setEmployeeDiscountApplied] = useState(false);
  const [editEmployeeDiscountApplied, setEditEmployeeDiscountApplied] = useState(false);
  const [saleChannel, setSaleChannel] = useState('local');
  const [expandedSale, setExpandedSale] = useState(null); // Para expandir detalles en móvil
  const [editSaleChannel, setEditSaleChannel] = useState('local');
  const [customCommission, setCustomCommission] = useState('');
  const [useCustomCommission, setUseCustomCommission] = useState(false);
  const [notes, setNotes] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [anticipo, setAnticipo] = useState('');
  const [anticipoNota, setAnticipoNota] = useState('');
  const [editAnticipo, setEditAnticipo] = useState('');
  const [editAnticipoNota, setEditAnticipoNota] = useState('');
  // Anticipos registrados del cliente (venta nueva y edición) y cuáles se aplican
  const [anticiposCliente, setAnticiposCliente] = useState([]);
  const [anticiposSel, setAnticiposSel] = useState([]);
  const [editAnticiposCliente, setEditAnticiposCliente] = useState([]);
  const [editAnticiposSel, setEditAnticiposSel] = useState([]);
  // Puntos de lealtad (venta nueva y edición)
  const [puntosUsar, setPuntosUsar] = useState('');
  const [puntosCliente, setPuntosCliente] = useState(null);
  const [cargandoPuntos, setCargandoPuntos] = useState(false);
  const [editPuntosUsar, setEditPuntosUsar] = useState('');
  const [editPuntosCliente, setEditPuntosCliente] = useState(null);
  const [cargandoEditPuntos, setCargandoEditPuntos] = useState(false);
  const [amountReceived, setAmountReceived] = useState('');
  const [editAmountReceived, setEditAmountReceived] = useState('');
  const [saleDate, setSaleDate] = useState('');
  const [editSaleDate, setEditSaleDate] = useState('');
  // Formulario compacto: lo poco usado queda plegado hasta que se necesita
  const [verFecha, setVerFecha] = useState(false);
  const [verCatalogo, setVerCatalogo] = useState(false);
  const [masOpciones, setMasOpciones] = useState(false);
  const [editVerCatalogo, setEditVerCatalogo] = useState(false);
  const searchInputRef = useRef(null);
  const formRef = useRef(null);
  const userRole = user?.role || 'user';

  // Anticipo total de la venta (lo escrito a mano + lo que se aplica de los registrados).
  // totalSinPuntos: total de la venta antes del descuento por puntos.
  const anticipoNueva = (totalSinPuntos) => {
    const manual = montoAnticipo(anticipo);
    return Math.round((manual + aplicadoRegistrado(anticiposCliente, anticiposSel, totalSinPuntos - puntosEnteros(puntosUsar) - manual)) * 100) / 100;
  };
  const anticipoEdit = (totalSinPuntos) => {
    const manual = montoAnticipo(editAnticipo);
    return Math.round((manual + aplicadoRegistrado(editAnticiposCliente, editAnticiposSel, totalSinPuntos - puntosEnteros(editPuntosUsar) - manual)) * 100) / 100;
  };

  // Venta abierta desde Recordatorios ("Se va a cobrar ahora"): llega en la URL el cliente, la mascota,
  // el producto de la dosis anterior y la aplicación del carnet cuyo recordatorio se cierra al cobrar.
  const [searchParams, setSearchParams] = useSearchParams();
  const [desdeRecordatorio, setDesdeRecordatorio] = useState(null);
  const precargaPendiente = useRef(null);

  // Listener para evento personalizado de F5 contextual (nueva venta)
  useEffect(() => {
    const handleOpenNewSale = () => {
      setShowModal(true);
      // Colocar foco en el campo de búsqueda de producto después de que el modal se abra
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 100);
    };

    window.addEventListener('openNewSale', handleOpenNewSale);
    return () => window.removeEventListener('openNewSale', handleOpenNewSale);
  }, []);

  useEffect(() => {
    if (searchParams.get('desde') !== 'recordatorio') return;
    const datos = {
      cliente: searchParams.get('cliente'),
      mascota: searchParams.get('mascota'),
      producto: searchParams.get('producto'),
      dias: searchParams.get('dias'),
      carnetId: searchParams.get('carnet'),
      aplicacionId: searchParams.get('aplicacion'),
      titulo: searchParams.get('titulo')
    };
    setSearchParams({}, { replace: true }); // que al recargar no se vuelva a abrir
    if (!datos.cliente) return;
    (async () => {
      try {
        const c = (await customersAPI.getById(datos.cliente)).data.data;
        precargaPendiente.current = datos;
        setDesdeRecordatorio(datos);
        setSelectedCustomer(c);
        setShowModal(true);
      } catch (e) {
        toast.error('No se pudo cargar el cliente del recordatorio');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cuando ya cargaron las mascotas del cliente: seleccionar la mascota y poner el producto en el carrito
  useEffect(() => {
    const d = precargaPendiente.current;
    if (!d || !pets.some(p => p._id === d.mascota)) return;
    precargaPendiente.current = null;
    setSelectedPet(d.mascota);
    if (!d.producto) {
      toast('Agrega el producto de la dosis: no se encontró en el inventario', { icon: 'ℹ️' });
      return;
    }
    productsAPI.getById(d.producto).then(async r => {
      const p = r.data.data;
      if (!p || p.isActive === false) {
        toast('El producto de la dosis anterior ya no está activo; agrégalo manualmente', { icon: 'ℹ️' });
        return;
      }
      // La consulta por ID trae la categoría solo como ID: se busca su nombre para que Ventas la reconozca
      // como vacuna/desparasitante y muestre "Días para próxima dosis" y la mascota.
      if (typeof p.category === 'string' && /^[a-f0-9]{24}$/i.test(p.category)) {
        try {
          const c = (await productCategoriesAPI.getById(p.category)).data.data;
          if (c?.name) p.category = { _id: c._id, name: c.name };
        } catch (e) { /* se queda con lo que venía */ }
      }
      setCart(prev => [...prev, {
        item: p._id,
        type: 'producto',
        quantity: 1,
        unitPrice: Number(p.price),
        name: p.name,
        category: p.category,
        nextDoseDate: '',
        diasProximaDosis: d.dias || '',
        mascota: '',
        aplicaciones: [{ mascota: d.mascota, fechaAplicacion: new Date().toISOString() }],
        discountType: 'ninguno',
        discountValue: 0,
        discountAmount: 0,
        subtotalBeforeDiscount: Number(p.price),
        subtotalAfterDiscount: Number(p.price)
      }]);
    }).catch(() => toast('No se encontró el producto de la dosis anterior; agrégalo manualmente', { icon: 'ℹ️' }));
  }, [pets]);

  // Si se cierra la venta sin cobrar, se olvida el recordatorio
  useEffect(() => { if (!showModal) { setDesdeRecordatorio(null); precargaPendiente.current = null; setVerFecha(false); setVerCatalogo(false); setMasOpciones(false); } }, [showModal]);

  // Navegación por teclado en formulario
  useKeyboardFormNavigation(formRef, showModal);
  
  // Campos manuales para Mercado Libre (solo ADMIN)
  const [manualSubtotal, setManualSubtotal] = useState('');
  const [manualTotal, setManualTotal] = useState('');
  const [manualNetIncome, setManualNetIncome] = useState('');
  const [useManualFinancials, setUseManualFinancials] = useState(false);
  // Mercado Libre con valores manuales (solo admin): cada pieza lleva su propio precio
  const mlPreciosPorPieza = saleChannel === 'mercado_libre' && useManualFinancials && userRole === 'admin';

  const fetchSales = useCallback(async () => {
    try {
      let params = {
        page: pagination.page,
        limit: pagination.limit,
        status: 'completada'
      };
      if (dateRange.useRange) {
        if (dateRange.startDate) params.startDate = dateRange.startDate;
        if (dateRange.endDate) params.endDate = dateRange.endDate;
      } else {
        params.date = selectedDate;
      }
      if (selectedSeller) params.userId = selectedSeller;
      if (busqueda) params.search = busqueda;
      const response = await salesAPI.getAll(params);
      setSales(response.data.data);
      setPagination(response.data.pagination || pagination);
    } catch (error) {
      toast.error('Error al cargar ventas');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, dateRange, pagination.page, pagination.limit, selectedSeller, busqueda]);

  // Al escribir en el buscador se busca en todas las páginas y se vuelve a la página 1
  useEffect(() => {
    const t = setTimeout(() => {
      const nueva = searchTerm.trim();
      if (nueva === busqueda) return;
      setBusqueda(nueva);
      setPagination(p => ({ ...p, page: 1 }));
    }, 400);
    return () => clearTimeout(t);
  }, [searchTerm]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetchSales();
  }, [selectedDate, dateRange.useRange, dateRange.startDate, dateRange.endDate, fetchSales]);

  useEffect(() => {
    fetchProducts();
    fetchServices();
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      const response = await authAPI.getUsers();
      setUsers(response.data.data);
    } catch (error) {
      console.error('Error al cargar usuarios:', error);
    }
  };

  // Función helper para calcular próxima dosis (igual que backend)
  const calculateNextDoseDate = (dias, fechaBase = null) => {
    if (!dias || dias <= 0) return null;
    const baseDate = fechaBase ? new Date(fechaBase) : new Date();
    const nextDate = new Date(baseDate);
    nextDate.setDate(nextDate.getDate() + parseInt(dias));
    return nextDate;
  };

  // Formatear fecha a DD/MM/AAAA
  const formatDateDDMMYYYY = (date) => {
    if (!date) return '';
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  };

  // Atajo ESC para cerrar modales
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (showModal) {
          setShowModal(false);
        }
        if (showEditModal) {
          setShowEditModal(false);
          setEditingSale(null);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showModal, showEditModal]);

  const fetchProducts = async () => {
    try {
      const response = await productsAPI.getAll({ active: true });
      setProducts(response.data.data);
    } catch (error) {
      console.error('Error fetching products:', error);
    }
  };

  const fetchServices = async () => {
    try {
      const response = await servicesAPI.getAll({ active: true, limit: 1000 });
      setServices(response.data.data);
    } catch (error) {
      console.error('Error fetching services:', error);
    }
  };

  // Fetch functions for autocomplete
  const fetchCustomersForAutocomplete = async (searchQuery) => {
    try {
      const response = await customersAPI.getAll({ search: searchQuery, active: true, limit: 1000 });
      return response.data.data;
    } catch (error) {
      console.error('Error al buscar clientes:', error);
      return [];
    }
  };

  const fetchProductsForAutocomplete = async (searchQuery) => {
    try {
      const response = await productsAPI.search(searchQuery);
      return response.data.data;
    } catch (error) {
      console.error('Error al buscar productos:', error);
      return [];
    }
  };

  const fetchServicesForAutocomplete = async (searchQuery) => {
    try {
      const response = await servicesAPI.getAll({ search: searchQuery, active: true, limit: 1000 });
      return response.data.data;
    } catch (error) {
      console.error('Error al buscar servicios:', error);
      return [];
    }
  };

  const fetchPetsForAutocomplete = async (searchQuery) => {
    try {
      const response = await petsAPI.getAll({ search: searchQuery, owner: selectedCustomer?._id, active: true, limit: 1000 });
      return response.data.data;
    } catch (error) {
      console.error('Error al buscar mascotas:', error);
      return [];
    }
  };

  const handleSellerChange = (sellerId) => {
    setSelectedSeller(sellerId);
    setPagination({ ...pagination, page: 1 }); // Reset a página 1 al cambiar vendedor
  };

  const fetchPetsByCustomer = useCallback(async (customerId) => {
    if (!customerId) {
      setPets([]);
      setSelectedPet('');
      return;
    }
    try {
      const response = await petsAPI.getByOwner(customerId, { limit: 1000 });
      setPets(response.data.data);
      setSelectedPet('');
    } catch (error) {
      console.error('Error fetching pets:', error);
      setPets([]);
    }
  }, []);

  // Cargar mascotas cuando cambia el cliente seleccionado
  useEffect(() => {
    fetchPetsByCustomer(selectedCustomer?._id);
    
    // Limpiar mascotas seleccionadas en el carrito cuando cambia el cliente
    if (cart.length > 0) {
      setCart(cart.map(item => ({
        ...item,
        mascota: ''
      })));
    }
  }, [selectedCustomer, fetchPetsByCustomer]);

  // Búsqueda unificada de productos y servicios con debounce
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (searchQuery.trim()) {
        try {
          // Buscar productos
          const productsResponse = await productsAPI.search(searchQuery);
          const products = productsResponse.data.data.map(p => ({ ...p, type: 'producto' }));
          
          // Buscar servicios
          const servicesResponse = await servicesAPI.getAll({ search: searchQuery, active: true, limit: 1000 });
          const services = servicesResponse.data.data.map(s => ({ ...s, type: 'servicio' }));
          
          // Combinar resultados
          const combinedResults = [...products, ...services];
          setSearchResults(combinedResults);
          setSelectedSearchIndex(-1);
        } catch (error) {
          console.error('Error searching:', error);
          setSearchResults([]);
          setSelectedSearchIndex(-1);
        }
      } else {
        setSearchResults([]);
        setSelectedSearchIndex(-1);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Búsqueda unificada de productos y servicios en edición con debounce
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (editSearchQuery.trim()) {
        try {
          // Buscar productos
          const productsResponse = await productsAPI.search(editSearchQuery);
          const products = productsResponse.data.data.map(p => ({ ...p, type: 'producto' }));
          
          // Buscar servicios
          const servicesResponse = await servicesAPI.getAll({ search: editSearchQuery, active: true, limit: 1000 });
          const services = servicesResponse.data.data.map(s => ({ ...s, type: 'servicio' }));
          
          // Combinar resultados
          const combinedResults = [...products, ...services];
          setEditSearchResults(combinedResults);
          setEditSelectedSearchIndex(-1);
        } catch (error) {
          console.error('Error searching in edit:', error);
          setEditSearchResults([]);
          setEditSelectedSearchIndex(-1);
        }
      } else {
        setEditSearchResults([]);
        setEditSelectedSearchIndex(-1);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [editSearchQuery]);

  // Sincronizar payment con total del carrito cuando hay un solo payment en efectivo
  useEffect(() => {
    if (payments.length === 1 && payments[0].method === 'efectivo') {
      const total = employeeDiscountApplied
        ? cart.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0) * 0.80
        : cart.reduce((sum, item) => sum + (item.subtotalAfterDiscount ?? (item.quantity * item.unitPrice)), 0);
      setPayments([{ method: 'efectivo', amount: Math.max(0, Math.round((total - anticipoNueva(total) - puntosEnteros(puntosUsar)) * 100) / 100) }]);
    }
  }, [cart, employeeDiscountApplied, anticipo, puntosUsar, anticiposCliente, anticiposSel]); // eslint-disable-line react-hooks/exhaustive-deps

  // Anticipos registrados del cliente de la venta nueva: se marcan todos para aplicarse
  useEffect(() => {
    setAnticiposCliente([]);
    setAnticiposSel([]);
    if (!selectedCustomer?._id) return;
    let vigente = true;
    anticiposAPI.pendientesCliente(selectedCustomer._id)
      .then(r => {
        if (!vigente) return;
        const lista = r.data.data || [];
        setAnticiposCliente(lista);
        setAnticiposSel(lista.map(a => a._id));
        if (lista.length > 0) toast(`Este cliente tiene ${formatCurrency(r.data.saldo)} de anticipo`, { icon: '💰' });
      })
      .catch(() => {});
    return () => { vigente = false; };
  }, [selectedCustomer?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Anticipos en la edición: los pendientes del cliente más los que ya usa esta venta (con lo que usó)
  useEffect(() => {
    setEditAnticiposCliente([]);
    setEditAnticiposSel([]);
    if (!editCustomer?._id || !editingSale) return;
    const mismoCliente = String(editingSale.customer?._id || editingSale.customer || '') === String(editCustomer._id);
    const usados = mismoCliente ? (editingSale.anticipo?.aplicados || []) : [];
    let vigente = true;
    anticiposAPI.pendientesCliente(editCustomer._id)
      .then(r => {
        if (!vigente) return;
        const lista = (r.data.data || []).map(a => ({ ...a }));
        for (const u of usados) {
          const id = String(u.anticipo?._id || u.anticipo);
          const ya = lista.find(a => a._id === id);
          if (ya) ya.restante = Math.round((ya.restante + u.monto) * 100) / 100;
          else lista.push({ _id: id, restante: u.monto, fecha: u.fecha, metodo: u.metodo });
        }
        setEditAnticiposCliente(lista);
        setEditAnticiposSel(usados.map(u => String(u.anticipo?._id || u.anticipo)));
      })
      .catch(() => {});
    return () => { vigente = false; };
  }, [editCustomer?._id, editingSale?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Puntos del cliente seleccionado en la venta nueva
  useEffect(() => {
    setPuntosUsar('');
    setPuntosCliente(null);
    if (!selectedCustomer?._id) return;
    let vigente = true;
    setCargandoPuntos(true);
    puntosAPI.getCliente(selectedCustomer._id)
      .then(r => { if (vigente) setPuntosCliente(r.data.data); })
      .catch(() => {})
      .finally(() => { if (vigente) setCargandoPuntos(false); });
    return () => { vigente = false; };
  }, [selectedCustomer?._id]);

  // Puntos del cliente en la edición: a su saldo se suman los que ya usó en esta misma venta
  useEffect(() => {
    setEditPuntosCliente(null);
    if (!editCustomer?._id || !editingSale) return;
    let vigente = true;
    setCargandoEditPuntos(true);
    puntosAPI.getCliente(editCustomer._id)
      .then(r => { if (vigente) setEditPuntosCliente(r.data.data); })
      .catch(() => {})
      .finally(() => { if (vigente) setCargandoEditPuntos(false); });
    return () => { vigente = false; };
  }, [editCustomer?._id, editingSale?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sincronizar pagos con el total del carrito en modo edición
  useEffect(() => {
    // Solo sincronizar automáticamente si hay un solo pago en efectivo
    // No redistribuir pagos mixtos para permitir ajustes manuales del usuario
    if (editPayments.length === 1 && editPayments[0].method === 'efectivo') {
      const total = editEmployeeDiscountApplied
        ? editCart.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0) * 0.80
        : editCart.reduce((sum, item) => sum + (item.subtotalAfterDiscount ?? (item.quantity * item.unitPrice)), 0);
      setEditPayments([{ method: 'efectivo', amount: Math.max(0, Math.round((total - anticipoEdit(total) - puntosEnteros(editPuntosUsar)) * 100) / 100) }]);
    }
  }, [editCart, editEmployeeDiscountApplied, editAnticipo, editPuntosUsar, editAnticiposCliente, editAnticiposSel]); // eslint-disable-line react-hooks/exhaustive-deps

  // Manejo de teclas para navegación por teclado en buscador
  const handleSearchKeyDown = async (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (searchResults.length > 0) {
        setSelectedSearchIndex(prev => 
          prev < searchResults.length - 1 ? prev + 1 : prev
        );
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (searchResults.length > 0) {
        setSelectedSearchIndex(prev => prev > 0 ? prev - 1 : -1);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setSearchResults([]);
      setSelectedSearchIndex(-1);
      setSearchQuery('');
      searchInputRef.current?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      
      if (selectedSearchIndex >= 0 && searchResults[selectedSearchIndex]) {
        // Hay un resultado seleccionado - agregarlo al carrito
        const item = searchResults[selectedSearchIndex];
        addToCart(item, item.type);
        setSearchQuery('');
        setSearchResults([]);
        setSelectedSearchIndex(-1);
        toast.success(`${item.name} agregado al carrito`);
        
        // Mantener foco en el campo para escaneo continuo
        setTimeout(() => {
          searchInputRef.current?.focus();
        }, 100);
      } else if (searchQuery.trim()) {
        // No hay selección - comportamiento original de lector de código de barras
        try {
          const response = await productsAPI.search(searchQuery);
          const results = response.data.data;

          if (results.length === 1) {
            // Producto único encontrado - agregar automáticamente
            const product = results[0];
            addToCart(product, 'producto');
            setSearchQuery('');
            setSearchResults([]);
            setSelectedSearchIndex(-1);
            toast.success(`${product.name} agregado al carrito`);
            
            // Mantener foco en el campo para escaneo continuo
            setTimeout(() => {
              searchInputRef.current?.focus();
            }, 100);
          } else if (results.length === 0) {
            toast.error('Producto no encontrado');
          } else if (results.length > 1) {
            // Múltiples resultados - seleccionar el primero automáticamente
            setSelectedSearchIndex(0);
          }
        } catch (error) {
          toast.error('Error al buscar producto');
        }
      }
    }
  };

  const addToCart = (item, type) => {
    // Para servicios: NO agrupar automáticamente (cada servicio es un item separado)
    // Esto permite que el mismo servicio para diferentes mascotas se mantenga separado
    // Para productos: agrupar por item y type (mascota opcional)
    let existingItem = null;

    if (type === 'servicio' || mlPreciosPorPieza) {
      // Servicios: no agrupar, siempre crear nuevo item.
      // Mercado Libre con valores manuales: cada pieza en su renglón para ponerle su propio precio.
      existingItem = null;
    } else {
      // Productos: buscar item con mismo item y type (sin importar mascota)
      existingItem = cart.find(cartItem =>
        cartItem.item === item._id &&
        cartItem.type === type
      );
    }

    // Calcular precio con descuento si existe
    const discountPercentage = Number(item.discountPercentage) || 0;
    const finalPrice = discountPercentage > 0
      ? Math.round((Number(item.price) * (1 - discountPercentage / 100)) * 100) / 100
      : Number(item.price);

    if (existingItem) {
      const newQuantity = existingItem.quantity + 1;
      const newSubtotalBeforeDiscount = newQuantity * existingItem.unitPrice;
      
      // Recalcular descuento basado en el nuevo subtotal (misma lógica que updateQuantity)
      let newDiscountAmount = 0;
      if (existingItem.discountType === 'porcentaje') {
        newDiscountAmount = Math.round((newSubtotalBeforeDiscount * (existingItem.discountValue / 100)) * 100) / 100;
      } else if (existingItem.discountType === 'monto') {
        newDiscountAmount = Math.round(Math.min(existingItem.discountValue, newSubtotalBeforeDiscount) * 100) / 100;
      }
      
      const newSubtotalAfterDiscount = Math.round((newSubtotalBeforeDiscount - newDiscountAmount) * 100) / 100;

      setCart(cart.map(cartItem =>
        cartItem.item === item._id && cartItem.type === type
          ? {
              ...cartItem,
              quantity: newQuantity,
              subtotalBeforeDiscount: Math.round(newSubtotalBeforeDiscount * 100) / 100,
              discountAmount: newDiscountAmount,
              subtotalAfterDiscount: newSubtotalAfterDiscount
            }
          : cartItem
      ));
    } else {
      setCart([...cart, {
        item: item._id,
        type,
        quantity: 1,
        unitPrice: Number(item.price), // Precio original sin descuento
        precioLista: Number(item.price), // Para regresar al precio normal si se quita Mercado Libre
        name: item.name,
        category: item.category,
        nextDoseDate: '',
        diasProximaDosis: '',
        mascota: '',
        aplicaciones: [],
        // Campos de descuento por item
        discountType: 'ninguno',
        discountValue: 0,
        discountAmount: 0,
        subtotalBeforeDiscount: Number(item.price),
        subtotalAfterDiscount: Number(item.price)
      }]);
    }
  };

  const removeFromCart = (index) => {
    setCart(cart.filter((_, i) => i !== index));
  };

  const handleEditSale = async (sale) => {
    try {
      setEditingSale(sale);
      
      // Categorías de los productos (la venta solo trae el ID): para reconocer vacunas/desparasitantes
      // (la lista de ventas no siempre trae la categoría del producto: se consulta el producto)
      const idDe = v => (v && typeof v === 'object' ? v._id : v) || '';
      const categoriaDe = {};
      await Promise.all([...new Set(sale.items.filter(it => it.type === 'producto').map(it => String(idDe(it.item))))].map(async pid => {
        try {
          const original = sale.items.find(it => String(idDe(it.item)) === pid)?.item;
          let cat = original && typeof original === 'object' ? original.category : undefined;
          if (cat === undefined) cat = (await productsAPI.getById(pid)).data.data?.category;
          if (typeof cat === 'string' && /^[a-f0-9]{24}$/i.test(cat)) {
            const c = (await productCategoriesAPI.getById(cat)).data.data;
            cat = c?.name ? { _id: c._id, name: c.name } : cat;
          }
          categoriaDe[pid] = cat;
        } catch (e) { /* sin categoría */ }
      }));

      // Cargar datos de la venta en el formulario de edición
      setEditCart(sale.items.map(item => ({
        category: item.type === 'producto' ? categoriaDe[String(idDe(item.item))] : undefined,
        item: item.item._id || item.item,
        type: item.type,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        name: item.item?.name || 'Producto',
        // Campos de descuento
        discountType: item.discountType || 'ninguno',
        discountValue: item.discountValue || 0,
        discountAmount: item.discountAmount || 0,
        subtotalBeforeDiscount: item.subtotalBeforeDiscount || (item.quantity * item.unitPrice),
        // Se suma lo que se pagó con puntos: ese descuento se vuelve a aplicar con el campo de puntos
        subtotalAfterDiscount: item.subtotalAfterDiscount != null ? Math.round((item.subtotalAfterDiscount + (item.descuentoPuntos || 0)) * 100) / 100 : (item.quantity * item.unitPrice),
        // Mascota asociada al item
        mascota: item.mascota?._id || item.mascota || '',
        // Campos de vacunación
        nextDoseDate: item.nextDoseDate || null,
        diasProximaDosis: item.diasProximaDosis || '',
        aplicaciones: (item.aplicaciones && item.aplicaciones.length)
          ? item.aplicaciones.map(a => ({ mascota: idDe(a.mascota), fechaAplicacion: a.fechaAplicacion, proximaDosis: a.proximaDosis }))
          : (item.mascota ? Array.from({ length: item.quantity || 1 }, () => ({ mascota: idDe(item.mascota) })) : [])
      })));
      
      setEditCustomer(sale.customer || null);
      setEditPet(sale.mascota?._id || sale.mascota || '');
      setEditPaymentMethod(sale.paymentMethod || 'efectivo');
      setEditSaleChannel(sale.saleChannel || 'local');
      setEditNotes(sale.notes || '');
      const anticipoManual = Math.round(((sale.anticipo?.monto || 0) - (sale.anticipo?.aplicados || []).reduce((s, a) => s + (a.monto || 0), 0)) * 100) / 100;
      setEditAnticipo(anticipoManual > 0 ? String(anticipoManual) : '');
      setEditAnticipoNota(sale.anticipo?.nota || '');
      setEditPuntosUsar(sale.puntos?.canjeados ? String(sale.puntos.canjeados) : '');
      setEditAmountReceived(sale.amountReceived?.toString() || '');
      setEditEmployeeDiscountApplied(sale.employeeDiscountApplied || false);
      
      // Cargar fecha de la venta
      const saleDate = sale.date ? new Date(sale.date) : null;
      const formattedDate = saleDate && !isNaN(saleDate.getTime()) 
        ? `${saleDate.getUTCFullYear()}-${String(saleDate.getUTCMonth() + 1).padStart(2, '0')}-${String(saleDate.getUTCDate()).padStart(2, '0')}` 
        : '';
      setEditSaleDate(formattedDate);
      
      // Cargar pagos divididos si existen
      if (sale.payments && sale.payments.length > 0) {
        setEditPayments(sale.payments.map(p => ({
          method: p.method,
          amount: p.amount
        })));
      } else {
        // Compatibilidad con ventas antiguas
        setEditPayments([{ method: sale.paymentMethod || 'efectivo', amount: sale.total || 0 }]);
      }
      
      // Cargar mascotas del cliente si existe
      if (sale.customer) {
        await fetchPetsByCustomer(sale.customer._id || sale.customer);
      }
      
      // Asegurar que las mascotas individuales de los items estén en el array de mascotas
      const itemPets = sale.items
        .filter(item => item.mascota)
        .map(item => item.mascota._id || item.mascota);
      
      if (itemPets.length > 0) {
        setPets(prev => {
          const existingIds = prev.map(p => p._id);
          const newPets = itemPets.filter(id => !existingIds.includes(id));
          // Si hay mascotas que no están en el array, agregarlas
          if (newPets.length > 0) {
            return [...prev, ...newPets.map(id => ({ _id: id, name: 'Mascota', type: 'Desconocido' }))];
          }
          return prev;
        });
      }
      
      setEditVerCatalogo(false);
      setShowEditModal(true);
    } catch (error) {
      console.error('Error al cargar venta para editar:', error);
      toast.error('Error al cargar venta para editar');
    }
  };

  const handleCancelSale = async (sale) => {
    if (!window.confirm(`¿Estás seguro de cancelar la venta por $${sale.total.toFixed(2)}?`)) {
      return;
    }

    try {
      await salesAPI.cancel(sale._id);
      toast.success('Venta cancelada correctamente');
      fetchSales();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al cancelar venta');
    }
  };

  const handleSaveEdit = async () => {
    if (editCart.length === 0) {
      toast.error('La venta debe tener al menos un item');
      return;
    }

    // Validar pagos
    const totalPayments = editPayments.reduce((sum, p) => sum + p.amount, 0);
    const subtotal = editCart.reduce((sum, item) => sum + (item.subtotalBeforeDiscount || (item.quantity * item.unitPrice)), 0);
    const totalDiscount = editEmployeeDiscountApplied
      ? Math.round((subtotal * 0.20) * 100) / 100
      : editCart.reduce((sum, item) => sum + (item.discountAmount ?? 0), 0);
    const totalVenta = editEmployeeDiscountApplied
      ? Math.round((subtotal * 0.80) * 100) / 100
      : editCart.reduce((sum, item) => sum + (item.subtotalAfterDiscount ?? (item.quantity * item.unitPrice)), 0);
    const tolerance = 0.01;
    const puntosEdit = puntosEnteros(editPuntosUsar);
    if (puntosEdit > 0) {
      if (!editCustomer?._id) { toast.error('Para usar puntos la venta necesita un cliente'); return; }
      const disponiblesEdit = (editPuntosCliente?.saldo || 0) + (String(editingSale?.customer?._id || editingSale?.customer || '') === String(editCustomer._id) ? (editingSale?.puntos?.canjeados || 0) : 0);
      if (puntosEdit > disponiblesEdit) { toast.error(`El cliente solo tiene ${disponiblesEdit} puntos`); return; }
      if (puntosEdit > montoParaPuntos(editCart, editEmployeeDiscountApplied) + tolerance) { toast.error('Los puntos no aplican en artículos con descuento'); return; }
    }
    if (montoAnticipo(editAnticipo) > totalVenta - puntosEdit + tolerance) {
      toast.error('El anticipo es mayor que el total de la venta');
      return;
    }
    // Los pagos cubren solo lo que falta (total - puntos - anticipo)
    const total = Math.round((totalVenta - anticipoEdit(totalVenta) - puntosEdit) * 100) / 100;
    
    // Verificar si hay pagos en efectivo
    const hasCashPayment = editPayments.some(p => p.method === 'efectivo');
    
    if (hasCashPayment) {
      // Con efectivo, permitir sobrepago (el excedente será el cambio)
      if (totalPayments < total - tolerance) {
        const missing = total - totalPayments;
        toast.error(`Faltan $${missing.toFixed(2)} para completar el pago. Por favor ajusta los pagos.`);
        return;
      }
    } else {
      // Sin efectivo, el pago debe ser exacto
      if (Math.abs(totalPayments - total) > tolerance) {
        const diff = totalPayments - total;
        if (diff > 0) {
          toast.error(`Los pagos exceden el total en $${diff.toFixed(2)}. Por favor ajusta los pagos.`);
        } else {
          toast.error(`Faltan $${Math.abs(diff).toFixed(2)} para completar el pago. Por favor ajusta los pagos.`);
        }
        return;
      }
    }

    // Validar que todos los servicios tengan mascota asociada
    const servicesWithoutPet = editCart.filter(item => item.type === 'servicio' && mascotasDeServicio(item).some(m => !m));
    if (servicesWithoutPet.length > 0) {
      const serviceNames = servicesWithoutPet.map(s => s.name).join(', ');
      toast.error(`Los siguientes servicios requieren una mascota: ${serviceNames}`);
      return;
    }

    try {
      const updateData = {
        items: separarServiciosPorMascota(editCart).map(item => ({
          type: item.type,
          item: item.item,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountType: item.discountType || 'ninguno',
          discountValue: item.discountValue || 0,
          discountAmount: item.discountAmount || 0,
          subtotalBeforeDiscount: item.subtotalBeforeDiscount || (item.quantity * item.unitPrice),
          subtotalAfterDiscount: item.subtotalAfterDiscount || (item.quantity * item.unitPrice),
          nextDoseDate: item.nextDoseDate || null,
          diasProximaDosis: item.diasProximaDosis ? parseInt(item.diasProximaDosis) : null,
          mascota: item.mascota || null,
          aplicaciones: item.aplicaciones && item.aplicaciones.length > 0 ? item.aplicaciones : null
        })),
        payments: editPayments,
        employeeDiscountApplied: editEmployeeDiscountApplied,
        employeeDiscountPercentage: editEmployeeDiscountApplied ? 20 : 0,
        customer: editCustomer?._id || null,
        mascota: editPet || null,
        saleChannel: editSaleChannel,
        notes: editNotes,
        anticipo: montoAnticipo(editAnticipo) > 0 ? { monto: montoAnticipo(editAnticipo), nota: editAnticipoNota } : null,
        anticiposAplicar: editCustomer?._id ? editAnticiposSel : [],
        ...(editingSale?.puntos && { puntosCanjear: puntosEdit }),
        ...(editSaleDate && { date: editSaleDate })
      };

      await salesAPI.update(editingSale._id, updateData);
      toast.success('Venta actualizada correctamente');
      setShowEditModal(false);
      setEditingSale(null);
      setEditCart([]);
      setEditPayments([{ method: 'efectivo', amount: 0 }]);
      fetchSales();
    } catch (error) {
      console.error('Error al actualizar venta:', error);
      toast.error(error.response?.data?.message || 'Error al actualizar venta');
    }
  };

  const handleCloseEditModal = () => {
    setShowEditModal(false);
    setEditVerCatalogo(false);
    setEditingSale(null);
    setEditCart([]);
    setEditCustomer(null);
    setEditPet('');
    setEditPaymentMethod('efectivo');
    setEditSaleChannel('local');
    setEditNotes('');
    setEditAnticipo('');
    setEditAnticipoNota('');
    setEditAnticiposCliente([]);
    setEditAnticiposSel([]);
    setEditPuntosUsar('');
    setEditPuntosCliente(null);
    setEditAmountReceived('');
    setEditSearchQuery('');
    setEditSearchResults([]);
    setEditSelectedSearchIndex(-1);
    setEditSaleDate('');
  };

  const addToEditCart = (item, type) => {
    // Para servicios: NO agrupar automáticamente (cada servicio es un item separado)
    // Esto permite que el mismo servicio para diferentes mascotas se mantenga separado
    // Para productos: agrupar por item y type (mascota opcional)
    let existingItem = null;

    if (type === 'servicio') {
      // Servicios: no agrupar, siempre crear nuevo item
      existingItem = null;
    } else {
      // Productos: buscar item con mismo item y type (sin importar mascota)
      existingItem = editCart.find(cartItem =>
        cartItem.item === item._id &&
        cartItem.type === type
      );
    }

    if (existingItem) {
      const newQuantity = existingItem.quantity + 1;
      const newSubtotalBeforeDiscount = newQuantity * existingItem.unitPrice;
      
      // Recalcular descuento basado en el nuevo subtotal
      let newDiscountAmount = 0;
      if (existingItem.discountType === 'porcentaje') {
        newDiscountAmount = Math.round((newSubtotalBeforeDiscount * (existingItem.discountValue / 100)) * 100) / 100;
      } else if (existingItem.discountType === 'monto') {
        newDiscountAmount = Math.round(Math.min(existingItem.discountValue, newSubtotalBeforeDiscount) * 100) / 100;
      }
      
      const newSubtotalAfterDiscount = Math.round((newSubtotalBeforeDiscount - newDiscountAmount) * 100) / 100;

      setEditCart(editCart.map(cartItem =>
        cartItem.item === item._id && cartItem.type === type
          ? {
              ...cartItem,
              quantity: newQuantity,
              subtotalBeforeDiscount: Math.round(newSubtotalBeforeDiscount * 100) / 100,
              discountAmount: newDiscountAmount,
              subtotalAfterDiscount: newSubtotalAfterDiscount
            }
          : cartItem
      ));
    } else {
      setEditCart([...editCart, {
        item: item._id,
        type,
        quantity: 1,
        unitPrice: item.price,
        name: item.name,
        // Categoría y datos de vacunación: para que al agregar una vacuna/desparasitante en la edición
        // aparezcan la mascota por unidad y los días para próxima dosis (igual que en una venta nueva)
        category: item.category,
        mascota: '',
        nextDoseDate: null,
        diasProximaDosis: '',
        aplicaciones: type === 'producto' && editPet && /^vacunas?$|desparasitante/i.test(String(item.category?.name || item.category || '')) ? [{ mascota: editPet, fechaAplicacion: new Date().toISOString() }] : [],
        discountType: 'ninguno',
        discountValue: 0,
        discountAmount: 0,
        subtotalBeforeDiscount: item.price,
        subtotalAfterDiscount: item.price
      }]);
    }
  };

  const removeFromEditCart = (index) => {
    setEditCart(editCart.filter((_, i) => i !== index));
  };

  const updateEditQuantity = (index, quantity) => {
    if (quantity <= 0) {
      removeFromEditCart(index);
    } else {
      // Recalcular subtotal y descuento con la nueva cantidad (antes solo cambiaba la cantidad y el total no se movía)
      setEditCart(editCart.map((item, i) => {
        if (i !== index) return item;
        const r2 = n => Math.round(n * 100) / 100;
        const subtotalBeforeDiscount = r2(quantity * item.unitPrice);
        let discountAmount = 0;
        if (item.discountType === 'porcentaje') {
          discountAmount = r2(subtotalBeforeDiscount * (Math.min(Math.max(Number(item.discountValue) || 0, 0), 100) / 100));
        } else if (item.discountType === 'monto') {
          discountAmount = r2(Math.min(Number(item.discountValue) || 0, subtotalBeforeDiscount));
        }
        return { ...item, quantity, subtotalBeforeDiscount, discountAmount, subtotalAfterDiscount: r2(subtotalBeforeDiscount - discountAmount) };
      }));
    }
  };

  const updateEditItemDiscount = (index, field, value) => {
    if (editEmployeeDiscountApplied) {
      toast.error('No puedes aplicar descuentos individuales mientras está activo el descuento de empleado del 20%');
      return;
    }
    
    setEditCart(editCart.map((item, i) => {
      if (i === index) {
        const newItem = { ...item };
        
        if (field === 'discountType') {
          newItem.discountType = value;
          if (value === 'ninguno') {
            newItem.discountValue = 0;
            newItem.discountAmount = 0;
          }
        } else if (field === 'discountValue') {
          newItem.discountValue = parseFloat(value) || 0;
        }
        
        const subtotalBeforeDiscount = item.quantity * item.unitPrice;
        newItem.subtotalBeforeDiscount = Math.round(subtotalBeforeDiscount * 100) / 100;
        
        if (newItem.discountType === 'porcentaje') {
          const percentage = Math.min(Math.max(newItem.discountValue, 0), 100);
          newItem.discountAmount = Math.round((subtotalBeforeDiscount * (percentage / 100)) * 100) / 100;
        } else if (newItem.discountType === 'monto') {
          const discountAmount = Math.min(newItem.discountValue, subtotalBeforeDiscount);
          newItem.discountAmount = Math.round(discountAmount * 100) / 100;
        } else {
          newItem.discountAmount = 0;
        }
        
        newItem.subtotalAfterDiscount = Math.round((subtotalBeforeDiscount - newItem.discountAmount) * 100) / 100;
        return newItem;
      }
      return item;
    }));
  };

  const addEditPayment = () => {
    if (editPayments.length < 3) {
      // Obtener métodos ya seleccionados
      const selectedMethods = editPayments.map(p => p.method);
      const allMethods = ['efectivo', 'tarjeta', 'transferencia'];
      // Encontrar el primer método disponible
      const availableMethod = allMethods.find(method => !selectedMethods.includes(method)) || 'efectivo';
      setEditPayments([...editPayments, { method: availableMethod, amount: 0 }]);
    } else {
      toast.error('Máximo 3 métodos de pago permitidos');
    }
  };

  const removeEditPayment = (index) => {
    if (editPayments.length > 1) {
      setEditPayments(editPayments.filter((_, i) => i !== index));
    }
  };

  const updateEditPayment = (index, field, value) => {
    setEditPayments(editPayments.map((payment, i) => {
      if (i === index) {
        if (field === 'method') {
          return { ...payment, method: value };
        } else if (field === 'amount') {
          return { ...payment, amount: parseFloat(value) || 0 };
        }
      }
      return payment;
    }));
  };

  // Obtener métodos de pago disponibles para edición (excluyendo los ya seleccionados en otros pagos)
  const getAvailableEditPaymentMethods = (currentIndex) => {
    const selectedMethods = editPayments
      .map((p, i) => i !== currentIndex ? p.method : null)
      .filter(m => m !== null);
    const allMethods = ['efectivo', 'tarjeta', 'transferencia'];
    // Si solo hay 1 pago, mostrar todos los métodos
    if (editPayments.length === 1) {
      return allMethods;
    }
    return allMethods.filter(method => !selectedMethods.includes(method));
  };

  const handleEditEmployeeDiscountToggle = (checked) => {
    if (checked) {
      // Activar descuento de empleado: eliminar todos los descuentos individuales
      const updatedCart = editCart.map(item => ({
        ...item,
        discountType: 'ninguno',
        discountValue: 0,
        discountAmount: 0,
        subtotalBeforeDiscount: item.quantity * item.unitPrice,
        subtotalAfterDiscount: item.quantity * item.unitPrice
      }));
      setEditCart(updatedCart);
      setEditEmployeeDiscountApplied(true);
      
      // Actualizar el monto del pago al nuevo total con descuento solo si hay un solo payment en efectivo
      if (editPayments.length === 1 && editPayments[0].method === 'efectivo') {
        const subtotal = editCart.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);
        const newTotal = subtotal * 0.80; // 20% descuento
        setEditPayments([{ method: 'efectivo', amount: Math.round(newTotal * 100) / 100 }]);
      }
    } else {
      // Desactivar descuento de empleado
      setEditEmployeeDiscountApplied(false);
      
      // Actualizar el monto del pago al total sin descuento solo si hay un solo payment en efectivo
      if (editPayments.length === 1 && editPayments[0].method === 'efectivo') {
        const newTotal = editCart.reduce((sum, item) => sum + (item.subtotalAfterDiscount ?? (item.quantity * item.unitPrice)), 0);
        setEditPayments([{ method: 'efectivo', amount: Math.round(newTotal * 100) / 100 }]);
      }
    }
  };

  const updateQuantity = (index, quantity) => {
    if (quantity <= 0) {
      removeFromCart(index);
    } else {
      setCart(cart.map((item, i) => {
        if (i === index) {
          const newItem = { ...item, quantity };
          // Recalcular descuento
          const subtotalBeforeDiscount = quantity * item.unitPrice;
          newItem.subtotalBeforeDiscount = Math.round(subtotalBeforeDiscount * 100) / 100;
          
          if (item.discountType === 'porcentaje') {
            newItem.discountAmount = Math.round((subtotalBeforeDiscount * (item.discountValue / 100)) * 100) / 100;
          } else if (item.discountType === 'monto') {
            newItem.discountAmount = Math.round(Math.min(item.discountValue, subtotalBeforeDiscount) * 100) / 100;
          } else {
            newItem.discountAmount = 0;
          }
          
          newItem.subtotalAfterDiscount = Math.round((subtotalBeforeDiscount - newItem.discountAmount) * 100) / 100;
          return newItem;
        }
        return item;
      }));
    }
  };

  // Renglón con precio nuevo: recalcula subtotal y descuento con la misma regla que updateQuantity
  const conPrecio = (item, unitPrice) => {
    const r2 = n => Math.round(n * 100) / 100;
    const antes = r2(item.quantity * unitPrice);
    let descuento = 0;
    if (item.discountType === 'porcentaje') descuento = r2(antes * ((item.discountValue || 0) / 100));
    else if (item.discountType === 'monto') descuento = r2(Math.min(item.discountValue || 0, antes));
    return { ...item, unitPrice, subtotalBeforeDiscount: antes, discountAmount: descuento, subtotalAfterDiscount: r2(antes - descuento) };
  };

  // Mercado Libre (valores manuales): precio de cada pieza
  const updateUnitPrice = (index, value) => {
    const precio = value === '' ? '' : Math.max(0, Number(value));
    if (precio !== '' && !Number.isFinite(precio)) return;
    setCart(cart.map((item, i) => (i === index ? { ...conPrecio(item, precio === '' ? 0 : precio), precioTexto: value } : item)));
  };

  // Mercado Libre (valores manuales): un renglón de N piezas pasa a N renglones de 1 pieza
  const separarPiezas = (index) => {
    const item = cart[index];
    const piezas = Array.from({ length: item.quantity }, (_, k) => conPrecio({
      ...item,
      quantity: 1,
      discountType: 'ninguno', discountValue: 0,
      aplicaciones: item.aplicaciones?.[k] ? [item.aplicaciones[k]] : []
    }, item.unitPrice));
    setCart([...cart.slice(0, index), ...piezas, ...cart.slice(index + 1)]);
  };

  // Al quitar Mercado Libre o los valores manuales, cada renglón vuelve a su precio normal
  const restaurarPrecios = () => {
    setCart(prev => prev.map(item => (
      item.precioLista !== undefined && item.unitPrice !== item.precioLista
        ? { ...conPrecio(item, item.precioLista), precioTexto: undefined }
        : item
    )));
  };

  const updateItemDiscount = (index, field, value) => {
    if (employeeDiscountApplied) {
      toast.error('No puedes aplicar descuentos individuales mientras está activo el descuento de empleado del 20%');
      return;
    }
    
    setCart(cart.map((item, i) => {
      if (i === index) {
        const newItem = { ...item };
        
        if (field === 'discountType') {
          newItem.discountType = value;
          // Limpiar valor anterior si cambia de tipo
          if (value === 'ninguno') {
            newItem.discountValue = 0;
            newItem.discountAmount = 0;
          }
        } else if (field === 'discountValue') {
          newItem.discountValue = parseFloat(value) || 0;
        }
        
        // Recalcular descuento
        const subtotalBeforeDiscount = item.quantity * item.unitPrice;
        newItem.subtotalBeforeDiscount = Math.round(subtotalBeforeDiscount * 100) / 100;
        
        if (newItem.discountType === 'porcentaje') {
          const percentage = Math.min(Math.max(newItem.discountValue, 0), 100);
          newItem.discountAmount = Math.round((subtotalBeforeDiscount * (percentage / 100)) * 100) / 100;
        } else if (newItem.discountType === 'monto') {
          const discountAmount = Math.min(newItem.discountValue, subtotalBeforeDiscount);
          newItem.discountAmount = Math.round(discountAmount * 100) / 100;
        } else {
          newItem.discountAmount = 0;
        }
        
        newItem.subtotalAfterDiscount = Math.round((subtotalBeforeDiscount - newItem.discountAmount) * 100) / 100;
        return newItem;
      }
      return item;
    }));
  };

  const handleEmployeeDiscountToggle = (checked) => {
    if (checked) {
      // Activar descuento de empleado: eliminar todos los descuentos individuales
      const updatedCart = cart.map(item => ({
        ...item,
        discountType: 'ninguno',
        discountValue: 0,
        discountAmount: 0,
        subtotalBeforeDiscount: item.quantity * item.unitPrice,
        subtotalAfterDiscount: item.quantity * item.unitPrice
      }));
      
      // Calcular subtotal del carrito actualizado
      const subtotal = updatedCart.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);
      const newTotal = subtotal * 0.80; // 20% descuento
      
      setCart(updatedCart);
      setEmployeeDiscountApplied(true);
      
      // Actualizar el monto del pago al nuevo total con descuento solo si hay un solo payment en efectivo
      if (payments.length === 1 && payments[0].method === 'efectivo') {
        setPayments([{ method: 'efectivo', amount: Math.round(newTotal * 100) / 100 }]);
      }
    } else {
      // Desactivar descuento de empleado
      setEmployeeDiscountApplied(false);

      // Calcular total del carrito actual (considerando descuentos individuales)
      const newTotal = cart.reduce((sum, item) => sum + (item.subtotalAfterDiscount ?? (item.quantity * item.unitPrice)), 0);

      // Actualizar el monto del pago al total sin descuento solo si hay un solo payment en efectivo
      if (payments.length === 1 && payments[0].method === 'efectivo') {
        setPayments([{ method: 'efectivo', amount: Math.round(newTotal * 100) / 100 }]);
      }
    }
  };

  const addPayment = () => {
    if (payments.length < 3) {
      // Obtener métodos ya seleccionados
      const selectedMethods = payments.map(p => p.method);
      const allMethods = ['efectivo', 'tarjeta', 'transferencia'];
      // Encontrar el primer método disponible
      const availableMethod = allMethods.find(method => !selectedMethods.includes(method)) || 'efectivo';
      setPayments([...payments, { method: availableMethod, amount: 0 }]);
    } else {
      toast.error('Máximo 3 métodos de pago permitidos');
    }
  };

  const removePayment = (index) => {
    if (payments.length > 1) {
      setPayments(payments.filter((_, i) => i !== index));
    }
  };

  const updatePayment = (index, field, value) => {
    setPayments(payments.map((payment, i) => {
      if (i === index) {
        if (field === 'method') {
          return { ...payment, method: value };
        } else if (field === 'amount') {
          return { ...payment, amount: parseFloat(value) || 0 };
        }
      }
      return payment;
    }));
  };

  // Obtener métodos de pago disponibles (excluyendo los ya seleccionados en otros pagos)
  const getAvailablePaymentMethods = (currentIndex) => {
    const selectedMethods = payments
      .map((p, i) => i !== currentIndex ? p.method : null)
      .filter(m => m !== null);
    const allMethods = ['efectivo', 'tarjeta', 'transferencia'];
    // Si solo hay 1 pago, mostrar todos los métodos
    if (payments.length === 1) {
      return allMethods;
    }
    return allMethods.filter(method => !selectedMethods.includes(method));
  };

  const calculateSubtotal = () => {
    if (useManualFinancials && saleChannel === 'mercado_libre' && manualSubtotal !== '') {
      return parseFloat(manualSubtotal);
    }
    // Suma de subtotalBeforeDiscount (subtotal original sin descuentos)
    return cart.reduce((sum, item) => sum + (item.subtotalBeforeDiscount || (item.quantity * item.unitPrice)), 0);
  };

  const calculateTotalDiscount = () => {
    if (useManualFinancials && saleChannel === 'mercado_libre') {
      return 0;
    }
    // Si hay descuento de empleado, calcular 20% del subtotal
    if (employeeDiscountApplied) {
      const subtotal = calculateSubtotal();
      return Math.round((subtotal * 0.20) * 100) / 100;
    }
    // Suma de discountAmount de todos los items
    return cart.reduce((sum, item) => sum + (item.discountAmount || 0), 0);
  };

  const calculateCardCommission = () => {
    if (useManualFinancials && saleChannel === 'mercado_libre') {
      return 0; // Mercado Libre maneja sus propias comisiones
    }
    // Calcular comisión basado en pagos con tarjeta
    const total = calculateTotal();
    const totalCardPayment = payments.reduce((sum, p) => 
      p.method === 'tarjeta' ? sum + p.amount : sum, 0
    );
    return totalCardPayment * 0.0406;
  };

  const calculateCommission = () => {
    if (useCustomCommission && customCommission) {
      return parseFloat(customCommission);
    }
    return 0;
  };

  const calculateTotal = () => {
    if (useManualFinancials && saleChannel === 'mercado_libre' && manualTotal !== '') {
      return parseFloat(manualTotal);
    }
    const subtotal = calculateSubtotal();
    const totalDiscount = calculateTotalDiscount();
    // Total = subtotal - totalDiscount
    return subtotal - totalDiscount;
  };

  const calculateNetIncome = () => {
    if (useManualFinancials && saleChannel === 'mercado_libre' && manualNetIncome !== '') {
      return parseFloat(manualNetIncome);
    }
    const total = calculateTotal();
    const cardCommission = calculateCardCommission();
    const commission = calculateCommission();
    // Ingreso neto = total - comisión vendedor - comisión tarjeta
    return total - commission - cardCommission;
  };

  const handleSubmitSale = async () => {
    if (cart.length === 0) {
      toast.error('Debes agregar al menos un producto o servicio');
      return;
    }

    // Validar pagos
    const totalPayments = payments.reduce((sum, p) => sum + p.amount, 0);
    const tolerance = 0.01;
    const puntosNueva = puntosEnteros(puntosUsar);
    if (puntosNueva > 0) {
      if (!selectedCustomer?._id) { toast.error('Para usar puntos la venta necesita un cliente'); return; }
      if (puntosNueva > (puntosCliente?.saldo || 0)) { toast.error(`El cliente solo tiene ${puntosCliente?.saldo || 0} puntos`); return; }
      if (puntosNueva > montoParaPuntos(cart, employeeDiscountApplied) + tolerance) { toast.error('Los puntos no aplican en artículos con descuento'); return; }
    }
    if (montoAnticipo(anticipo) > calculateTotal() - puntosNueva + tolerance) {
      toast.error('El anticipo es mayor que el total de la venta');
      return;
    }
    // Los pagos cubren solo lo que falta (total - puntos - anticipo)
    const total = Math.round((calculateTotal() - anticipoNueva(calculateTotal()) - puntosNueva) * 100) / 100;
    
    // Verificar si hay pagos en efectivo
    const hasCashPayment = payments.some(p => p.method === 'efectivo');
    
    if (hasCashPayment) {
      // Con efectivo, permitir sobrepago (el excedente será el cambio)
      if (totalPayments < total - tolerance) {
        const missing = total - totalPayments;
        toast.error(`Faltan $${missing.toFixed(2)} para completar el pago`);
        return;
      }
    } else {
      // Sin efectivo, el pago debe ser exacto
      if (Math.abs(totalPayments - total) > tolerance) {
        toast.error(`La suma de pagos ($${totalPayments.toFixed(2)}) no coincide con el total ($${total.toFixed(2)})`);
        return;
      }
    }

    // Validar que todos los servicios tengan mascota asociada
    const servicesWithoutPet = cart.filter(item => item.type === 'servicio' && mascotasDeServicio(item).some(m => !m));
    if (servicesWithoutPet.length > 0) {
      const serviceNames = servicesWithoutPet.map(s => s.name).join(', ');
      toast.error(`Los siguientes servicios requieren una mascota: ${serviceNames}`);
      return;
    }

    try {
      const saleData = {
        items: separarServiciosPorMascota(cart).map(item => ({
          type: item.type,
          item: item.item,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountType: item.discountType || 'ninguno',
          discountValue: item.discountValue || 0,
          discountAmount: item.discountAmount || 0,
          subtotalBeforeDiscount: item.subtotalBeforeDiscount || (item.quantity * item.unitPrice),
          subtotalAfterDiscount: item.subtotalAfterDiscount || (item.quantity * item.unitPrice),
          nextDoseDate: item.nextDoseDate || null,
          diasProximaDosis: item.diasProximaDosis ? parseInt(item.diasProximaDosis) : null,
          mascota: item.mascota || null,
          aplicaciones: item.aplicaciones && item.aplicaciones.length > 0 ? item.aplicaciones : null
        })),
        payments: payments,
        employeeDiscountApplied,
        employeeDiscountPercentage: employeeDiscountApplied ? 20 : 0,
        saleChannel,
        customer: selectedCustomer?._id || null,
        notes,
        ...(montoAnticipo(anticipo) > 0 && { anticipo: { monto: montoAnticipo(anticipo), nota: anticipoNota } }),
        ...(selectedCustomer?._id && anticiposSel.length > 0 && { anticiposAplicar: anticiposSel }),
        ...(puntosNueva > 0 && { puntosCanjear: puntosNueva }),
        user: user?._id || null
      };

      // Agregar fecha personalizada si se seleccionó
      if (saleDate) {
        saleData.date = saleDate;
      }

      // Agregar valores manuales solo si es Mercado Libre
      if (saleChannel === 'mercado_libre' && useManualFinancials) {
        saleData.manualFinancials = true;
        if (manualSubtotal) saleData.subtotal = parseFloat(manualSubtotal);
        if (manualTotal) saleData.total = parseFloat(manualTotal);
        if (manualNetIncome) saleData.netIncome = parseFloat(manualNetIncome);
      }

      // Agregar comisión personalizada si existe
      if (useCustomCommission && customCommission) {
        saleData.commission = parseFloat(customCommission);
      }

      // Solo administradores pueden modificar la comisión
      if (userRole === 'admin' && useCustomCommission && customCommission) {
        saleData.commission = parseFloat(customCommission);
      }

      // Mercado Libre: enviar valores financieros manuales si están activos
      if (saleChannel === 'mercado_libre' && useManualFinancials && userRole === 'admin') {
        saleData.manualFinancials = true;
        // Lo que no se escriba a mano sale de los precios por pieza
        saleData.subtotal = Math.round(calculateSubtotal() * 100) / 100;
        saleData.total = Math.round(calculateTotal() * 100) / 100;
        if (manualSubtotal !== '') saleData.subtotal = parseFloat(manualSubtotal);
        if (manualTotal !== '') saleData.total = parseFloat(manualTotal);
        if (manualNetIncome !== '') saleData.netIncome = parseFloat(manualNetIncome);
      }

      await salesAPI.create(saleData);
      toast.success('Venta registrada correctamente');

      // Venta abierta desde un recordatorio: si se cobró la dosis para esa mascota, cerrar el recordatorio
      if (desdeRecordatorio?.carnetId && desdeRecordatorio?.aplicacionId) {
        const seCobroLaDosis = cart.some(i => (i.aplicaciones || []).some(a => a?.mascota === desdeRecordatorio.mascota));
        if (seCobroLaDosis) {
          try {
            await remindersAPI.atenderCarnet(desdeRecordatorio.carnetId, desdeRecordatorio.aplicacionId);
            toast.success('Recordatorio de la dosis completado');
          } catch (e) {
            if (e.response?.status !== 409) toast.error('La venta se guardó, pero no se pudo cerrar el recordatorio');
          }
          avisarCambioRecordatorios();
        }
      }
      
      // Reset form
      setCart([]);
      setSelectedCustomer(null);
      setSelectedPet('');
      setPets([]);
      setPaymentMethod('efectivo');
      setPayments([{ method: 'efectivo', amount: 0 }]);
      setSaleChannel('local');
      setCustomCommission('');
      setUseCustomCommission(false);
      setNotes('');
      setAnticipo('');
      setAnticipoNota('');
      setPuntosUsar('');
      setAmountReceived('');
      setSaleDate('');
      setSearchQuery('');
      setSearchResults([]);
      setManualSubtotal('');
      setManualTotal('');
      setManualNetIncome('');
      setUseManualFinancials(false);
      setShowModal(false);
      fetchSales();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al registrar venta');
    }
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN'
    }).format(amount);
  };

  // Venta con el detalle de artículos desplegado en la tabla
  const [ventaAbierta, setVentaAbierta] = useState(null);
  // Venta cuyo ticket se está mostrando (imprimir / PDF / enviar)
  const [ticketVenta, setTicketVenta] = useState(null);

  // Mascotas de la venta (de la venta y de cada servicio), sin repetir
  const nombresMascotas = (sale) => {
    const nombres = [sale.mascota?.name, ...(sale.items || []).map(i => i.mascota?.name)].filter(Boolean);
    return [...new Set(nombres)].join(', ');
  };

  // Hora de la venta (guardada en hora de Tepic en los componentes UTC).
  // Las ventas con fecha elegida a mano no tienen hora real: no se muestra.
  const horaVenta = (fecha) => {
    const d = new Date(fecha);
    const h = d.getUTCHours(), m = d.getUTCMinutes();
    if ((h === 0 || h === 12) && m === 0 && d.getUTCSeconds() === 0) return '';
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const NOMBRES_PAGO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
  const textoPago = (sale) => {
    const metodos = (sale.payments && sale.payments.length)
      ? [...new Set(sale.payments.map(p => p.method))]
      : [sale.paymentMethod].filter(Boolean);
    if (metodos.length === 0) return '—';
    if (metodos.length > 1) return 'Mixto';
    return NOMBRES_PAGO[metodos[0]] || etiqueta(metodos[0]);
  };

  // La búsqueda (cliente, mascota, producto o nota) la hace el servidor sobre todas las páginas.
  const filteredSales = sales;

  if (loading) {
    return <SkeletonTable rows={5} columns={8} />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-dark-text">Ventas</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-dark-textSecondary">
            Registra y gestiona tus ventas
          </p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="btn btn-primary btn-md"
        >
          <Plus className="h-4 w-4 mr-2" />
          Nueva Venta
        </button>
      </div>

      {/* Filters */}
      <div className="card">
        <div className="card-body">
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="useRange"
                checked={dateRange.useRange}
                onChange={(e) => setDateRange({ ...dateRange, useRange: e.target.checked })}
                className="h-4 w-4 text-brand-burgundy focus:ring-primary-500 border-gray-300 rounded"
              />
              <label htmlFor="useRange" className="text-sm font-medium text-gray-900 dark:text-dark-text">
                Usar rango de fechas
              </label>
            </div>
            
            <div className="flex flex-col sm:flex-row gap-4">
              {!dateRange.useRange ? (
                <div className="flex-1">
                  <label className="form-label">Fecha</label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="form-input"
                  />
                </div>
              ) : (
                <>
                  <div className="flex-1">
                    <label className="form-label">Fecha Inicial</label>
                    <input
                      type="date"
                      value={dateRange.startDate}
                      onChange={(e) => setDateRange({ ...dateRange, startDate: e.target.value })}
                      className="form-input"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="form-label">Fecha Final</label>
                    <input
                      type="date"
                      value={dateRange.endDate}
                      onChange={(e) => setDateRange({ ...dateRange, endDate: e.target.value })}
                      min={dateRange.startDate}
                      className="form-input"
                    />
                  </div>
                </>
              )}
              <div className="flex-1">
                <label className="form-label">Vendedor</label>
                <Autocomplete
                  placeholder="Todos los vendedores"
                  localOptions={users}
                  displayValue={(item) => item.name}
                  getOptionValue={(item) => item._id}
                  value={users.find(u => u._id === selectedSeller) || null}
                  onChange={(value) => handleSellerChange(value)}
                  minLength={0}
                />
              </div>
              <div className="flex-1">
                <label className="form-label">Buscar</label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400 dark:text-dark-textSecondary" />
                  <input
                    type="text"
                    placeholder="Buscar ventas..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="form-input pl-10"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sales Table */}
      <div className="card hover:shadow-md transition-shadow duration-200 flex flex-col max-h-[calc(100vh-320px)]">
        {/* Desktop Table - Hidden on Mobile */}
        <div className="hidden md:block table-container flex-1 overflow-auto">
          <table className="table table-fixed w-full">
            <thead className="sticky top-0 bg-gray-50 dark:bg-dark-surface z-10">
              <tr>
                <th className="w-[13%]">Fecha</th>
                <th className="w-[22%]">Cliente · mascota</th>
                <th className="w-[23%]">Artículos</th>
                <th className="w-[12%]">Pago</th>
                <th className="w-[13%] text-right">Total</th>
                <th className="w-[9%]">Estado</th>
                <th className="w-[8%] text-right"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {filteredSales.map((sale) => {
                const abierta = ventaAbierta === sale._id;
                const mascotas = nombresMascotas(sale);
                const articulos = agruparItemsVenta(sale.items);
                const piezas = articulos.reduce((s, i) => s + (i.quantity || 0), 0);
                const comisiones = (sale.total || 0) - (sale.netIncome ?? sale.total ?? 0);
                return (
                  <React.Fragment key={sale._id}>
                    <tr
                      className={`table-row-divider cursor-pointer ${abierta ? 'bg-gray-50 dark:bg-dark-hover' : ''} ${sale.status === 'cancelada' ? 'opacity-60' : ''}`}
                      onClick={() => setVentaAbierta(abierta ? null : sale._id)}
                      onDoubleClick={alDobleClic(() => {
                        if (userRole === 'admin' && sale.status !== 'cancelada') { setVentaAbierta(null); handleEditSale(sale); }
                      })}
                      title={userRole === 'admin' && sale.status !== 'cancelada' ? 'Clic: ver artículos · Doble clic: editar' : 'Clic: ver artículos'}
                    >
                      <td>
                        <p className="text-gray-900 dark:text-dark-text">{formatCalendarDate(sale.date)}</p>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary">{horaVenta(sale.date)}</p>
                      </td>
                      <td>
                        <p className="font-medium text-gray-900 dark:text-dark-text truncate" title={sale.customer?.name || 'Venta de mostrador'}>
                          {sale.customer ? sale.customer.name : 'Venta de mostrador'}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary truncate" title={mascotas || ''}>
                          {mascotas || 'Sin mascota'}
                        </p>
                      </td>
                      <td>
                        <p className="flex items-center gap-1 text-gray-900 dark:text-dark-text">
                          {abierta ? <ChevronDown className="h-4 w-4 flex-shrink-0 text-gray-400" /> : <ChevronRight className="h-4 w-4 flex-shrink-0 text-gray-400" />}
                          {piezas} {piezas === 1 ? 'artículo' : 'artículos'}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary truncate pl-5" title={articulos.map(i => i.item?.name).filter(Boolean).join(', ')}>
                          {articulos[0]?.item?.name || '—'}{articulos.length > 1 ? ` +${articulos.length - 1}` : ''}
                        </p>
                      </td>
                      <td>
                        <p className="text-gray-900 dark:text-dark-text">{textoPago(sale)}</p>
                        {sale.employeeDiscountApplied && (
                          <p className="text-xs text-success-600">Desc. empleado</p>
                        )}
                      </td>
                      <td className="text-right">
                        <p className="font-semibold text-gray-900 dark:text-dark-text">{formatCurrency(sale.total)}</p>
                        {sale.totalDiscount > 0 && (
                          <p className="text-xs text-success-600">−{formatCurrency(sale.totalDiscount)} desc.</p>
                        )}
                        {comisiones > 0.009 && (
                          <p className="text-xs text-gray-500 dark:text-dark-textSecondary">neto {formatCurrency(sale.netIncome)}</p>
                        )}
                      </td>
                      <td>
                        <span className={`badge badge-${
                          sale.status === 'completada' ? 'success' :
                          sale.status === 'cancelada' ? 'danger' : 'warning'
                        }`}>
                          {sale.status === 'completada' ? 'Pagada' : etiqueta(sale.status)}
                        </span>
                      </td>
                      <td className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="table-actions">
                          <button
                            onClick={() => setTicketVenta(sale)}
                            className="p-1.5 rounded-md text-gray-500 hover:text-brand-burgundy hover:bg-gray-100 dark:hover:bg-dark-hover"
                            title="Ticket: imprimir, descargar o enviar"
                            aria-label="Ticket de venta"
                          >
                            <Receipt className="h-4 w-4" />
                          </button>
                          {userRole === 'admin' && sale.status !== 'cancelada' && (
                            <>
                              <button
                                onClick={() => handleEditSale(sale)}
                                className="p-1.5 rounded-md text-gray-500 hover:text-brand-burgundy hover:bg-gray-100 dark:hover:bg-dark-hover"
                                title="Editar venta"
                                aria-label="Editar venta"
                              >
                                <Edit className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => handleCancelSale(sale)}
                                className="p-1.5 rounded-md text-gray-500 hover:text-danger-600 hover:bg-danger-50"
                                title="Cancelar venta"
                                aria-label="Cancelar venta"
                              >
                                <XCircle className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {abierta && (
                      <tr className="bg-gray-50 dark:bg-dark-hover">
                        <td colSpan={7} className="pt-0">
                          <div className="ml-[13%] pl-3 pb-1 max-w-2xl">
                            <table className="table-detalle w-full text-sm">
                              <tbody>
                                {articulos.map((item, i) => (
                                  <tr key={i}>
                                    <td className="py-1 pl-0 pr-3 border-0 text-gray-700 dark:text-dark-text">
                                      {item.item?.name || 'Artículo sin nombre'}
                                      {item.mascotas.length > 0 && <span className="text-xs text-gray-500"> · {item.mascotas.join(', ')}</span>}
                                    </td>
                                    <td className="py-1 pr-3 border-0 text-right text-gray-500 whitespace-nowrap">{item.quantity} × {formatCurrency(item.unitPrice)}</td>
                                    <td className="py-1 pr-0 border-0 text-right font-medium whitespace-nowrap">{formatCurrency(item.importe)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <p className="mt-2 text-xs text-gray-500 dark:text-dark-textSecondary">
                              Atendió: {sale.user ? sale.user.name : 'Sin vendedor registrado'}
                              {sale.anticipo?.monto > 0 && <> · Anticipo {formatCurrency(sale.anticipo.monto)}{sale.anticipo.nota ? ` (${sale.anticipo.nota})` : ''}</>}
                              {sale.puntos?.canjeados > 0 && <> · Puntos usados {sale.puntos.canjeados}</>}
                              {sale.cardCommission > 0 && <> · Comisión de tarjeta {formatCurrency(sale.cardCommission)}</>}
                              {sale.notes && <> · Nota: {sale.notes}</>}
                            </p>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          
          {filteredSales.length === 0 && (
            <div className="text-center py-8">
              <ShoppingCart className="h-12 w-12 text-gray-400 dark:text-dark-textSecondary mx-auto mb-4" />
              <p className="text-gray-500 dark:text-dark-textSecondary">No se encontraron ventas</p>
            </div>
          )}
        </div>

        {/* Mobile Cards View */}
        <div className="md:hidden space-y-4 p-4 overflow-auto">
          {filteredSales.map((sale, index) => (
            <div key={sale._id} className="card">
              <div className="card-body">
                {/* Primary Info - Customer Name */}
                <div className="mb-4">
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Cliente</p>
                  <p className="text-lg font-semibold text-gray-900 dark:text-dark-text">
                    {sale.customer ? sale.customer.name : 'Cliente general'}
                  </p>
                </div>

                {/* Secondary Info - Date and Status */}
                <div className="flex items-center justify-between mb-4 pb-4 border-b border-gray-200 dark:border-dark-border">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Fecha</p>
                    <p className="text-sm font-medium text-gray-700 dark:text-dark-text">
                      {(() => {
                        return formatCalendarDate(sale.date);
                      })()}
                    </p>
                  </div>
                  <span className={`badge badge-${
                    sale.status === 'completada' ? 'success' :
                    sale.status === 'cancelada' ? 'danger' : 'warning'
                  }`}>
                    {etiqueta(sale.status)}
                  </span>
                </div>

                {/* Items Summary */}
                <div className="mb-4">
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-2">Items</p>
                  <div className="space-y-1">
                    {agruparItemsVenta(sale.items).slice(0, 2).map((item, index) => (
                      <div key={index} className="text-sm text-gray-700 dark:text-dark-text">
                        {item.quantity}x {item.item?.name}
                      </div>
                    ))}
                    {agruparItemsVenta(sale.items).length > 2 && (
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                        +{agruparItemsVenta(sale.items).length - 2} más
                      </p>
                    )}
                  </div>
                </div>

                {/* Financial Info - Total */}
                <div className="flex items-center justify-between mb-4 pb-4 border-b border-gray-200 dark:border-dark-border">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Total</p>
                    <p className="text-xl font-bold text-brand-burgundy">
                      {formatCurrency(sale.total)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-gray-500 dark:text-dark-textSecondary capitalize mb-1">
                      {sale.paymentMethod}
                    </p>
                    {sale.employeeDiscountApplied && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
                        ✓ Desc. empleado
                      </span>
                    )}
                  </div>
                </div>

                {/* Expandable Details Button */}
                <button
                  onClick={() => setExpandedSale(expandedSale === sale._id ? null : sale._id)}
                  className="w-full text-center text-sm text-brand-burgundy hover:text-brand-burgundy-dark py-3 border-t border-gray-200 dark:border-dark-border font-medium"
                >
                  {expandedSale === sale._id ? 'Ocultar detalles' : 'Ver detalles completos'}
                </button>

                {/* Expanded Content */}
                {expandedSale === sale._id && (
                  <div className="mt-4 pt-4 border-t border-gray-200 dark:border-dark-border space-y-4 text-sm">
                    {/* Seller and Subtotal */}
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Vendedor</p>
                        <p className="text-gray-700 dark:text-dark-text">{sale.user ? sale.user.name : 'Sin vendedor'}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Subtotal</p>
                        <p className="text-gray-700 dark:text-dark-text">{formatCurrency(sale.subtotal || sale.total)}</p>
                      </div>
                    </div>

                    {/* Discounts */}
                    {(sale.employeeDiscountApplied || sale.totalDiscount > 0) && (
                      <div className="bg-green-50 dark:bg-green-900/20 p-3 rounded-lg">
                        {sale.employeeDiscountApplied && (
                          <p className="text-green-700 dark:text-green-400 mb-1">
                            Descuento empleado (20%): -{formatCurrency(sale.employeeDiscountAmount || 0)}
                          </p>
                        )}
                        {sale.totalDiscount > 0 && (
                          <p className="text-green-700 dark:text-green-400">
                            Descuento adicional: -{formatCurrency(sale.totalDiscount)}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Card Commission */}
                    {sale.cardCommission > 0 && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Comisión tarjeta</p>
                        <p className="text-gray-700 dark:text-dark-text">{formatCurrency(sale.cardCommission)}</p>
                      </div>
                    )}

                    {/* Net Income */}
                    <div className="bg-blue-50 dark:bg-blue-900/20 p-3 rounded-lg">
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Ingreso neto</p>
                      <p className="text-lg font-bold text-success-600">{formatCurrency(sale.netIncome)}</p>
                    </div>

                    {/* All Items */}
                    <div>
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-2">Todos los items</p>
                      <div className="space-y-2">
                        {agruparItemsVenta(sale.items).map((item, index) => (
                          <div key={index} className="flex justify-between text-gray-700 dark:text-dark-text py-1 border-b border-gray-100 dark:border-dark-border last:border-0">
                            <span>{item.quantity}x {item.item?.name}{item.mascotas.length > 0 && <span className="text-xs text-gray-500"> · {item.mascotas.join(', ')}</span>}</span>
                            <span className="font-medium">{formatCurrency(item.importe)}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Payments */}
                    {sale.payments && sale.payments.length > 0 && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-2">Pagos</p>
                        <div className="space-y-1">
                          {sale.payments.map((payment, index) => (
                            <div key={index} className="text-gray-700 dark:text-dark-text">
                              {payment.method}: {formatCurrency(payment.amount)}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Actions */}
                    <button
                      onClick={() => setTicketVenta(sale)}
                      className="w-full btn btn-secondary btn-md mt-2"
                    >
                      <Receipt className="h-4 w-4 mr-2" />
                      Ticket (imprimir / enviar)
                    </button>
                    {userRole === 'admin' && sale.status !== 'cancelada' && (
                      <div className="flex gap-3 pt-2">
                        <button
                          onClick={() => handleEditSale(sale)}
                          className="flex-1 btn btn-primary btn-md"
                        >
                          <Edit className="h-4 w-4 mr-2" />
                          Editar
                        </button>
                        <button
                          onClick={() => handleCancelSale(sale)}
                          className="flex-1 btn btn-danger btn-md"
                        >
                          <XCircle className="h-4 w-4 mr-2" />
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          
          {filteredSales.length === 0 && (
            <div className="text-center py-8">
              <ShoppingCart className="h-12 w-12 text-gray-400 dark:text-dark-textSecondary mx-auto mb-4" />
              <p className="text-gray-500 dark:text-dark-textSecondary">No se encontraron ventas</p>
            </div>
          )}
        </div>
        
        {/* Pagination Controls */}
        {pagination.pages > 1 && (
          <div className="border-t border-gray-200 dark:border-dark-border p-4 bg-gray-50 dark:bg-dark-surface">
            <div className="flex items-center justify-between">
              <div className="text-sm text-gray-500 dark:text-dark-textSecondary">
                Mostrando {((pagination.page - 1) * pagination.limit) + 1} a {Math.min(pagination.page * pagination.limit, pagination.total)} de {pagination.total} ventas
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPagination({ ...pagination, page: pagination.page - 1 })}
                  disabled={pagination.page === 1}
                  className="btn btn-secondary btn-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Anterior
                </button>
                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(5, pagination.pages) }, (_, i) => {
                    let pageNum;
                    if (pagination.pages <= 5) {
                      pageNum = i + 1;
                    } else if (pagination.page <= 3) {
                      pageNum = i + 1;
                    } else if (pagination.page >= pagination.pages - 2) {
                      pageNum = pagination.pages - 4 + i;
                    } else {
                      pageNum = pagination.page - 2 + i;
                    }
                    return (
                      <button
                        key={pageNum}
                        onClick={() => setPagination({ ...pagination, page: pageNum })}
                        className={`btn btn-sm ${pagination.page === pageNum ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                </div>
                <button
                  onClick={() => setPagination({ ...pagination, page: pagination.page + 1 })}
                  disabled={pagination.page === pagination.pages}
                  className="btn btn-secondary btn-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Siguiente
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* New Sale Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="modal-overlay" onClick={() => setShowModal(false)} />
          
          <div className="relative modal-content max-w-4xl w-full max-h-[90vh] flex flex-col animate-slide-up">
            {/* Header Sticky */}
            <div className="sticky top-0 bg-white dark:bg-dark-card z-10 p-6 border-b border-gray-200 dark:border-dark-border rounded-t-xl">
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-dark-text">Nueva Venta</h3>
                  {desdeRecordatorio && (
                    <p className="text-xs text-blue-700 dark:text-blue-300 mt-0.5">
                      Desde el recordatorio: {desdeRecordatorio.titulo || 'próxima dosis'}. Al cobrarla, el recordatorio se cierra solo.
                    </p>
                  )}
                </div>
                <button onClick={() => setShowModal(false)} className="text-gray-400 dark:text-dark-textSecondary hover:text-gray-600 dark:text-dark-textSecondary transition-colors">
                  <X className="h-6 w-6" />
                </button>
              </div>
            </div>
            
            {/* Contenido Scrolleable */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
                  {/* Products and Services */}
                  <div className="lg:col-span-2 space-y-4 sm:space-y-6">
                    {/* Customer Selection (la fecha es hoy salvo que se cambie) */}
                    {(verFecha || saleDate) && (
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="form-label mb-0" htmlFor="fecha-venta">Fecha de venta</label>
                          <button type="button" onClick={() => { setSaleDate(''); setVerFecha(false); }} className="text-xs text-brand-burgundy hover:underline">Usar hoy</button>
                        </div>
                        <input
                          id="fecha-venta"
                          type="date"
                          value={saleDate}
                          onChange={(e) => setSaleDate(e.target.value)}
                          max={hoyTepicISO()}
                          className="form-input"
                        />
                      </div>
                    )}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="form-label mb-0">Cliente (opcional)</label>
                        {!verFecha && !saleDate && (
                          <button type="button" onClick={() => setVerFecha(true)} className="text-xs text-gray-500 dark:text-dark-textSecondary hover:text-brand-burgundy">
                            Fecha: hoy · <span className="underline">Cambiar</span>
                          </button>
                        )}
                      </div>
                      <Autocomplete
                        placeholder="Cliente general"
                        fetchOptions={fetchCustomersForAutocomplete}
                        displayValue={(item) => item ? `${item.name || ''} - ${item.phone || ''}` : ''}
                        getOptionValue={(item) => item._id}
                        value={selectedCustomer}
                        onChange={async (value) => {
                          if (!value) {
                            setSelectedCustomer(null);
                            return;
                          }
                          try {
                            const response = await customersAPI.getById(value);
                            setSelectedCustomer(response.data.data);
                          } catch (error) {
                            console.error('Error fetching customer:', error);
                            setSelectedCustomer(null);
                          }
                        }}
                        minLength={1}
                      />
                    </div>

                    {/* Peso de las mascotas del cliente, para elegir el servicio según el tamaño */}
                    {selectedCustomer && <PesoMascotas mascotas={pets} clienteId={selectedCustomer._id} />}

                    {/* Unified Search */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="form-label mb-0">Agregar producto o servicio</label>
                        <button type="button" onClick={() => setVerCatalogo(v => !v)} className="text-xs text-brand-burgundy hover:underline">
                          {verCatalogo ? 'Ocultar catálogo' : 'Ver catálogo'}
                        </button>
                      </div>
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={handleSearchKeyDown}
                        className="form-input"
                        placeholder="Escribe o escanea código de barras..."
                        autoFocus
                      />
                      {searchResults.length > 0 && (
                        <div className="mt-2 border border-gray-200 dark:border-dark-border rounded-xl max-h-48 overflow-y-auto bg-white dark:bg-dark-card">
                          {searchResults.map((item, index) => (
                            <div
                              key={item._id}
                              onClick={() => {
                                addToCart(item, item.type);
                                setSearchQuery('');
                                setSearchResults([]);
                                setSelectedSearchIndex(-1);
                              }}
                              className={`p-3 cursor-pointer border-b border-gray-100 last:border-0 transition-colors ${
                                index === selectedSearchIndex 
                                  ? 'bg-brand-burgundy bg-opacity-10 border-l-4 border-l-brand-burgundy' 
                                  : 'hover:bg-gray-50 dark:bg-dark-surface'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span className={`text-xs px-2 py-1 rounded ${
                                  item.type === 'producto' 
                                    ? 'bg-blue-100 text-blue-800' 
                                    : 'bg-green-100 text-green-800'
                                }`}>
                                  {item.type === 'producto' ? 'Producto' : 'Servicio'}
                                </span>
                                <p className="font-medium text-gray-900 dark:text-dark-text">{item.name}</p>
                              </div>
                              {item.type === 'producto' && (
                                <p className="text-sm text-gray-500 dark:text-dark-textSecondary">SKU: {item.sku} - Stock: {item.stock}</p>
                              )}
                              {item.type === 'servicio' && (
                                <p className="text-sm text-gray-500 dark:text-dark-textSecondary">{item.duration} min</p>
                              )}
                              <p className="text-sm font-medium text-brand-burgundy">
                                {formatCurrency(item.price)}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {verCatalogo && (
                    <div className="space-y-4 border border-gray-200 dark:border-dark-border rounded-xl p-3">
                    {/* Products */}
                    <div>
                      <h4 className="font-medium text-gray-900 dark:text-dark-text mb-3">Productos</h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3">
                        {products.filter(p => p.stock > 0).map(product => (
                          <div key={product._id} className="border border-gray-200 dark:border-dark-border rounded-xl p-3 hover:border-primary-300 hover:shadow-sm transition-all duration-200">
                            <div className="flex justify-between items-start">
                              <div className="flex-1">
                                <p className="font-medium text-gray-900 dark:text-dark-text">{product.name}</p>
                                <p className="text-sm text-gray-500 dark:text-dark-textSecondary">Stock: {product.stock}</p>
                                <p className="text-sm font-medium text-brand-burgundy">
                                  {formatCurrency(product.price)}
                                </p>
                              </div>
                              <button
                                onClick={() => addToCart(product, 'producto')}
                                className="btn btn-primary btn-sm"
                              >
                                <PlusCircle className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Services */}
                    <div>
                      <h4 className="font-medium text-gray-900 dark:text-dark-text mb-3">Servicios</h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3">
                        {services.map(service => (
                          <div key={service._id} className="border border-gray-200 dark:border-dark-border rounded-xl p-3 hover:border-primary-300 hover:shadow-sm transition-all duration-200">
                            <div className="flex justify-between items-start">
                              <div className="flex-1">
                                <p className="font-medium text-gray-900 dark:text-dark-text">{service.name}</p>
                                <p className="text-sm text-gray-500 dark:text-dark-textSecondary">{service.duration} min</p>
                                <p className="text-sm font-medium text-brand-burgundy">
                                  {formatCurrency(service.price)}
                                </p>
                              </div>
                              <button
                                onClick={() => addToCart(service, 'servicio')}
                                className="btn btn-primary btn-sm"
                              >
                                <PlusCircle className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                    </div>
                    )}

                    {/* Carrito (debajo del buscador) */}
                    <div>
                      <h4 className="font-semibold text-gray-900 dark:text-dark-text mb-3">Carrito</h4>
                      <div className="border border-gray-200 dark:border-dark-border rounded-xl p-4 space-y-3 bg-gray-50 dark:bg-dark-surface">
                        {cart.length === 0 ? (
                          <p className="text-gray-500 dark:text-dark-textSecondary text-center py-4">Carrito vacío</p>
                        ) : (
                          cart.map((item, index) => {
                            let categoryLower = '';
                            if (item.category) {
                              if (typeof item.category === 'object' && item.category.name) {
                                categoryLower = item.category.name.toString().toLowerCase();
                              } else {
                                categoryLower = item.category.toString().toLowerCase();
                              }
                            }
                            
                            const isVaccine = categoryLower === 'vacunas' || categoryLower === 'vacuna';
                            const isDewormer = categoryLower === 'desparasitantes' || categoryLower === 'desparasitante' || categoryLower.includes('desparasitante');
                            const showNextDose = (isVaccine || isDewormer) && item.type === 'producto';
                            const isService = item.type === 'servicio';
                            const showMascotaSelector = selectedCustomer && !isVaccine && !isDewormer;
                            const showMascotaObligatorio = isService;
                            const showAplicacionesSelector = (isVaccine || isDewormer) && item.type === 'producto';

                            return (
                              <div key={index} className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <div className="flex-1">
                                    <p className="font-medium text-gray-900 dark:text-dark-text">{item.name}</p>
                                    {mlPreciosPorPieza ? (
                                      <div className="flex flex-wrap items-center gap-2 mt-1">
                                        <label className="text-xs text-gray-600 dark:text-dark-textSecondary" htmlFor={`precio-ml-${index}`}>Precio c/u $</label>
                                        <input
                                          id={`precio-ml-${index}`}
                                          type="number"
                                          min="0"
                                          step="0.01"
                                          value={item.precioTexto ?? item.unitPrice}
                                          onChange={(e) => updateUnitPrice(index, e.target.value)}
                                          className="form-input text-sm py-1 w-28"
                                          aria-label={`Precio por pieza de ${item.name}`}
                                        />
                                        {item.precioLista !== undefined && Number(item.unitPrice) !== Number(item.precioLista) && (
                                          <span className="text-xs text-gray-500 dark:text-dark-textSecondary">normal {formatCurrency(item.precioLista)}</span>
                                        )}
                                        {item.type === 'producto' && item.quantity > 1 && (
                                          <button
                                            type="button"
                                            onClick={() => separarPiezas(index)}
                                            className="text-xs font-medium text-brand-burgundy hover:underline"
                                          >
                                            Separar {item.quantity} piezas para ponerles precio distinto
                                          </button>
                                        )}
                                      </div>
                                    ) : (
                                      <p className="text-sm text-gray-500 dark:text-dark-textSecondary">
                                        {formatCurrency(item.unitPrice)} c/u
                                        {!item.verDescuento && (item.discountType || 'ninguno') === 'ninguno' && !employeeDiscountApplied && (
                                          <>
                                            {' · '}
                                            <button
                                              type="button"
                                              onClick={() => setCart(prev => prev.map((it, i) => (i === index ? { ...it, verDescuento: true } : it)))}
                                              className="text-brand-burgundy hover:underline"
                                              aria-label={`Poner descuento a ${item.name}`}
                                            >
                                              Descuento
                                            </button>
                                          </>
                                        )}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center space-x-2">
                                    <button
                                      onClick={() => updateQuantity(index, item.quantity - 1)}
                                      className="text-gray-400 dark:text-dark-textSecondary hover:text-gray-600 dark:text-dark-textSecondary"
                                    >
                                      <MinusCircle className="h-4 w-4" />
                                    </button>
                                    <span className="w-8 text-center">{item.quantity}</span>
                                    <button
                                      onClick={() => updateQuantity(index, item.quantity + 1)}
                                      className="text-gray-400 dark:text-dark-textSecondary hover:text-gray-600 dark:text-dark-textSecondary"
                                    >
                                      <PlusCircle className="h-4 w-4" />
                                    </button>
                                    <button
                                      onClick={() => removeFromCart(index)}
                                      className="text-danger-600 hover:text-danger-900"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </div>
                                
                                {/* Descuento por item: solo si se pidió o ya tiene descuento */}
                                {(item.verDescuento || (item.discountType || 'ninguno') !== 'ninguno' || mlPreciosPorPieza) && (
                                <div className="pl-2 bg-gray-50 dark:bg-dark-surface border border-gray-200 dark:border-dark-border rounded-lg p-2">
                                  <div className="flex items-center space-x-2">
                                    <select
                                      value={item.discountType || 'ninguno'}
                                      onChange={(e) => updateItemDiscount(index, 'discountType', e.target.value)}
                                      className="form-input text-sm py-1 flex-1"
                                      disabled={employeeDiscountApplied}
                                    >
                                      <option value="ninguno">Sin descuento</option>
                                      <option value="porcentaje">Porcentaje</option>
                                      <option value="monto">Monto fijo</option>
                                    </select>
                                    {item.discountType !== 'ninguno' && (
                                      <input
                                        type="number"
                                        value={item.discountValue || ''}
                                        onChange={(e) => updateItemDiscount(index, 'discountValue', e.target.value)}
                                        placeholder={item.discountType === 'porcentaje' ? '%' : '$'}
                                        min="0"
                                        max={item.discountType === 'porcentaje' ? 100 : item.subtotalBeforeDiscount}
                                        className="form-input text-sm py-1 w-24"
                                        disabled={employeeDiscountApplied}
                                      />
                                    )}
                                  </div>
                                  {item.discountType !== 'ninguno' && item.discountAmount > 0 && (
                                    <div className="mt-1 text-xs text-green-600 dark:text-green-400">
                                      Descuento: -{formatCurrency(item.discountAmount)}
                                    </div>
                                  )}
                                </div>
                                )}
                                {showAplicacionesSelector && (
                                  <div className="pl-2 bg-yellow-50 border border-yellow-200 rounded-lg p-2">
                                    <label className="text-xs font-semibold text-yellow-800">⚠️ Mascota a la que se aplicará (OBLIGATORIO):</label>
                                    <div className="space-y-2 mt-2">
                                      {[...Array(item.quantity)].map((_, unitIndex) => (
                                        <div key={unitIndex} className="flex items-center space-x-2">
                                          <span className="text-xs text-gray-600 dark:text-dark-textSecondary w-16">Unidad {unitIndex + 1}:</span>
                                          <select
                                            value={item.aplicaciones[unitIndex]?.mascota || ''}
                                            onChange={(e) => {
                                              const newCart = [...cart];
                                              if (!newCart[index].aplicaciones) {
                                                newCart[index].aplicaciones = [];
                                              }
                                              newCart[index].aplicaciones[unitIndex] = {
                                                ...newCart[index].aplicaciones[unitIndex],
                                                mascota: e.target.value,
                                                fechaAplicacion: new Date().toISOString()
                                              };
                                              setCart(newCart);
                                            }}
                                            className="form-input text-sm py-1 border-yellow-300 focus:border-yellow-500 focus:ring-yellow-500 flex-1"
                                            required
                                          >
                                            <option value="">Seleccionar mascota...</option>
                                            {pets.map(pet => (
                                              <option key={pet._id} value={pet._id}>
                                                {etiquetaMascota(pet)}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      ))}
                                    </div>
                                    {(!item.aplicaciones || item.aplicaciones.length === 0 || item.aplicaciones.some(a => !a.mascota)) && (
                                      <p className="text-xs text-red-600 mt-1">⚠️ Debes seleccionar una mascota para cada unidad</p>
                                    )}
                                  </div>
                                )}
                                {showMascotaSelector && (
                                  <div className={`pl-2 border rounded-lg p-2 ${showMascotaObligatorio ? 'bg-red-50 border-red-200' : 'bg-blue-50 border-blue-200'}`}>
                                    <label className={`text-xs font-semibold ${showMascotaObligatorio ? 'text-red-800' : 'text-blue-800'}`}>
                                      {showMascotaObligatorio ? 'Mascota a la que se aplicará (OBLIGATORIO):' : 'Mascota asociada (opcional):'}
                                    </label>
                                    <Autocomplete
                                      placeholder={showMascotaObligatorio ? 'Seleccionar mascota...' : 'Sin mascota'}
                                      localOptions={pets}
                                      displayValue={etiquetaMascota}
                              getOptionValue={(item) => item._id}
                              value={pets.find(p => p._id === item.mascota) || null}
                              onChange={(value) => {
                                const newCart = [...cart];
                                newCart[index].mascota = value;
                                setCart(newCart);
                              }}
                              minLength={0}
                              className={`text-sm py-1 mt-2 ${showMascotaObligatorio ? 'border-red-300 focus:border-red-500 focus:ring-red-500' : 'border-blue-300 focus:border-blue-500 focus:ring-blue-500'}`}
                              required={showMascotaObligatorio}
                            />
                                    {isService && item.quantity > 1 && (
                                      <label className="mt-2 flex items-start gap-2 text-xs text-gray-700 dark:text-dark-text cursor-pointer">
                                        <input
                                          type="checkbox"
                                          className="rounded border-gray-300"
                                          checked={pideMascotaPorUnidad(item)}
                                          onChange={(e) => {
                                            const newCart = [...cart];
                                            newCart[index] = { ...newCart[index], porUnidad: e.target.checked };
                                            setCart(newCart);
                                          }}
                                        />
                                        <span>
                                          Una mascota por unidad
                                          {!pideMascotaPorUnidad(item) && <span className="block text-gray-500">Las {item.quantity} unidades son para la misma mascota</span>}
                                        </span>
                                      </label>
                                    )}
                                    {isService && item.quantity > 1 && pideMascotaPorUnidad(item) && [...Array(item.quantity - 1)].map((_, k) => (
                                      <div key={k} className="mt-2">
                                        <span className="text-xs font-semibold text-red-800">Mascota {k + 2}:</span>
                                        <Autocomplete
                                          placeholder="Seleccionar mascota..."
                                          localOptions={pets}
                                          displayValue={etiquetaMascota}
                                          getOptionValue={(p) => p._id}
                                          value={pets.find(p => p._id === item.mascotasUnidades?.[k + 1]) || null}
                                          onChange={(value) => {
                                            const newCart = [...cart];
                                            const lista = [...(newCart[index].mascotasUnidades || [])];
                                            lista[k + 1] = value;
                                            newCart[index] = { ...newCart[index], mascotasUnidades: lista };
                                            setCart(newCart);
                                          }}
                                          minLength={0}
                                          className="text-sm py-1 mt-1 border-red-300 focus:border-red-500 focus:ring-red-500"
                                          required
                                        />
                                      </div>
                                    ))}
                                    {showMascotaObligatorio && mascotasDeServicio(item).some(m => !m) && (
                                      <p className="text-xs text-red-600 mt-1">⚠️ {item.quantity > 1 && pideMascotaPorUnidad(item) ? 'Selecciona una mascota para cada unidad del servicio' : 'Debes seleccionar una mascota para este servicio'}</p>
                                    )}
                                  </div>
                                )}
                                {showNextDose && (
                                  <div className="pl-2">
                                    <label className="text-xs text-gray-600 dark:text-dark-textSecondary">Días para próxima dosis:</label>
                                    <input
                                      type="number"
                                      min="0"
                                      value={item.diasProximaDosis || ''}
                                      onChange={(e) => {
                                        const newCart = [...cart];
                                        newCart[index].diasProximaDosis = e.target.value;
                                        setCart(newCart);
                                      }}
                                      className="form-input text-sm py-1"
                                      placeholder="Ej: 30"
                                    />
                                    {item.diasProximaDosis && parseInt(item.diasProximaDosis) > 0 ? (
                                      <p className="text-xs font-semibold text-brand-burgundy dark:text-brand-burgundy mt-1">
                                        Próxima dosis: {formatDateDDMMYYYY(calculateNextDoseDate(item.diasProximaDosis, saleDate))}
                                      </p>
                                    ) : (
                                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-1">
                                        Ingresa los días para calcular la próxima dosis
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Cart */}
                  <div className="space-y-4">
                    {/* Totals */}
                    <div className="border border-gray-200 dark:border-dark-border rounded-xl p-4 space-y-2 bg-white dark:bg-dark-card shadow-sm">
                      {(calculateTotalDiscount() > 0 || calculateCardCommission() > 0) && (
                      <div className="flex justify-between">
                        <span>Subtotal:</span>
                        <span className="font-medium">{formatCurrency(calculateSubtotal())}</span>
                      </div>
                      )}
                      {calculateTotalDiscount() > 0 && (
                        <div className="flex justify-between text-green-600 dark:text-green-400">
                          <span>{employeeDiscountApplied ? 'Descuento empleado (20%)' : 'Descuentos'}:</span>
                          <span className="font-medium">-{formatCurrency(calculateTotalDiscount())}</span>
                        </div>
                      )}
                      {calculateCardCommission() > 0 && (
                        <div className="flex justify-between text-brand-burgundy">
                          <span>Comisión por pago con tarjeta (4.06%):</span>
                          <span className="font-medium">{formatCurrency(calculateCardCommission())}</span>
                        </div>
                      )}
                      <div className={`flex justify-between text-lg font-bold ${(calculateTotalDiscount() > 0 || calculateCardCommission() > 0) ? 'border-t border-gray-200 dark:border-dark-border pt-2' : ''}`}>
                        <span>Total:</span>
                        <span className="text-brand-burgundy">{formatCurrency(calculateTotal())}</span>
                      </div>
                      {puntosEnteros(puntosUsar) > 0 && (
                        <>
                          <div className="flex justify-between text-violet-700 dark:text-violet-300">
                            <span>Pagado con puntos:</span>
                            <span className="font-medium">-{formatCurrency(puntosEnteros(puntosUsar))}</span>
                          </div>
                          <div className="flex justify-between font-bold">
                            <span>Total a cobrar:</span>
                            <span>{formatCurrency(calculateTotal() - puntosEnteros(puntosUsar))}</span>
                          </div>
                        </>
                      )}
                      {Math.abs(calculateNetIncome() - calculateTotal()) > 0.005 && (
                      <div className="flex justify-between text-sm text-gray-600 dark:text-dark-textSecondary">
                        <span>Ingreso neto (después de comisión):</span>
                        <span className="font-medium text-success-600">{formatCurrency(calculateNetIncome())}</span>
                      </div>
                      )}
                    </div>

                    {selectedCustomer?._id && !(saleChannel === 'mercado_libre' && useManualFinancials) && (
                      <CampoPuntos
                        resumen={puntosCliente}
                        cargando={cargandoPuntos}
                        disponibles={puntosCliente?.saldo || 0}
                        valor={puntosUsar}
                        onValor={setPuntosUsar}
                        elegible={montoParaPuntos(cart, employeeDiscountApplied)}
                      />
                    )}

                    {anticiposCliente.length > 0 && (
                      <CampoAnticipo
                        monto={anticipo}
                        nota={anticipoNota}
                        onMonto={setAnticipo}
                        onNota={setAnticipoNota}
                        total={calculateTotal() - puntosEnteros(puntosUsar)}
                        registrados={anticiposCliente}
                        seleccion={anticiposSel}
                        onSeleccion={setAnticiposSel}
                      />
                    )}

                    {/* Multiple Payments */}
                    <div>
                      <label className="form-label">Pagos</label>
                      <div className="space-y-2">
                        {payments.map((payment, index) => (
                          <div key={index} className="flex items-center space-x-2">
                            <select
                              value={payment.method}
                              onChange={(e) => updatePayment(index, 'method', e.target.value)}
                              className="form-input flex-1"
                            >
                              {getAvailablePaymentMethods(index).map(method => (
                                <option key={method} value={method}>
                                  {method === 'efectivo' ? 'Efectivo' : method === 'tarjeta' ? 'Tarjeta' : 'Transferencia'}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={payment.amount || ''}
                              onChange={(e) => updatePayment(index, 'amount', e.target.value)}
                              placeholder="Monto"
                              className="form-input w-32"
                            />
                            {payments.length > 1 && (
                              <button
                                onClick={() => removePayment(index)}
                                className="text-danger-600 hover:text-danger-900"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        ))}
                        {payments.length < 3 && (
                          <button
                            onClick={addPayment}
                            className="text-sm text-brand-burgundy hover:text-brand-burgundy-dark flex items-center"
                          >
                            <PlusCircle className="h-4 w-4 mr-1" />
                            Agregar pago
                          </button>
                        )}
                      </div>
                      <div className="mt-2 text-sm text-gray-600 dark:text-dark-textSecondary">
                        Total pagos: {formatCurrency(payments.reduce((sum, p) => sum + (p.amount || 0), 0))}
                      </div>
                    </div>

                    {/* Change (calculated automatically for cash payments) */}
                    {payments.some(p => p.method === 'efectivo') && (
                      <div className="bg-success-50 border border-success-200 rounded-xl p-3">
                        <div className="flex justify-between items-center">
                          <span className="font-medium text-success-900">Cambio:</span>
                          <span className="text-lg font-bold text-success-600">
                            {(() => {
                              const totalCash = payments.filter(p => p.method === 'efectivo').reduce((sum, p) => sum + (p.amount || 0), 0);
                              const nonCashTotal = payments.filter(p => p.method !== 'efectivo').reduce((sum, p) => sum + (p.amount || 0), 0);
                              const cashRequired = calculateTotal() - anticipoNueva(calculateTotal()) - puntosEnteros(puntosUsar) - nonCashTotal;
                              const change = totalCash - cashRequired;
                              return formatCurrency(Math.max(0, change));
                            })()}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Más opciones: lo que se usa poco queda plegado; se abre solo si algo ya está puesto */}
                    {(() => {
                      const anticipoFuera = anticiposCliente.length > 0;
                      const forzado = employeeDiscountApplied || saleChannel !== 'local' || !!notes.trim() || useCustomCommission || (!anticipoFuera && !!anticipo);
                      const abierto = masOpciones || forzado;
                      const resumen = [
                        saleChannel === 'mercado_libre' ? 'Mercado Libre' : saleChannel === 'redes_sociales' ? 'Redes sociales' : saleChannel === 'anuncios' ? 'Anuncios' : 'Local',
                        employeeDiscountApplied ? 'desc. empleado' : null,
                        !anticipoFuera && anticipo ? 'con anticipo' : null,
                        notes.trim() ? 'con notas' : null
                      ].filter(Boolean).join(' · ');
                      return (
                        <div className="border border-gray-200 dark:border-dark-border rounded-xl">
                          <button type="button" onClick={() => !forzado && setMasOpciones(v => !v)} aria-expanded={abierto} className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-left">
                            <span className="font-medium text-gray-800 dark:text-dark-text">Más opciones</span>
                            <span className="text-xs text-gray-500 dark:text-dark-textSecondary truncate">{resumen}{!forzado && (abierto ? ' ▲' : ' ▼')}</span>
                          </button>
                          {abierto && (
                            <div className="px-3 pb-3 space-y-4 border-t border-gray-100 dark:border-dark-border pt-3">
                          {/* Sale Channel */}
                          <div>
                            <label className="form-label">Canal de venta</label>
                            <select
                              value={saleChannel}
                              onChange={(e) => {
                                setSaleChannel(e.target.value);
                                // Reset manual financials when changing channel
                                if (e.target.value !== 'mercado_libre') {
                                  setUseManualFinancials(false);
                                  restaurarPrecios();
                                  setManualSubtotal('');
                                  setManualTotal('');
                                  setManualNetIncome('');
                                }
                              }}
                              className="form-input"
                            >
                              <option value="local">Local comercial</option>
                              <option value="mercado_libre">Mercado Libre</option>
                              <option value="redes_sociales">Redes Sociales</option>
                              <option value="anuncios">Anuncios</option>
                            </select>
                          </div>

                          {/* Mercado Libre - Manual Financials (Solo ADMIN) */}
                          {saleChannel === 'mercado_libre' && userRole === 'admin' && (
                            <div className="border border-primary-200 rounded-xl p-4 bg-primary-50">
                              <label className="flex items-center text-sm font-medium text-primary-900 mb-3">
                                <input
                                  type="checkbox"
                                  checked={useManualFinancials}
                                  onChange={(e) => { setUseManualFinancials(e.target.checked); if (!e.target.checked) restaurarPrecios(); }}
                                  className="mr-2 h-4 w-4 text-brand-burgundy focus:ring-primary-500 border-gray-300 rounded"
                                />
                                Editar valores financieros manualmente
                              </label>
                              {useManualFinancials && (
                                <div className="space-y-3">
                                  <p className="text-xs text-primary-900">
                                    Puedes cambiar el precio de cada pieza en el carrito. Si dejas Subtotal y Total vacíos se toman de esos precios.
                                  </p>
                                  <div>
                                    <label className="form-label text-sm">Subtotal</label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={manualSubtotal}
                                      onChange={(e) => setManualSubtotal(e.target.value)}
                                      className="form-input"
                                      placeholder={cart.reduce((s, i) => s + (i.subtotalBeforeDiscount || 0), 0).toFixed(2)}
                                    />
                                  </div>
                                  <div>
                                    <label className="form-label text-sm">Total</label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={manualTotal}
                                      onChange={(e) => setManualTotal(e.target.value)}
                                      className="form-input"
                                      placeholder={(manualSubtotal !== '' ? Number(manualSubtotal) : cart.reduce((s, i) => s + (i.subtotalBeforeDiscount || 0), 0)).toFixed(2)}
                                    />
                                  </div>
                                  <div>
                                    <label className="form-label text-sm">Ingreso Neto</label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={manualNetIncome}
                                      onChange={(e) => setManualNetIncome(e.target.value)}
                                      className="form-input"
                                      placeholder="0.00"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Employee Discount Checkbox */}
                          <div>
                            <label className="flex items-center text-sm cursor-pointer">
                              <input
                                type="checkbox"
                                checked={employeeDiscountApplied}
                                onChange={(e) => handleEmployeeDiscountToggle(e.target.checked)}
                                className="mr-2"
                              />
                              Descuento de empleado (20%)
                            </label>
                          </div>

                              {!anticipoFuera && (
                          <CampoAnticipo
                            monto={anticipo}
                            nota={anticipoNota}
                            onMonto={setAnticipo}
                            onNota={setAnticipoNota}
                            total={calculateTotal() - puntosEnteros(puntosUsar)}
                            registrados={anticiposCliente}
                            seleccion={anticiposSel}
                            onSeleccion={setAnticiposSel}
                          />
                              )}
                              {userRole === 'admin' && (
                              <div className="">
                                <label className="flex items-center text-sm">
                                  <input
                                    type="checkbox"
                                    checked={useCustomCommission}
                                    onChange={(e) => setUseCustomCommission(e.target.checked)}
                                    className="mr-2"
                                  />
                                  Modificar comisión manual
                                </label>
                                {useCustomCommission && (
                                  <div className="mt-2">
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={customCommission}
                                      onChange={(e) => setCustomCommission(e.target.value)}
                                      className="form-input"
                                      placeholder="Monto de comisión"
                                    />
                                  </div>
                                )}
                              </div>
                              )}
                          {/* Notes */}
                          <div>
                            <label className="form-label">Notas</label>
                            <textarea
                              value={notes}
                              onChange={(e) => setNotes(e.target.value)}
                              className="form-input"
                              rows={2}
                              placeholder="Notas adicionales..."
                            />
                          </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>

            {/* Footer Sticky */}
            <div className="sticky bottom-0 bg-white dark:bg-dark-card p-4 sm:p-6 border-t border-gray-200 dark:border-dark-border rounded-b-xl">
              <div className="flex space-x-3">
                <button
                  onClick={() => setShowModal(false)}
                  className="flex-1 btn btn-secondary btn-md"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleSubmitSale}
                  disabled={cart.length === 0}
                  className="flex-[2] btn btn-primary btn-md whitespace-nowrap"
                  aria-label="Registrar Venta"
                >
                  <DollarSign className="h-4 w-4 mr-1 shrink-0" />
                  Cobrar {formatCurrency(Math.max(0, calculateTotal() - puntosEnteros(puntosUsar) - anticipoNueva(calculateTotal())))}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Sale Modal */}
      {showEditModal && editingSale && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          <div className="flex items-center justify-center min-h-screen px-4">
            <div className="modal-overlay" onClick={handleCloseEditModal} />
            
            <div className="relative modal-content max-w-4xl w-full sm:max-w-4xl max-h-[90vh] overflow-y-auto animate-slide-up">
              <div className="p-4 sm:p-6">
                <h3 className="text-base sm:text-lg font-semibold text-gray-900 dark:text-dark-text mb-4 sm:mb-6">Editar Venta #{editingSale._id.slice(-6)}</h3>
                
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
                  {/* Products and Services */}
                  <div className="lg:col-span-2 space-y-4 sm:space-y-6">
                    {/* Customer Selection */}
                    <div>
                      <label className="form-label">Cliente</label>
                      <Autocomplete
                        placeholder="Sin cliente (escribe para buscar)"
                        fetchOptions={fetchCustomersForAutocomplete}
                        displayValue={(item) => item ? `${item.name || ''}${item.phone ? ` - ${item.phone}` : ''}` : ''}
                        getOptionValue={(item) => item._id}
                        value={editCustomer}
                        onChange={async (value) => {
                          setEditPet('');
                          if (!value) {
                            setEditCustomer(null);
                            return;
                          }
                          try {
                            const response = await customersAPI.getById(value);
                            setEditCustomer(response.data.data);
                            await fetchPetsByCustomer(value);
                          } catch (error) {
                            console.error('Error fetching customer:', error);
                            setEditCustomer(null);
                          }
                        }}
                        minLength={1}
                      />
                    </div>

                    {/* Pet Selection */}
                    {editCustomer && (
                      <div>
                        <label className="form-label">Mascota</label>
                        <select
                          value={editPet}
                          onChange={(e) => setEditPet(e.target.value)}
                          className="form-input"
                        >
                          <option value="">Sin mascota</option>
                          {pets.map(pet => (
                            <option key={pet._id} value={pet._id}>
                              {etiquetaMascota(pet)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Unified Search for Edit */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="form-label mb-0">Agregar producto o servicio</label>
                        <button type="button" onClick={() => setEditVerCatalogo(v => !v)} className="text-xs text-brand-burgundy hover:underline">
                          {editVerCatalogo ? 'Ocultar catálogo' : 'Ver catálogo'}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={editSearchQuery}
                        onChange={(e) => setEditSearchQuery(e.target.value)}
                        className="form-input"
                        placeholder="Escribe o escanea código de barras..."
                      />
                      {editSearchResults.length > 0 && (
                        <div className="mt-2 border border-gray-200 dark:border-dark-border rounded-xl max-h-48 overflow-y-auto bg-white dark:bg-dark-card">
                          {editSearchResults.map((item, index) => (
                            <div
                              key={item._id}
                              onClick={() => {
                                addToEditCart(item, item.type);
                                setEditSearchQuery('');
                                setEditSearchResults([]);
                                setEditSelectedSearchIndex(-1);
                              }}
                              className="p-3 cursor-pointer border-b border-gray-100 last:border-0 hover:bg-gray-50 dark:bg-dark-surface transition-colors"
                            >
                              <div className="flex items-center gap-2">
                                <span className={`text-xs px-2 py-1 rounded ${
                                  item.type === 'producto' 
                                    ? 'bg-blue-100 text-blue-800' 
                                    : 'bg-green-100 text-green-800'
                                }`}>
                                  {item.type === 'producto' ? 'Producto' : 'Servicio'}
                                </span>
                                <p className="font-medium text-gray-900 dark:text-dark-text">{item.name}</p>
                              </div>
                              {item.type === 'producto' && (
                                <p className="text-sm text-gray-500 dark:text-dark-textSecondary">SKU: {item.sku} - Stock: {item.stock}</p>
                              )}
                              {item.type === 'servicio' && (
                                <p className="text-sm text-gray-500 dark:text-dark-textSecondary">{item.duration} min</p>
                              )}
                              <p className="text-sm font-medium text-brand-burgundy">
                                {formatCurrency(item.price)}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {editVerCatalogo && (
                    <div className="space-y-4 border border-gray-200 dark:border-dark-border rounded-xl p-3">
                    {/* Products */}
                    <div>
                      <h4 className="font-medium text-gray-900 dark:text-dark-text mb-3">Productos</h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3">
                        {products.filter(p => p.stock > 0).map(product => (
                          <div key={product._id} className="border border-gray-200 dark:border-dark-border rounded-xl p-3 hover:border-primary-300 hover:shadow-sm transition-all duration-200">
                            <div className="flex justify-between items-start">
                              <div className="flex-1">
                                <p className="font-medium text-gray-900 dark:text-dark-text">{product.name}</p>
                                <p className="text-sm text-gray-500 dark:text-dark-textSecondary">Stock: {product.stock}</p>
                                <p className="text-sm font-medium text-brand-burgundy">
                                  {formatCurrency(product.price)}
                                </p>
                              </div>
                              <button
                                onClick={() => addToEditCart(product, 'producto')}
                                className="btn btn-primary btn-sm"
                              >
                                <PlusCircle className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Services */}
                    <div>
                      <h4 className="font-medium text-gray-900 dark:text-dark-text mb-3">Servicios</h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3">
                        {services.map(service => (
                          <div key={service._id} className="border border-gray-200 dark:border-dark-border rounded-xl p-3 hover:border-primary-300 hover:shadow-sm transition-all duration-200">
                            <div className="flex justify-between items-start">
                              <div className="flex-1">
                                <p className="font-medium text-gray-900 dark:text-dark-text">{service.name}</p>
                                <p className="text-sm text-gray-500 dark:text-dark-textSecondary">{service.duration} min</p>
                                <p className="text-sm font-medium text-brand-burgundy">
                                  {formatCurrency(service.price)}
                                </p>
                              </div>
                              <button
                                onClick={() => addToEditCart(service, 'servicio')}
                                className="btn btn-primary btn-sm"
                              >
                                <PlusCircle className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                    </div>
                    )}
                  </div>

                  {/* Edit Cart */}
                  <div className="space-y-4">
                    <div>
                      <h4 className="font-semibold text-gray-900 dark:text-dark-text mb-3">Carrito</h4>
                      <div className="border border-gray-200 dark:border-dark-border rounded-xl p-4 space-y-3 bg-gray-50 dark:bg-dark-surface">
                        {editCart.length === 0 ? (
                          <p className="text-gray-500 dark:text-dark-textSecondary text-center py-4">Carrito vacío</p>
                        ) : (
                          editCart.map((item, index) => {
                            let categoryLower = '';
                            if (item.category) {
                              if (typeof item.category === 'object' && item.category.name) {
                                categoryLower = item.category.name.toString().toLowerCase();
                              } else {
                                categoryLower = item.category.toString().toLowerCase();
                              }
                            }
                            
                            const isVaccine = categoryLower === 'vacunas' || categoryLower === 'vacuna';
                            const isDewormer = categoryLower === 'desparasitantes' || categoryLower === 'desparasitante' || categoryLower.includes('desparasitante');
                            const isService = item.type === 'servicio';
                            const showMascotaSelector = editCustomer && !isVaccine && !isDewormer;
                            const showMascotaObligatorio = isService;
                            const showAplicacionesSelector = (isVaccine || isDewormer) && item.type === 'producto';
                            const showNextDose = showAplicacionesSelector;
                            const baseProximaDosis = editSaleDate || editingSale?.date;

                            return (
                              <div key={index} className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <div className="flex-1">
                                    <p className="font-medium text-gray-900 dark:text-dark-text">{item.name}</p>
                                    <p className="text-sm text-gray-500 dark:text-dark-textSecondary">
                                      {formatCurrency(item.unitPrice)} c/u
                                      {!item.verDescuento && (item.discountType || 'ninguno') === 'ninguno' && !editEmployeeDiscountApplied && (
                                        <>
                                          {' · '}
                                          <button
                                            type="button"
                                            onClick={() => setEditCart(prev => prev.map((it, i) => (i === index ? { ...it, verDescuento: true } : it)))}
                                            className="text-brand-burgundy hover:underline"
                                            aria-label={`Poner descuento a ${item.name}`}
                                          >
                                            Descuento
                                          </button>
                                        </>
                                      )}
                                    </p>
                                  </div>
                                  <div className="flex items-center space-x-2">
                                    <button
                                      onClick={() => updateEditQuantity(index, item.quantity - 1)}
                                      className="text-gray-400 dark:text-dark-textSecondary hover:text-gray-600 dark:text-dark-textSecondary"
                                    >
                                      <MinusCircle className="h-4 w-4" />
                                    </button>
                                    <span className="w-8 text-center">{item.quantity}</span>
                                    <button
                                      onClick={() => updateEditQuantity(index, item.quantity + 1)}
                                      className="text-gray-400 dark:text-dark-textSecondary hover:text-gray-600 dark:text-dark-textSecondary"
                                    >
                                      <PlusCircle className="h-4 w-4" />
                                    </button>
                                    <button
                                      onClick={() => removeFromEditCart(index)}
                                      className="text-danger-600 hover:text-danger-900"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </div>
                                
                                {/* Descuento por item en edición: solo si se pidió o ya tiene descuento */}
                                {(item.verDescuento || (item.discountType || 'ninguno') !== 'ninguno') && (
                                <div className="pl-2 bg-gray-50 dark:bg-dark-surface border border-gray-200 dark:border-dark-border rounded-lg p-2">
                                  <div className="flex items-center space-x-2">
                                    <select
                                      value={item.discountType || 'ninguno'}
                                      onChange={(e) => updateEditItemDiscount(index, 'discountType', e.target.value)}
                                      className="form-input text-sm py-1 flex-1"
                                      disabled={editEmployeeDiscountApplied}
                                    >
                                      <option value="ninguno">Sin descuento</option>
                                      <option value="porcentaje">Porcentaje</option>
                                      <option value="monto">Monto fijo</option>
                                    </select>
                                    {item.discountType !== 'ninguno' && (
                                      <input
                                        type="number"
                                        value={item.discountValue || ''}
                                        onChange={(e) => updateEditItemDiscount(index, 'discountValue', e.target.value)}
                                        placeholder={item.discountType === 'porcentaje' ? '%' : '$'}
                                        min="0"
                                        max={item.discountType === 'porcentaje' ? 100 : item.subtotalBeforeDiscount}
                                        className="form-input text-sm py-1 w-24"
                                        disabled={editEmployeeDiscountApplied}
                                      />
                                    )}
                                  </div>
                                  {item.discountType !== 'ninguno' && item.discountAmount > 0 && (
                                    <div className="mt-1 text-xs text-green-600 dark:text-green-400">
                                      Descuento: -{formatCurrency(item.discountAmount)}
                                    </div>
                                  )}
                                </div>
                                )}
                                {showAplicacionesSelector && (
                                  <div className="pl-2 bg-yellow-50 border border-yellow-200 rounded-lg p-2">
                                    <label className="text-xs font-semibold text-yellow-800">⚠️ Mascota a la que se aplicará (OBLIGATORIO):</label>
                                    <div className="space-y-2 mt-2">
                                      {[...Array(item.quantity)].map((_, unitIndex) => (
                                        <div key={unitIndex} className="flex items-center space-x-2">
                                          <span className="text-xs text-gray-600 dark:text-dark-textSecondary w-16">Unidad {unitIndex + 1}:</span>
                                          <select
                                            value={item.aplicaciones[unitIndex]?.mascota || ''}
                                            onChange={(e) => {
                                              const newCart = [...editCart];
                                              if (!newCart[index].aplicaciones) {
                                                newCart[index].aplicaciones = [];
                                              }
                                              newCart[index].aplicaciones[unitIndex] = {
                                                ...newCart[index].aplicaciones[unitIndex],
                                                mascota: e.target.value,
                                                fechaAplicacion: new Date().toISOString()
                                              };
                                              setEditCart(newCart);
                                            }}
                                            className="form-input text-sm py-1 border-yellow-300 focus:border-yellow-500 focus:ring-yellow-500 flex-1"
                                            required
                                          >
                                            <option value="">Seleccionar mascota...</option>
                                            {pets.map(pet => (
                                              <option key={pet._id} value={pet._id}>
                                                {etiquetaMascota(pet)}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      ))}
                                    </div>
                                    {(!item.aplicaciones || item.aplicaciones.length === 0 || item.aplicaciones.some(a => !a.mascota)) && (
                                      <p className="text-xs text-red-600 mt-1">⚠️ Debes seleccionar una mascota para cada unidad</p>
                                    )}
                                  </div>
                                )}
                                {showNextDose && (
                                  <div className="pl-2">
                                    <label className="text-xs text-gray-600 dark:text-dark-textSecondary">Días para próxima dosis:</label>
                                    <input
                                      type="number"
                                      min="0"
                                      value={item.diasProximaDosis || ''}
                                      onChange={(e) => {
                                        const newCart = [...editCart];
                                        newCart[index] = { ...newCart[index], diasProximaDosis: e.target.value };
                                        setEditCart(newCart);
                                      }}
                                      className="form-input text-sm py-1"
                                      placeholder="Ej: 30"
                                      aria-label={`Días para próxima dosis de ${item.name}`}
                                    />
                                    {item.diasProximaDosis && parseInt(item.diasProximaDosis) > 0 ? (
                                      <p className="text-xs font-semibold text-brand-burgundy mt-1">
                                        Próxima dosis: {formatCalendarDate(new Date(new Date(`${String(baseProximaDosis || '').slice(0, 10)}T12:00:00Z`).getTime() + parseInt(item.diasProximaDosis) * 86400000))}. Al guardar se actualiza en el carnet.
                                      </p>
                                    ) : (
                                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-1">
                                        Sin días: no se agenda ni se cambia la próxima dosis
                                      </p>
                                    )}
                                  </div>
                                )}
                                {showMascotaSelector && (
                                  <div className={`pl-2 border rounded-lg p-2 ${showMascotaObligatorio ? 'bg-red-50 border-red-200' : 'bg-blue-50 border-blue-200'}`}>
                                    <label className={`text-xs font-semibold ${showMascotaObligatorio ? 'text-red-800' : 'text-blue-800'}`}>
                                      {showMascotaObligatorio ? 'Mascota a la que se aplicará (OBLIGATORIO):' : 'Mascota asociada (opcional):'}
                                    </label>
                                    <select
                                      value={item.mascota || ''}
                                      onChange={(e) => {
                                        const newCart = [...editCart];
                                        newCart[index].mascota = e.target.value;
                                        setEditCart(newCart);
                                      }}
                                      className={`form-input text-sm py-1 mt-2 ${showMascotaObligatorio ? 'border-red-300 focus:border-red-500 focus:ring-red-500' : 'border-blue-300 focus:border-blue-500 focus:ring-blue-500'}`}
                                      required={showMascotaObligatorio}
                                    >
                                      <option value="">{showMascotaObligatorio ? 'Seleccionar mascota...' : 'Sin mascota'}</option>
                                      {pets.length === 0 ? (
                                        <option value="" disabled>Este cliente no tiene mascotas</option>
                                      ) : (
                                        pets.map(pet => (
                                          <option key={pet._id} value={pet._id}>
                                            {etiquetaMascota(pet)}
                                          </option>
                                        ))
                                      )}
                                    </select>
                                    {isService && item.quantity > 1 && (
                                      <label className="mt-2 flex items-start gap-2 text-xs text-gray-700 dark:text-dark-text cursor-pointer">
                                        <input
                                          type="checkbox"
                                          className="rounded border-gray-300"
                                          checked={pideMascotaPorUnidad(item)}
                                          onChange={(e) => {
                                            const newCart = [...editCart];
                                            newCart[index] = { ...newCart[index], porUnidad: e.target.checked };
                                            setEditCart(newCart);
                                          }}
                                        />
                                        <span>
                                          Una mascota por unidad
                                          {!pideMascotaPorUnidad(item) && <span className="block text-gray-500">Las {item.quantity} unidades son para la misma mascota</span>}
                                        </span>
                                      </label>
                                    )}
                                    {isService && item.quantity > 1 && pideMascotaPorUnidad(item) && [...Array(item.quantity - 1)].map((_, k) => (
                                      <div key={k} className="mt-2">
                                        <span className="text-xs font-semibold text-red-800">Mascota {k + 2}:</span>
                                        <select
                                          value={item.mascotasUnidades?.[k + 1] || ''}
                                          onChange={(e) => {
                                            const newCart = [...editCart];
                                            const lista = [...(newCart[index].mascotasUnidades || [])];
                                            lista[k + 1] = e.target.value;
                                            newCart[index] = { ...newCart[index], mascotasUnidades: lista };
                                            setEditCart(newCart);
                                          }}
                                          className="form-input text-sm py-1 mt-1 border-red-300 focus:border-red-500 focus:ring-red-500"
                                          required
                                        >
                                          <option value="">Seleccionar mascota...</option>
                                          {pets.map(pet => (
                                            <option key={pet._id} value={pet._id}>{etiquetaMascota(pet)}</option>
                                          ))}
                                        </select>
                                      </div>
                                    ))}
                                    {showMascotaObligatorio && mascotasDeServicio(item).some(m => !m) && (
                                      <p className="text-xs text-red-600 mt-1">⚠️ {item.quantity > 1 && pideMascotaPorUnidad(item) ? 'Selecciona una mascota para cada unidad del servicio' : 'Debes seleccionar una mascota para este servicio'}</p>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Employee Discount Checkbox in Edit */}
                    <div>
                      <label className="flex items-center text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editEmployeeDiscountApplied}
                          onChange={(e) => handleEditEmployeeDiscountToggle(e.target.checked)}
                          className="mr-2"
                        />
                        Descuento de empleado (20%)
                      </label>
                    </div>

                    {/* Totals */}
                    <div className="border-t border-gray-200 dark:border-dark-border pt-4 space-y-2">
                      <div className="flex justify-between text-gray-600 dark:text-dark-textSecondary">
                        <span>Subtotal:</span>
                        <span>{formatCurrency(editCart.reduce((sum, item) => sum + (item.subtotalBeforeDiscount || (item.quantity * item.unitPrice)), 0))}</span>
                      </div>
                      {(editCart.reduce((sum, item) => sum + (item.discountAmount || 0), 0) > 0 || editEmployeeDiscountApplied) && (
                        <div className="flex justify-between text-green-600 dark:text-green-400">
                          <span>{editEmployeeDiscountApplied ? 'Descuento empleado (20%)' : 'Descuentos'}:</span>
                          <span>-{formatCurrency(editEmployeeDiscountApplied 
                            ? Math.round((editCart.reduce((sum, item) => sum + (item.subtotalBeforeDiscount || (item.quantity * item.unitPrice)), 0) * 0.20) * 100) / 100
                            : editCart.reduce((sum, item) => sum + (item.discountAmount || 0), 0))}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold text-lg text-gray-900 dark:text-dark-text pt-2 border-t border-gray-200 dark:border-dark-border">
                        <span>Total:</span>
                        <span>{formatCurrency(editEmployeeDiscountApplied
                          ? Math.round((editCart.reduce((sum, item) => sum + (item.subtotalBeforeDiscount || (item.quantity * item.unitPrice)), 0) * 0.80) * 100) / 100
                          : editCart.reduce((sum, item) => sum + (item.subtotalAfterDiscount ?? (item.quantity * item.unitPrice)), 0))}</span>
                      </div>
                    </div>

                    {editingSale?.puntos && editCustomer?._id && (
                      <CampoPuntos
                        resumen={editPuntosCliente}
                        cargando={cargandoEditPuntos}
                        disponibles={(editPuntosCliente?.saldo || 0) + (String(editingSale?.customer?._id || editingSale?.customer || '') === String(editCustomer._id) ? (editingSale?.puntos?.canjeados || 0) : 0)}
                        valor={editPuntosUsar}
                        onValor={setEditPuntosUsar}
                        elegible={montoParaPuntos(editCart, editEmployeeDiscountApplied)}
                      />
                    )}
                    {puntosEnteros(editPuntosUsar) > 0 && (
                      <div className="flex justify-between text-violet-700 dark:text-violet-300 font-medium">
                        <span>Pagado con puntos:</span>
                        <span>-{formatCurrency(puntosEnteros(editPuntosUsar))}</span>
                      </div>
                    )}

                    <CampoAnticipo
                      monto={editAnticipo}
                      nota={editAnticipoNota}
                      onMonto={setEditAnticipo}
                      onNota={setEditAnticipoNota}
                      total={(editEmployeeDiscountApplied
                        ? Math.round((editCart.reduce((sum, item) => sum + (item.subtotalBeforeDiscount || (item.quantity * item.unitPrice)), 0) * 0.80) * 100) / 100
                        : editCart.reduce((sum, item) => sum + (item.subtotalAfterDiscount ?? (item.quantity * item.unitPrice)), 0)) - puntosEnteros(editPuntosUsar)}
                      registrados={editAnticiposCliente}
                      seleccion={editAnticiposSel}
                      onSeleccion={setEditAnticiposSel}
                    />

                    {/* Multiple Payments in Edit */}
                    <div>
                      <label className="form-label">Pagos</label>
                      <div className="space-y-2">
                        {editPayments.map((payment, index) => (
                          <div key={index} className="flex items-center space-x-2">
                            <select
                              value={payment.method}
                              onChange={(e) => updateEditPayment(index, 'method', e.target.value)}
                              className="form-input flex-1"
                            >
                              {getAvailableEditPaymentMethods(index).map(method => (
                                <option key={method} value={method}>
                                  {method === 'efectivo' ? 'Efectivo' : method === 'tarjeta' ? 'Tarjeta' : 'Transferencia'}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={payment.amount || ''}
                              onChange={(e) => updateEditPayment(index, 'amount', e.target.value)}
                              placeholder="Monto"
                              className="form-input w-32"
                            />
                            {editPayments.length > 1 && (
                              <button
                                onClick={() => removeEditPayment(index)}
                                className="text-danger-600 hover:text-danger-900"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        ))}
                        {editPayments.length < 3 && (
                          <button
                            onClick={addEditPayment}
                            className="text-sm text-brand-burgundy hover:text-brand-burgundy-dark flex items-center"
                          >
                            <PlusCircle className="h-4 w-4 mr-1" />
                            Agregar pago
                          </button>
                        )}
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="text-sm text-gray-600 dark:text-dark-textSecondary">
                          Total pagos: {formatCurrency(editPayments.reduce((sum, p) => sum + (p.amount || 0), 0))}
                        </div>
                        <button
                          onClick={() => {
                            const total = editEmployeeDiscountApplied
                              ? editCart.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0) * 0.80
                              : editCart.reduce((sum, item) => sum + (item.subtotalAfterDiscount ?? (item.quantity * item.unitPrice)), 0);
                            setEditPayments([{ method: 'efectivo', amount: Math.max(0, Math.round((total - anticipoEdit(total) - puntosEnteros(editPuntosUsar)) * 100) / 100) }]);
                            toast.success(anticipoEdit(total) > 0 ? 'Pagos ajustados a lo que falta por pagar' : 'Pagos ajustados al total actual');
                          }}
                          className="text-sm text-blue-600 hover:text-blue-800 underline"
                        >
                          Ajustar pagos al total
                        </button>
                      </div>
                    </div>

                    {/* Change in Edit */}
                    {editPayments.some(p => p.method === 'efectivo') && (
                      <div className="bg-success-50 border border-success-200 rounded-xl p-3">
                        <div className="flex justify-between items-center">
                          <span className="font-medium text-success-900">Cambio:</span>
                          <span className="text-lg font-bold text-success-600">
                            {(() => {
                              const totalCash = editPayments.filter(p => p.method === 'efectivo').reduce((sum, p) => sum + (p.amount || 0), 0);
                              const nonCashTotal = editPayments.filter(p => p.method !== 'efectivo').reduce((sum, p) => sum + (p.amount || 0), 0);
                              const total = editCart.reduce((sum, item) => sum + (item.subtotalAfterDiscount ?? (item.quantity * item.unitPrice)), 0);
                              const cashRequired = total - anticipoEdit(total) - puntosEnteros(editPuntosUsar) - nonCashTotal;
                              const change = totalCash - cashRequired;
                              return formatCurrency(Math.max(0, change));
                            })()}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Sale Channel */}
                    <div>
                      <label className="form-label">Canal de venta</label>
                      <select
                        value={editSaleChannel}
                        onChange={(e) => setEditSaleChannel(e.target.value)}
                        className="form-input"
                      >
                        <option value="local">Local comercial</option>
                        <option value="mercado_libre">Mercado Libre</option>
                        <option value="redes_sociales">Redes Sociales</option>
                        <option value="anuncios">Anuncios</option>
                      </select>
                    </div>

                    {/* Sale Date */}
                    <div>
                      <label className="form-label">Fecha de venta</label>
                      <input
                        type="date"
                        value={editSaleDate}
                        onChange={(e) => setEditSaleDate(e.target.value)}
                        className="form-input"
                      />
                    </div>

                    {/* Notes */}
                    <div>
                      <label className="form-label">Notas</label>
                      <textarea
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        className="form-input"
                        rows={3}
                        placeholder="Notas adicionales..."
                      />
                    </div>

                    {/* Actions */}
                    <div className="flex space-x-3">
                      <button
                        onClick={handleCloseEditModal}
                        className="flex-1 btn btn-secondary btn-md"
                      >
                        Cancelar
                      </button>
                      <button
                        onClick={handleSaveEdit}
                        disabled={editCart.length === 0}
                        className="flex-1 btn btn-primary btn-md"
                      >
                        <DollarSign className="h-4 w-4 mr-2" />
                        Actualizar Venta
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {ticketVenta && <TicketVentaModal venta={ticketVenta} onClose={() => setTicketVenta(null)} />}
    </div>
  );
};

export default Sales;
