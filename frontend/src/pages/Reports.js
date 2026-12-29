import React, { useState, useEffect } from 'react';
import { reportsAPI } from '../services/api';
import { hoyTepicISO } from '../helpers/dateUtils';
import toast from 'react-hot-toast';
import Skeleton, { SkeletonCard } from '../components/Skeleton';
import { Download, TrendingUp, DollarSign, ShoppingCart, CreditCard, Store, Package, UserPlus } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell } from 'recharts';

const NOMBRES_CATEGORIA_GASTO = {
  renta: 'Renta', servicios: 'Servicios (luz, agua, internet)', nomina: 'Nómina', materiales: 'Materiales',
  marketing: 'Marketing', mantenimiento: 'Mantenimiento', impuestos: 'Impuestos', otros: 'Otros'
};

const Reports = () => {
  const [incomeStatement, setIncomeStatement] = useState(null);
  const [salesSummary, setSalesSummary] = useState(null);
  const [salesBehavior, setSalesBehavior] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedPeriod, setSelectedPeriod] = useState('month');
  const [dateRange, setDateRange] = useState({
    startDate: '',
    endDate: '',
    useRange: false
  });
  const [showExpensesModal, setShowExpensesModal] = useState(false);
  const [expensesDetail, setExpensesDetail] = useState(null);
  const [loadingExpenses, setLoadingExpenses] = useState(false);
  const [showSalesModal, setShowSalesModal] = useState(false);
  const [salesDetail, setSalesDetail] = useState(null);
  const [loadingSales, setLoadingSales] = useState(false);
  const [clientesNuevos, setClientesNuevos] = useState(null);
  const [verTodosNuevos, setVerTodosNuevos] = useState(false);

  const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

  useEffect(() => {
    const fetchReportData = async () => {
      try {
        const params = {};
        if (dateRange.useRange) {
          if (dateRange.startDate) params.startDate = dateRange.startDate;
          if (dateRange.endDate) params.endDate = dateRange.endDate;
        } else {
          params.period = selectedPeriod;
        }

        const [profitRes, salesRes] = await Promise.all([
          // Rentabilidad: solo administradores (403 para el resto → no se muestra la sección)
          reportsAPI.getProfitability(params).catch(err => {
            if (err.response?.status === 403) return null;
            throw err;
          }),
          reportsAPI.getSalesSummary(params)
        ]);

        setIncomeStatement(profitRes ? profitRes.data.data : null);
        setSalesSummary(salesRes.data.data);

        // Intentar cargar comportamiento de ventas, pero no fallar si hay error
        try {
          const behaviorRes = await reportsAPI.getSalesBehavior(params);
          setSalesBehavior(behaviorRes.data.data);
        } catch (behaviorError) {
          console.warn('No se pudo cargar comportamiento de ventas:', behaviorError);
          setSalesBehavior(null);
        }

        // Clientes nuevos del periodo (si falla, solo no se muestra el apartado)
        try {
          const nuevosRes = await reportsAPI.getNewCustomers(params);
          setClientesNuevos(nuevosRes.data.data);
        } catch (nuevosError) {
          console.warn('No se pudo cargar clientes nuevos:', nuevosError);
          setClientesNuevos(null);
        }
      } catch (error) {
        toast.error('Error al cargar reportes');
      } finally {
        setLoading(false);
      }
    };

    fetchReportData();
  }, [selectedPeriod, dateRange]);

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN'
    }).format(amount);
  };

  const formatDate = (dateInput) => {
    if (!dateInput) return '—';
    // Si es string en formato YYYY-MM-DD (filtros de calendario), usar lógica original
    if (typeof dateInput === 'string' && dateInput.includes('-') && dateInput.split('-').length === 3) {
      const [year, month, day] = dateInput.split('-').map(Number);
      if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
        return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
      }
    }
    // Si es Date object o ISO string (MongoDB), usar lógica UTC (misma que Costs.js)
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return '—';
    const day = String(d.getUTCDate()).padStart(2, '0');
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    const year = d.getUTCFullYear();
    return `${day}/${month}/${year}`;
  };

  const getPeriodDisplay = () => {
    if (dateRange.useRange && dateRange.startDate && dateRange.endDate) {
      return `${formatDate(dateRange.startDate)} - ${formatDate(dateRange.endDate)}`;
    }
    
    const periodNames = {
      'day': 'Hoy',
      'week': 'Esta semana',
      'month': 'Este mes',
      'year': 'Este año'
    };
    return periodNames[selectedPeriod] || '';
  };

  const handleExpensesClick = async () => {
    setShowExpensesModal(true);
    setLoadingExpenses(true);
    setExpensesDetail(null);
    
    try {
      const params = {};
      if (dateRange.useRange) {
        if (dateRange.startDate) params.startDate = dateRange.startDate;
        if (dateRange.endDate) params.endDate = dateRange.endDate;
      } else {
        params.period = selectedPeriod;
      }
      
      console.log('Parámetros enviados a expenses-detail:', params);
      const response = await reportsAPI.getExpensesDetail(params);
      console.log('Respuesta de expenses-detail:', response.data);
      setExpensesDetail(response.data.data);
    } catch (error) {
      toast.error('Error al cargar detalle de gastos');
      console.error('Error al cargar gastos:', error);
    } finally {
      setLoadingExpenses(false);
    }
  };

  const handleExpensesModalClose = () => {
    setShowExpensesModal(false);
    setExpensesDetail(null);
  };

  const handleSalesClick = async () => {
    setShowSalesModal(true);
    setLoadingSales(true);
    setSalesDetail(null);
    
    try {
      const params = {};
      if (dateRange.useRange) {
        if (dateRange.startDate) params.startDate = dateRange.startDate;
        if (dateRange.endDate) params.endDate = dateRange.endDate;
      } else {
        params.period = selectedPeriod;
      }
      
      console.log('Parámetros enviados a sales-detail:', params);
      const response = await reportsAPI.getSalesDetail(params);
      console.log('Respuesta de sales-detail:', response.data);
      setSalesDetail(response.data.data);
    } catch (error) {
      toast.error('Error al cargar detalle de ventas');
      console.error('Error al cargar ventas:', error);
    } finally {
      setLoadingSales(false);
    }
  };

  const handleSalesModalClose = () => {
    setShowSalesModal(false);
    setSalesDetail(null);
  };

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape' && showExpensesModal) {
        handleExpensesModalClose();
      }
      if (e.key === 'Escape' && showSalesModal) {
        handleSalesModalClose();
      }
    };

    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [showExpensesModal, showSalesModal]);

  const handleExportExcel = async () => {
    try {
      const params = {};
      if (dateRange.useRange) {
        if (dateRange.startDate) params.startDate = dateRange.startDate;
        if (dateRange.endDate) params.endDate = dateRange.endDate;
      } else {
        params.period = selectedPeriod;
      }

      const response = await reportsAPI.exportSales(params);
      
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      
      const start = dateRange.startDate || hoyTepicISO();
      const end = dateRange.endDate || hoyTepicISO();
      link.setAttribute('download', `Reporte_Ventas_${start}_${end}.xlsx`);
      
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      
      toast.success('Reporte exportado correctamente');
    } catch (error) {
      toast.error('Error al exportar reporte');
    }
  };

  const getChannelName = (channel) => {
    const names = {
      'local': 'Local comercial',
      'mercado_libre': 'Mercado Libre',
      'redes_sociales': 'Redes sociales',
      'anuncios': 'Anuncios'
    };
    return names[channel] || channel;
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <Skeleton variant="title" className="w-48" />
            <Skeleton variant="text" className="w-64 mt-2" />
          </div>
          <div className="flex items-center space-x-3">
            <Skeleton variant="input" className="w-32" />
            <Skeleton variant="button" />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map(i => <SkeletonCard key={i} />)}
        </div>
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  return (
    <>
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-600 dark:text-dark-textSecondary">REPORTE DE VENTAS</h1>
          <p className="mt-1 text-sm text-brand-burgundy">
            Periodo: {getPeriodDisplay()}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={dateRange.useRange ? 'custom' : selectedPeriod}
            onChange={(e) => {
              const value = e.target.value;
              if (value === 'custom') {
                setDateRange({ ...dateRange, useRange: true });
              } else {
                setDateRange({ startDate: '', endDate: '', useRange: false });
                setSelectedPeriod(value);
              }
            }}
            className="form-input"
          >
            <option value="day">Día</option>
            <option value="week">Semana</option>
            <option value="month">Mes</option>
            <option value="year">Año</option>
            <option value="custom">Rango personalizado</option>
          </select>
          {dateRange.useRange && (
            <>
              <input
                type="date"
                value={dateRange.startDate}
                onChange={(e) => setDateRange({ ...dateRange, startDate: e.target.value })}
                className="form-input"
              />
              <input
                type="date"
                value={dateRange.endDate}
                onChange={(e) => setDateRange({ ...dateRange, endDate: e.target.value })}
                className="form-input"
                min={dateRange.startDate}
              />
            </>
          )}
          <button 
            onClick={handleExportExcel}
            className="btn btn-secondary btn-md"
          >
            <Download className="h-4 w-4 mr-2" />
            Exportar
          </button>
        </div>
      </div>

      {/* Comportamiento de Ventas - KPIs */}
      {salesBehavior && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          <div className="card">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <div className="flex-1 pr-3">
                  <p className="text-xs sm:text-sm text-brand-burgundy">Total Ventas</p>
                  <p className="text-xl sm:text-2xl font-bold text-gray-600 dark:text-dark-textSecondary mt-1">{formatCurrency(salesBehavior.totalMonto)}</p>
                </div>
                <div className="p-2 bg-white dark:bg-dark-card-100 rounded-lg flex-shrink-0">
                  <DollarSign className="h-4 w-4 sm:h-5 sm:w-5 text-blue-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-2">{salesBehavior.totalVentas} ventas</p>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <div className="flex-1 pr-3">
                  <p className="text-xs sm:text-sm text-brand-burgundy">Ticket Promedio</p>
                  <p className="text-xl sm:text-2xl font-bold text-gray-600 dark:text-dark-textSecondary mt-1">{formatCurrency(salesBehavior.ticketPromedio)}</p>
                </div>
                <div className="p-2 bg-green-100 rounded-lg flex-shrink-0">
                  <TrendingUp className="h-4 w-4 sm:h-5 sm:w-5 text-green-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-2">Por venta</p>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <div className="flex-1 pr-3">
                  <p className="text-xs sm:text-sm text-brand-burgundy">Unidades Vendidas</p>
                  <p className="text-xl sm:text-2xl font-bold text-gray-600 dark:text-dark-textSecondary mt-1">{salesBehavior.totalUnidades}</p>
                </div>
                <div className="p-2 bg-purple-100 rounded-lg flex-shrink-0">
                  <Package className="h-4 w-4 sm:h-5 sm:w-5 text-purple-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-2">Total productos</p>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <div className="flex-1 pr-3">
                  <p className="text-xs sm:text-sm text-brand-burgundy">Canal Principal</p>
                  <p className="text-base sm:text-lg font-bold text-gray-600 dark:text-dark-textSecondary mt-1">{getChannelName(salesBehavior.canalPrincipal)}</p>
                </div>
                <div className="p-2 bg-orange-100 rounded-lg flex-shrink-0">
                  <Store className="h-4 w-4 sm:h-5 sm:w-5 text-orange-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-2">Más ventas</p>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <div className="flex-1 pr-3">
                  <p className="text-xs sm:text-sm text-brand-burgundy">Método Principal</p>
                  <p className="text-base sm:text-lg font-bold text-gray-600 dark:text-dark-textSecondary mt-1 capitalize">{salesBehavior.metodoPagoPrincipal}</p>
                </div>
                <div className="p-2 bg-pink-100 rounded-lg flex-shrink-0">
                  <CreditCard className="h-4 w-4 sm:h-5 sm:w-5 text-pink-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-2">Más usado</p>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <div className="flex-1 pr-3">
                  <p className="text-xs sm:text-sm text-brand-burgundy">Producto Top</p>
                  <p className="text-base sm:text-lg font-bold text-gray-600 dark:text-dark-textSecondary mt-1">{salesBehavior.productoMasVendido || 'N/A'}</p>
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-1">{salesBehavior.productoTopQuantity || 0} unidades</p>
                </div>
                <div className="p-2 bg-indigo-100 rounded-lg flex-shrink-0">
                  <ShoppingCart className="h-4 w-4 sm:h-5 sm:w-5 text-indigo-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-2">Más vendido</p>
            </div>
          </div>
        </div>
      )}

      {/* Estado de resultados (rentabilidad real, solo administradores), en lenguaje sencillo */}
      {incomeStatement && (() => {
        const r = incomeStatement;
        const pctExacto = r.calidad.pctCostoVerificado;
        const etiquetaCosto = pctExacto >= 99 ? 'Costo exacto' : pctExacto <= 0 ? 'Costo aproximado' : `Costo exacto en ${pctExacto}%`;
        const gano = r.utilidadOperacion >= 0;
        const deCada100 = Math.abs(Math.round(r.margenOperacion));
        const nombreMes = mes => {
          const [y, m] = mes.split('-').map(Number);
          return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('es-MX', { month: 'long', timeZone: 'UTC' });
        };
        return (
          <div className="card">
            <div className="card-header flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
              <div>
                <h3 className="text-base sm:text-lg font-medium text-gray-600 dark:text-dark-textSecondary">¿CUÁNTO GANÓ EL NEGOCIO?</h3>
                <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textSecondary mt-1">
                  Lo que se vendió, menos lo que costó la mercancía vendida, menos los gastos del negocio.
                </p>
              </div>
              <span
                className={`text-xs font-medium px-2 py-1 rounded-full self-start whitespace-nowrap ${
                  pctExacto >= 99 ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-800'
                }`}
                title="Exacto: el sistema sabe cuánto costó cada pieza vendida. Aproximado: ventas anteriores al 12/nov/2026, calculadas con el costo actual del producto."
              >
                {etiquetaCosto}
              </span>
            </div>
            <div className="card-body">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
                <div className="md:border-r border-gray-200 dark:border-dark-border md:pr-6 border-b md:border-b-0 pb-4 md:pb-0">
                  <h4 className="font-semibold text-gray-600 dark:text-dark-textSecondary mb-3 sm:mb-4 flex items-center">
                    <span className="w-3 h-3 bg-blue-500 rounded-full mr-2"></span>
                    LO QUE SE VENDIÓ
                  </h4>
                  <div className="space-y-2 sm:space-y-3 text-sm sm:text-base">
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-brand-burgundy">Productos:</span>
                      <span className="font-semibold">{formatCurrency(r.ventas.productos)}</span>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-brand-burgundy">Servicios:</span>
                      <span className="font-semibold">{formatCurrency(r.ventas.servicios)}</span>
                    </div>
                    {r.comisiones.tarjeta > 0 && (
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-brand-burgundy" title="El banco cobra 4.06% de cada pago con tarjeta">Comisión del banco por pagos con tarjeta:</span>
                        <span className="font-semibold text-danger-600">-{formatCurrency(r.comisiones.tarjeta)}</span>
                      </div>
                    )}
                    {r.comisiones.otras > 0 && (
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-brand-burgundy">Comisión de Mercado Libre:</span>
                        <span className="font-semibold text-danger-600">-{formatCurrency(r.comisiones.otras)}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center gap-2 text-base sm:text-lg font-bold border-t border-gray-200 dark:border-dark-border pt-2 sm:pt-3 mt-2 sm:mt-3">
                      <span className="text-gray-600 dark:text-dark-textSecondary">Lo que entró:</span>
                      <span className="text-success-600">{formatCurrency(r.ingresoNeto)}</span>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-dark-textSecondary">{r.ventas.cantidad} ventas, ya sin comisiones</p>
                  </div>
                </div>

                <div className="md:border-r border-gray-200 dark:border-dark-border md:pr-6 border-b md:border-b-0 pb-4 md:pb-0">
                  <h4 className="font-semibold text-gray-600 dark:text-dark-textSecondary mb-3 sm:mb-4 flex items-center">
                    <span className="w-3 h-3 bg-red-500 rounded-full mr-2"></span>
                    LO QUE SE GASTÓ
                  </h4>
                  <div className="space-y-2 sm:space-y-3 text-sm sm:text-base">
                    <div>
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-brand-burgundy">Costo de la mercancía vendida:</span>
                        <span className="font-semibold">{formatCurrency(r.costoVentas.total - (r.costoVentas.serviciosExternos || 0))}</span>
                      </div>
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                        Lo que costó comprar los productos que se vendieron{r.costoVentas.productosEstimado > 0 ? ' (aproximado)' : ''}
                      </p>
                    </div>
                    {r.costoVentas.serviciosExternos > 0 && (
                      <div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-brand-burgundy">Estudios y servicios externos:</span>
                          <span className="font-semibold">{formatCurrency(r.costoVentas.serviciosExternos)}</span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                          Lo que cobró el laboratorio u otros proveedores por los servicios vendidos
                        </p>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleExpensesClick}
                      className="w-full text-left pt-2 hover:opacity-80"
                      title="Ver el detalle de gastos"
                    >
                      <span className="text-xs uppercase tracking-wide text-gray-500 dark:text-dark-textSecondary">Gastos del negocio (ver detalle)</span>
                      {r.gastos.porCategoria.map(c => (
                        <div key={c.categoria} className="flex justify-between items-center gap-2 mt-1">
                          <span className="text-brand-burgundy">{NOMBRES_CATEGORIA_GASTO[c.categoria] || c.categoria}:</span>
                          <span className="font-semibold">{formatCurrency(c.monto)}</span>
                        </div>
                      ))}
                      {r.gastos.porCategoria.length === 0 && (
                        <p className="text-xs text-gray-500 mt-1">No hay gastos registrados en este periodo</p>
                      )}
                    </button>
                    {r.ajustesInventario && r.ajustesInventario.registros > 0 && (
                      <div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-brand-burgundy">Mermas y ajustes de inventario:</span>
                          <span className="font-semibold">{formatCurrency(r.ajustesInventario.neto)}</span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                          Mercancía dañada, perdida o usada en el negocio
                          {r.ajustesInventario.sobrantes > 0 ? `, menos ${formatCurrency(r.ajustesInventario.sobrantes)} de sobrantes encontrados` : ''}
                        </p>
                      </div>
                    )}
                    <div className="flex justify-between items-center gap-2 text-base sm:text-lg font-bold border-t border-gray-200 dark:border-dark-border pt-2 sm:pt-3">
                      <span className="text-gray-600 dark:text-dark-textSecondary">Total gastado:</span>
                      <span className="text-danger-600">{formatCurrency(r.costoVentas.total + r.gastos.total + (r.ajustesInventario ? r.ajustesInventario.neto : 0))}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="font-semibold text-gray-600 dark:text-dark-textSecondary mb-3 sm:mb-4 flex items-center">
                    <span className={`w-3 h-3 rounded-full mr-2 ${gano ? 'bg-green-500' : 'bg-red-500'}`}></span>
                    RESULTADO
                  </h4>
                  <div className="space-y-2 sm:space-y-3 text-sm sm:text-base">
                    <div className="flex justify-between items-center gap-2 text-lg sm:text-xl font-bold">
                      <span className="text-gray-600 dark:text-dark-textSecondary">{gano ? 'Ganancia:' : 'Pérdida:'}</span>
                      <span className={gano ? 'text-success-600' : 'text-danger-600'}>
                        {formatCurrency(Math.abs(r.utilidadOperacion))}
                      </span>
                    </div>
                    <p className={`text-sm ${gano ? 'text-success-600' : 'text-danger-600'}`}>
                      {r.ingresoNeto > 0
                        ? (gano
                          ? `De cada $100 que entraron, quedaron $${deCada100} de ganancia.`
                          : `De cada $100 que entraron, se perdieron $${deCada100}.`)
                        : 'No hubo ventas en este periodo.'}
                    </p>
                    {r.ventas.productos > 0 && (
                      <div className="border-t border-gray-200 dark:border-dark-border pt-2">
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-brand-burgundy">Ganancia en productos:</span>
                          <span className="font-semibold">{formatCurrency(r.margenProductos.utilidad)}</span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                          Lo vendido en productos menos lo que costaron ({r.margenProductos.margen}% de lo vendido)
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {(r.gastos.recurrentesNoCapturados.length > 0 || r.calidad.notas.length > 0) && (
                <div className="mt-4 sm:mt-6 rounded-lg border border-yellow-300 bg-yellow-50 dark:bg-transparent p-3 sm:p-4 text-sm space-y-3">
                  {r.gastos.recurrentesNoCapturados.length > 0 && (
                    <div>
                      <p className="font-semibold text-yellow-800 dark:text-yellow-300">
                        Gastos que se pagan cada mes y todavía no están registrados en este periodo:
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {r.gastos.recurrentesNoCapturados.map(f => (
                          <li key={`${f.descripcion}-${f.mes}`} className="flex justify-between gap-2 text-gray-700 dark:text-dark-textSecondary">
                            <span>{f.descripcion} ({nombreMes(f.mes)})</span>
                            <span className="font-medium">{formatCurrency(f.monto)}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-1 text-gray-600 dark:text-dark-textSecondary">
                        Si ya se pagaron, regístralos en Costos. Si se suman, el resultado sería{' '}
                        <span className="font-semibold">
                          {r.utilidadOperacionAjustada >= 0 ? 'ganancia de ' : 'pérdida de '}
                          {formatCurrency(Math.abs(r.utilidadOperacionAjustada))}
                        </span>.
                      </p>
                    </div>
                  )}
                  {r.calidad.notas.map(n => (
                    <p key={n} className="text-gray-700 dark:text-dark-textSecondary">{n}</p>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Gráficas Principales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Ingresos, costos y utilidad */}
        {incomeStatement && (
          <div className="card">
            <div className="card-header">
              <h3 className="text-lg font-medium text-gray-600 dark:text-dark-textSecondary">LO QUE ENTRÓ, LO QUE SE GASTÓ Y EL RESULTADO</h3>
            </div>
            <div className="card-body">
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={[
                  { name: 'Entró', valor: incomeStatement.ingresoNeto, color: '#3b82f6', onClick: handleSalesClick },
                  { name: 'Costo vendido', valor: incomeStatement.costoVentas.total, color: '#f59e0b' },
                  { name: 'Gastos', valor: incomeStatement.gastos.total, color: '#ef4444', onClick: handleExpensesClick },
                  { name: 'Resultado', valor: incomeStatement.utilidadOperacion, color: incomeStatement.utilidadOperacion >= 0 ? '#10b981' : '#ef4444' }
                ]}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis />
                  <Tooltip formatter={(value) => formatCurrency(value)} />
                  <Bar dataKey="valor" name="Monto">
                    {[
                      { color: '#3b82f6', onClick: handleSalesClick },
                      { color: '#f59e0b' },
                      { color: '#ef4444', onClick: handleExpensesClick },
                      { color: incomeStatement.utilidadOperacion >= 0 ? '#10b981' : '#ef4444' }
                    ].map((entry, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={entry.color}
                        cursor={entry.onClick ? 'pointer' : 'default'}
                        onClick={entry.onClick}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Métodos de Pago - Donut Chart */}
        {salesSummary && salesSummary.salesByPaymentMethod && (
          <div className="card">
            <div className="card-header">
              <h3 className="text-lg font-medium text-gray-600 dark:text-dark-textSecondary">DINERO RECIBIDO POR MÉTODO DE PAGO</h3>
              <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-1">Los anticipos cuentan el día que el cliente los dio; de cada venta solo cuenta lo que se cobró ese día.</p>
            </div>
            <div className="card-body">
              <ResponsiveContainer width="100%" height={300}>
                <PieChart>
                  <Pie
                    data={salesSummary.salesByPaymentMethod.map((method, index) => ({
                      name: method._id.charAt(0).toUpperCase() + method._id.slice(1),
                      value: method.total,
                      count: method.count
                    }))}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                    outerRadius={80}
                    fill="#8884d8"
                    dataKey="value"
                  >
                    {salesSummary.salesByPaymentMethod.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => formatCurrency(value)} />
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-4 space-y-2">
                {salesSummary.salesByPaymentMethod.map((method, index) => (
                  <div key={index} className="flex justify-between items-center text-sm">
                    <span className="capitalize">{method._id}:</span>
                    <div className="text-right">
                      <span className="font-semibold">{formatCurrency(method.total)}</span>
                      <span className="text-gray-500 dark:text-dark-textSecondary ml-2">({method.count} {method.count === 1 ? 'movimiento' : 'movimientos'})</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Ventas por Canal */}
      {salesSummary && salesSummary.salesByChannel && (
        <div className="card">
          <div className="card-header">
            <h3 className="text-lg font-medium text-gray-600 dark:text-dark-textSecondary">VENTAS POR CANAL</h3>
          </div>
          <div className="card-body">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="order-2 lg:order-1">
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={salesSummary.salesByChannel.map(channel => ({
                    name: getChannelName(channel._id),
                    total: channel.total,
                    netIncome: channel.netIncome
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" />
                    <YAxis />
                    <Tooltip formatter={(value) => formatCurrency(value)} />
                    <Legend />
                    <Bar dataKey="total" fill="#3b82f6" name="Total" />
                    <Bar dataKey="netIncome" fill="#10b981" name="Ingreso Neto" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-3 order-1 lg:order-2">
                <h4 className="font-medium text-gray-600 dark:text-dark-textSecondary">Resumen por Canal</h4>
                {salesSummary.salesByChannel.map((channel, index) => (
                  <div key={index} className="border border-gray-200 dark:border-dark-border rounded-lg p-4">
                    <div className="flex justify-between items-center mb-3">
                      <span className="font-semibold text-gray-600 dark:text-dark-textSecondary">{getChannelName(channel._id)}</span>
                      <span className="text-sm text-gray-500 dark:text-dark-textSecondary">{channel.count} transacciones</span>
                    </div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-brand-burgundy">Productos:</span>
                      <span className="font-semibold">{channel.productQuantity || 0} unidades</span>
                    </div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-brand-burgundy">Servicios:</span>
                      <span className="font-semibold">{channel.serviceQuantity || 0} servicios</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-brand-burgundy">Total:</span>
                      <span className="font-semibold">{formatCurrency(channel.total)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Clientes nuevos del periodo */}
      {clientesNuevos && (() => {
        const r = clientesNuevos.resumen;
        const diferencia = r.nuevos - r.periodoAnterior;
        const fechaCorta = (f) => f ? new Date(f).toLocaleDateString('es-MX', { timeZone: 'America/Mazatlan', day: 'numeric', month: 'short', year: 'numeric' }) : '';
        const lista = verTodosNuevos ? clientesNuevos.clientes : clientesNuevos.clientes.slice(0, 10);
        const maxComo = Math.max(1, ...clientesNuevos.porComoNosConocio.map(c => c.cantidad));
        return (
          <div className="card">
            <div className="card-header flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-brand-burgundy" />
              <h3 className="text-lg font-medium text-gray-600 dark:text-dark-textSecondary">CLIENTES NUEVOS</h3>
            </div>
            <div className="card-body space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg bg-gray-50 dark:bg-dark-surface p-3">
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary">Se registraron</p>
                  <p className="text-2xl font-bold text-gray-700 dark:text-dark-text">{r.nuevos}</p>
                  <p className={`text-xs ${diferencia > 0 ? 'text-green-600' : diferencia < 0 ? 'text-red-600' : 'text-gray-500 dark:text-dark-textSecondary'}`}>
                    {diferencia === 0 ? 'Igual que' : `${diferencia > 0 ? '+' : ''}${diferencia} vs`} el periodo anterior ({r.periodoAnterior})
                  </p>
                </div>
                <div className="rounded-lg bg-gray-50 dark:bg-dark-surface p-3">
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary">Ya compraron</p>
                  <p className="text-2xl font-bold text-gray-700 dark:text-dark-text">{r.yaCompraron}</p>
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                    {r.nuevos > 0 ? `${Math.round((r.yaCompraron / r.nuevos) * 100)}% de los nuevos` : 'Sin clientes nuevos'}
                  </p>
                </div>
                <div className="rounded-lg bg-gray-50 dark:bg-dark-surface p-3">
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary">Ya regresaron</p>
                  <p className="text-2xl font-bold text-gray-700 dark:text-dark-text">{r.regresaron}</p>
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary">Compraron 2 veces o más</p>
                </div>
                <div className="rounded-lg bg-gray-50 dark:bg-dark-surface p-3">
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary">Lo que han gastado</p>
                  <p className="text-2xl font-bold text-gray-700 dark:text-dark-text">{formatCurrency(r.gastado)}</p>
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                    {r.yaCompraron > 0 ? `${formatCurrency(r.ticketPromedio)} por cliente` : 'Aún sin compras'}
                  </p>
                </div>
              </div>

              {r.clientesQueCompraron > 0 && (
                <p className="text-sm text-gray-600 dark:text-dark-textSecondary">
                  De los <strong>{r.clientesQueCompraron}</strong> clientes que compraron en este periodo, <strong>{r.nuevosEntreCompradores}</strong> {r.nuevosEntreCompradores === 1 ? 'era nuevo' : 'eran nuevos'}.
                  {r.referidos > 0 && <> {r.referidos} {r.referidos === 1 ? 'cliente nuevo llegó' : 'clientes nuevos llegaron'} recomendado por otro cliente.</>}
                </p>
              )}

              {clientesNuevos.porComoNosConocio.length > 0 && (
                <div>
                  <h4 className="font-medium text-gray-600 dark:text-dark-textSecondary mb-2">¿Cómo nos conocieron?</h4>
                  <div className="space-y-2">
                    {clientesNuevos.porComoNosConocio.map(c => (
                      <div key={c.nombre} className="flex items-center gap-3 text-sm">
                        <span className="w-36 sm:w-48 shrink-0 truncate text-gray-600 dark:text-dark-textSecondary" title={c.nombre}>{c.nombre}</span>
                        <div className="flex-1 h-3 rounded-full bg-gray-100 dark:bg-dark-surface overflow-hidden">
                          <div className={`h-full rounded-full ${c.nombre === 'Sin especificar' ? 'bg-gray-300 dark:bg-gray-600' : 'bg-brand-burgundy'}`} style={{ width: `${(c.cantidad / maxComo) * 100}%` }} />
                        </div>
                        <span className="w-8 text-right font-semibold text-gray-700 dark:text-dark-text">{c.cantidad}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {clientesNuevos.clientes.length > 0 ? (
                <div>
                  <h4 className="font-medium text-gray-600 dark:text-dark-textSecondary mb-2">Lista de clientes nuevos</h4>
                  <div className="divide-y divide-gray-100 dark:divide-dark-border border border-gray-200 dark:border-dark-border rounded-lg">
                    {lista.map(c => (
                      <div key={c._id} className="flex items-start justify-between gap-3 p-3">
                        <div className="min-w-0">
                          <p className="font-medium text-gray-700 dark:text-dark-text truncate">{c.name}</p>
                          <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                            {c.phone} · Registrado el {fechaCorta(c.createdAt)}
                          </p>
                          {(c.comoNosConocio || c.referidoPor) && (
                            <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                              {c.comoNosConocio}{c.referidoPor ? `${c.comoNosConocio ? ' · ' : ''}Recomendado por ${c.referidoPor}` : ''}
                            </p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          {c.compras > 0 ? (
                            <>
                              <p className="font-semibold text-gray-700 dark:text-dark-text">{formatCurrency(c.gastado)}</p>
                              <p className="text-xs text-gray-500 dark:text-dark-textSecondary">{c.compras} {c.compras === 1 ? 'compra' : 'compras'}</p>
                            </>
                          ) : (
                            <span className="text-xs px-2 py-1 rounded-full bg-amber-100 text-amber-800">Aún no compra</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {clientesNuevos.clientes.length > 10 && (
                    <button type="button" onClick={() => setVerTodosNuevos(v => !v)} className="mt-2 text-sm text-brand-burgundy hover:underline">
                      {verTodosNuevos ? 'Ver menos' : `Ver los ${clientesNuevos.clientes.length}`}
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-sm text-gray-500 dark:text-dark-textSecondary">No se registraron clientes nuevos en este periodo.</p>
              )}
            </div>
          </div>
        );
      })()}

      {/* Productos Más Vendidos */}
      {salesSummary && salesSummary.topProducts && (
        <div className="card">
          <div className="card-header">
            <h3 className="text-lg font-medium text-gray-600 dark:text-dark-textSecondary">PRODUCTOS MÁS VENDIDOS</h3>
          </div>
          <div className="card-body">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={salesSummary.topProducts.slice(0, 5)}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" />
                    <YAxis />
                    <Tooltip formatter={(value) => value + ' unidades'} />
                    <Legend />
                    <Bar dataKey="totalQuantity" fill="#8b5cf6" name="Unidades" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2">
                <h4 className="font-medium text-gray-600 dark:text-dark-textSecondary mb-3">Top 10 Productos</h4>
                {salesSummary.topProducts.map((product, index) => (
                  <div key={index} className="flex justify-between items-center p-3 bg-gray-50 dark:bg-dark-surface rounded-lg">
                    <div className="flex items-center">
                      <span className="w-6 h-6 bg-purple-100 text-purple-600 rounded-full flex items-center justify-center text-sm font-semibold mr-3">
                        {index + 1}
                      </span>
                      <span className="font-medium text-gray-600 dark:text-dark-textSecondary">{product.name}</span>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-gray-600 dark:text-dark-textSecondary">{product.totalQuantity} unidades</div>
                      <div className="text-sm text-gray-500 dark:text-dark-textSecondary">{formatCurrency(product.totalRevenue)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Servicios Más Vendidos */}
      {salesSummary && salesSummary.topServices && (
        <div className="card">
          <div className="card-header">
            <h3 className="text-lg font-medium text-gray-600 dark:text-dark-textSecondary">SERVICIOS MÁS VENDIDOS</h3>
          </div>
          <div className="card-body">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={salesSummary.topServices.slice(0, 5)}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" />
                    <YAxis />
                    <Tooltip formatter={(value) => value + ' servicios'} />
                    <Legend />
                    <Bar dataKey="totalQuantity" fill="#10b981" name="Servicios" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2">
                <h4 className="font-medium text-gray-600 dark:text-dark-textSecondary mb-3">Top 10 Servicios</h4>
                {salesSummary.topServices.map((service, index) => (
                  <div key={index} className="flex justify-between items-center p-3 bg-gray-50 dark:bg-dark-surface rounded-lg">
                    <div className="flex items-center">
                      <span className="w-6 h-6 bg-green-100 text-green-600 rounded-full flex items-center justify-center text-sm font-semibold mr-3">
                        {index + 1}
                      </span>
                      <span className="font-medium text-gray-600 dark:text-dark-textSecondary">{service.name}</span>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-gray-600 dark:text-dark-textSecondary">{service.totalQuantity} servicios</div>
                      <div className="text-sm text-gray-500 dark:text-dark-textSecondary">{formatCurrency(service.totalRevenue)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tendencia de Ventas */}
      {salesSummary && salesSummary.salesByPeriod && salesSummary.salesByPeriod.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h3 className="text-lg font-medium text-gray-600 dark:text-dark-textSecondary">TENDENCIA DE VENTAS</h3>
          </div>
          <div className="card-body">
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={salesSummary.salesByPeriod.map(item => ({
                name: selectedPeriod === 'day' ? `${item._id.day}/${item._id.month}` :
                      selectedPeriod === 'week' ? `Semana` :
                      selectedPeriod === 'month' ? `${item._id.month}/${item._id.year}` :
                      `${item._id.month}/${item._id.year}`,
                ventas: item.totalSales,
                ingresoNeto: item.totalNetIncome
              }))}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip formatter={(value) => formatCurrency(value)} />
                <Legend />
                <Line type="monotone" dataKey="ventas" stroke="#3b82f6" strokeWidth={2} name="Ventas" />
                <Line type="monotone" dataKey="ingresoNeto" stroke="#10b981" strokeWidth={2} name="Ingreso Neto" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>

    {/* Modal de Detalle de Gastos */}
    {showExpensesModal && (
      <div 
        className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-3 sm:p-4"
        onClick={handleExpensesModalClose}
      >
        <div 
          className="bg-white dark:bg-dark-card rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-gray-200 dark:border-dark-border flex justify-between items-center">
            <h3 className="text-base sm:text-xl font-semibold text-gray-600 dark:text-dark-textSecondary">
              Detalle de gastos — {getPeriodDisplay()}
            </h3>
            <button 
              onClick={handleExpensesModalClose}
              className="text-gray-500 hover:text-gray-700 dark:text-dark-textSecondary dark:hover:text-gray-300 p-1"
            >
              <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          
          <div className="p-4 sm:p-6 flex-1 overflow-auto">
            {loadingExpenses ? (
              <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-burgundy"></div>
              </div>
            ) : expensesDetail && expensesDetail.expenses.length > 0 ? (
              <>
                <div className="mb-4 sm:mb-6 p-3 sm:p-4 bg-gray-50 dark:bg-dark-surface rounded-lg">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
                    <div>
                      <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textSecondary">Total de gastos</p>
                      <p className="text-xl sm:text-2xl font-bold text-gray-600 dark:text-dark-textSecondary">
                        {formatCurrency(expensesDetail.summary.totalCostos)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textSecondary">Gastos registrados</p>
                      <p className="text-xl sm:text-2xl font-bold text-gray-600 dark:text-dark-textSecondary">
                        {expensesDetail.summary.count}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textSecondary">Costos fijos</p>
                      <p className="text-lg sm:text-xl font-semibold text-gray-600 dark:text-dark-textSecondary">
                        {formatCurrency(expensesDetail.summary.costosFijos)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                  <table className="min-w-full divide-y divide-gray-200 dark:divide-dark-border">
                    <thead className="bg-gray-50 dark:bg-dark-surface">
                      <tr>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Fecha
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Concepto
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Categoría
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Tipo
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-right text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Monto
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-dark-card divide-y divide-gray-200 dark:divide-dark-border">
                      {expensesDetail.expenses.map((expense) => (
                        <tr key={expense._id}>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-gray-600 dark:text-dark-textSecondary">
                            {formatDate(expense.date)}
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 text-xs sm:text-sm text-gray-600 dark:text-dark-textSecondary">
                            {expense.description}
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-gray-600 dark:text-dark-textSecondary capitalize">
                            {expense.category}
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 whitespace-nowrap text-xs sm:text-sm">
                            <span className={`px-2 py-0.5 sm:px-2.5 sm:py-0.5 rounded-full text-xs font-medium ${
                              expense.type === 'fijo' 
                                ? 'bg-blue-100 text-blue-800' 
                                : 'bg-orange-100 text-orange-800'
                            }`}>
                              {expense.type}
                            </span>
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-right font-semibold text-gray-600 dark:text-dark-textSecondary">
                            {formatCurrency(expense.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 sm:mt-6 p-3 sm:p-4 bg-gray-50 dark:bg-dark-surface rounded-lg flex justify-between items-center">
                  <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textSecondary">Total de gastos</p>
                  <p className="text-lg sm:text-xl font-bold text-gray-600 dark:text-dark-textSecondary">
                    {formatCurrency(expensesDetail.summary.totalCostos)}
                  </p>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center h-64 text-gray-500 dark:text-dark-textSecondary">
                <svg className="w-12 h-12 sm:w-16 sm:h-16 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <p className="text-base sm:text-lg">No hay gastos registrados en este período</p>
              </div>
            )}
          </div>

          <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-gray-200 dark:border-dark-border flex justify-end">
            <button 
              onClick={handleExpensesModalClose}
              className="btn btn-secondary btn-md w-full sm:w-auto"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Modal de Detalle de Ventas */}
    {showSalesModal && (
      <div 
        className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-3 sm:p-4"
        onClick={handleSalesModalClose}
      >
        <div 
          className="bg-white dark:bg-dark-card rounded-lg shadow-xl max-w-6xl w-full max-h-[90vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-gray-200 dark:border-dark-border flex justify-between items-center">
            <h3 className="text-base sm:text-xl font-semibold text-gray-600 dark:text-dark-textSecondary">
              Detalle de ingresos — {getPeriodDisplay()}
            </h3>
            <button 
              onClick={handleSalesModalClose}
              className="text-gray-500 hover:text-gray-700 dark:text-dark-textSecondary dark:hover:text-gray-300 p-1"
            >
              <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          
          <div className="p-4 sm:p-6 flex-1 overflow-auto">
            {loadingSales ? (
              <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-burgundy"></div>
              </div>
            ) : salesDetail && salesDetail.sales.length > 0 ? (
              <>
                <div className="mb-4 sm:mb-6 p-3 sm:p-4 bg-gray-50 dark:bg-dark-surface rounded-lg">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
                    <div>
                      <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textSecondary">Total de ingresos</p>
                      <p className="text-xl sm:text-2xl font-bold text-gray-600 dark:text-dark-textSecondary">
                        {formatCurrency(salesDetail.summary.totalVentas)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textSecondary">Ventas registradas</p>
                      <p className="text-xl sm:text-2xl font-bold text-gray-600 dark:text-dark-textSecondary">
                        {salesDetail.summary.count}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textSecondary">Ingreso neto</p>
                      <p className="text-lg sm:text-xl font-semibold text-gray-600 dark:text-dark-textSecondary">
                        {formatCurrency(salesDetail.summary.totalNetIncome)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                  <table className="min-w-full divide-y divide-gray-200 dark:divide-dark-border">
                    <thead className="bg-gray-50 dark:bg-dark-surface">
                      <tr>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Fecha
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Folio
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider">
                          Cliente
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider">
                          Productos/Servicios
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Método de pago
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-left text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Canal
                        </th>
                        <th className="px-3 py-2 sm:px-6 sm:py-3 text-right text-xs font-semibold text-gray-500 dark:text-dark-textSecondary uppercase tracking-wider whitespace-nowrap">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-dark-card divide-y divide-gray-200 dark:divide-dark-border">
                      {salesDetail.sales.map((sale) => (
                        <tr key={sale._id}>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-gray-600 dark:text-dark-textSecondary">
                            {formatDate(sale.date)}
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-gray-600 dark:text-dark-textSecondary">
                            {sale._id ? sale._id.toString().slice(-8) : '—'}
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 text-xs sm:text-sm text-gray-600 dark:text-dark-textSecondary">
                            {sale.customer ? sale.customer.name : '—'}
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 text-xs sm:text-sm text-gray-600 dark:text-dark-textSecondary">
                            {sale.items && sale.items.length > 0 ? (
                              <div className="space-y-1">
                                {sale.items.slice(0, 2).map((item, idx) => (
                                  <div key={idx} className="text-xs">
                                    {item.type === 'producto' ? '📦' : '✂️'} {item.quantity}x 
                                    {item.item?.name || item.item || 'N/A'}
                                  </div>
                                ))}
                                {sale.items.length > 2 && (
                                  <div className="text-xs text-gray-500">
                                    +{sale.items.length - 2} más
                                  </div>
                                )}
                              </div>
                            ) : '—'}
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 whitespace-nowrap text-xs sm:text-sm capitalize">
                            {sale.paymentMethod || '—'}
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 whitespace-nowrap text-xs sm:text-sm capitalize">
                            {sale.saleChannel === 'mercado_libre' ? 'Mercado Libre' : 
                             sale.saleChannel === 'redes_sociales' ? 'Redes Sociales' : 
                             sale.saleChannel || 'local'}
                          </td>
                          <td className="px-3 py-2 sm:px-6 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-right font-semibold text-gray-600 dark:text-dark-textSecondary">
                            {formatCurrency(sale.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 sm:mt-6 p-3 sm:p-4 bg-gray-50 dark:bg-dark-surface rounded-lg flex justify-between items-center">
                  <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textSecondary">Total de ingresos</p>
                  <p className="text-lg sm:text-xl font-bold text-gray-600 dark:text-dark-textSecondary">
                    {formatCurrency(salesDetail.summary.totalVentas)}
                  </p>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center h-64 text-gray-500 dark:text-dark-textSecondary">
                <svg className="w-12 h-12 sm:w-16 sm:h-16 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <p className="text-base sm:text-lg">No hay ventas registradas en este período</p>
              </div>
            )}
          </div>

          <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-gray-200 dark:border-dark-border flex justify-end">
            <button 
              onClick={handleSalesModalClose}
              className="btn btn-secondary btn-md w-full sm:w-auto"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    )}
    </>
 );
};

export default Reports;
