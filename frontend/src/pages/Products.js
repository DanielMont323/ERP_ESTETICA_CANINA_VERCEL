import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { productsAPI, productCategoriesAPI, suppliersAPI } from '../services/api';
import toast from 'react-hot-toast';
import { alDobleClic, TITULO_DOBLE_CLIC } from '../helpers/dobleClic';
import { SkeletonTable } from '../components/Skeleton';
import ConfirmModal from '../components/ConfirmModal';
import Pagination from '../components/Pagination';
import Autocomplete from '../components/Autocomplete';
import { useAuth } from '../contexts/AuthContext';
import { hoyTepicISO } from '../helpers/dateUtils';
import { useKeyboardFormNavigation } from '../hooks/useKeyboardFormNavigation';
import { useEscapeKey } from '../hooks/useEscapeKey';
import {
  Plus,
  Search,
  Edit,
  Trash2,
  Package,
  AlertTriangle,
  EyeOff,
  RotateCcw,
  ClipboardCheck
} from 'lucide-react';

const Products = () => {
  const { user } = useAuth();
  const userRole = user?.role || 'user';
  const navigate = useNavigate();
  const location = useLocation();
  // Al volver de Ajustes de inventario: { ajustado: id del producto, vista: búsqueda, filtros y página que tenía }
  const [vuelta, setVuelta] = useState(() => (location.state?.ajustado ? location.state : null));
  const vistaInicial = vuelta?.vista || {};
  // Abre Ajustes de inventario con este producto ya seleccionado (solo administradores).
  // Se lleva cómo estaba la lista para regresar igual después de guardar.
  const irAjuste = (product) => navigate(`/inventory-adjustments?producto=${product._id}`, {
    state: { vista: { searchTerm, filter, proveedorFiltro, showInactive, page: pagination.page, limit: pagination.limit } }
  });
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(vistaInicial.searchTerm || '');
  const [showInactive, setShowInactive] = useState(!!vistaInicial.showInactive);
  const [showDeleted, setShowDeleted] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteProductId, setDeleteProductId] = useState(null);
  const [editingProduct, setEditingProduct] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    category: '',
    supplier: '',
    cost: '',
    price: '',
    stock: '',
    minStock: '0',
    idealStock: '',
    sku: '',
    discountPercentage: '0',
    expirationDate: '',
    isPerishable: false
  });
  const [filter, setFilter] = useState(vistaInicial.filter || 'all');
  const [proveedorFiltro, setProveedorFiltro] = useState(vistaInicial.proveedorFiltro || ''); // '' = todos los proveedores
  const [pagination, setPagination] = useState({
    page: vistaInicial.page || 1,
    limit: vistaInicial.limit || 50,
    total: 0,
    pages: 0
  });
  // Producto recién ajustado: se marca en la lista hasta que se cambie la búsqueda, un filtro o la página
  const mismaVista = !!vuelta && !showDeleted && searchTerm === (vistaInicial.searchTerm || '')
    && filter === (vistaInicial.filter || 'all') && proveedorFiltro === (vistaInicial.proveedorFiltro || '')
    && showInactive === !!vistaInicial.showInactive;
  const ajustadoId = mismaVista ? vuelta.ajustado : null;
  const [ajustado, setAjustado] = useState(null);
  const yaSeMostro = useRef(false);
  const nameInputRef = useRef(null);
  const formRef = useRef(null);

  useEffect(() => {
    fetchProducts();
  }, [pagination.page, pagination.limit]);

  useEffect(() => {
    fetchCategories();
  }, []);

  useEffect(() => {
    fetchSuppliers();
  }, []);

  useEffect(() => {
    if (showInactive !== undefined || showDeleted !== undefined) {
      fetchProducts();
    }
  }, [showInactive, showDeleted]);

  useEffect(() => {
    const debounceTimer = setTimeout(() => {
      fetchProducts();
    }, 300);
    return () => clearTimeout(debounceTimer);
  }, [searchTerm, filter, proveedorFiltro]);

  // El aviso de Ajustes ya se leyó: se quita para que al recargar la página no se repita
  useEffect(() => {
    if (location.state?.ajustado) navigate('/products', { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Datos al día del producto ajustado, por si con el stock nuevo ya no cumple el filtro (ej. Agotados)
  useEffect(() => {
    if (!ajustadoId) { setAjustado(null); return undefined; }
    let vigente = true;
    productsAPI.getById(ajustadoId)
      .then(r => { if (vigente) setAjustado(r.data.data); })
      .catch(() => { if (vigente) setAjustado(null); });
    return () => { vigente = false; };
  }, [ajustadoId, products]);

  // Lleva la pantalla al producto ajustado, una sola vez
  useEffect(() => {
    if (!ajustadoId || yaSeMostro.current || loading) return;
    const fila = [...document.querySelectorAll(`[data-producto="${ajustadoId}"]`)].find(el => el.offsetParent !== null);
    if (!fila) return;
    yaSeMostro.current = true;
    fila.scrollIntoView({ block: 'center' });
  }, [ajustadoId, ajustado, products, loading]);

  // Listener para evento personalizado de F2 contextual (nuevo producto)
  useEffect(() => {
    const handleOpenNewProduct = () => {
      setEditingProduct(null);
      setFormData({
        name: '',
        category: '',
        supplier: '',
        cost: '',
        price: '',
        stock: '',
        minStock: '0',
        idealStock: '',
        sku: '',
        discountPercentage: '0',
        expirationDate: '',
        isPerishable: false
      });
      setShowModal(true);
      // Colocar foco en el campo nombre después de que el modal se abra
      setTimeout(() => {
        nameInputRef.current?.focus();
      }, 100);
    };

    window.addEventListener('openNewProduct', handleOpenNewProduct);
    return () => window.removeEventListener('openNewProduct', handleOpenNewProduct);
  }, []);

  // Navegación por teclado en formulario
  useKeyboardFormNavigation(formRef, showModal);

  // Manejo de ESC para cerrar modal
  useEscapeKey(() => setShowModal(false), showModal);

  const fetchProducts = async () => {
    try {
      if (showDeleted && userRole === 'admin') {
        const response = await productsAPI.getArchived();
        setProducts(response.data.data);
      } else {
        const params = {
          page: pagination.page,
          limit: pagination.limit
        };
        if (showInactive && userRole === 'admin') {
          params.active = 'false';
        }
        if (searchTerm) {
          params.search = searchTerm;
        }
        if (proveedorFiltro) {
          params.supplier = proveedorFiltro;
        }
        if (filter === 'low-stock') {
          params.lowStock = 'true';
        }
        if (filter === 'out-of-stock') {
          params.active = 'true'; // Solo activos
          // Backend no tiene filtro específico para out-of-stock, filtraremos en frontend
        }
        const response = await productsAPI.getAll(params);
        setProducts(response.data.data);
        const pag = response.data.pagination || pagination;
        // Si la página que se tenía abierta ya no existe (el ajuste sacó al último producto del filtro), va a la última
        setPagination(vuelta && pag.pages > 0 && pag.page > pag.pages ? { ...pag, page: pag.pages } : pag);
      }
    } catch (error) {
      toast.error('Error al cargar productos');
    } finally {
      setLoading(false);
    }
  };

  const fetchCategories = async () => {
    try {
      const response = await productCategoriesAPI.getAll({ active: true });
      setCategories(response.data.data);
    } catch (error) {
      console.error('Error al cargar categorías:', error);
    }
  };

  // Fetch categories for autocomplete
  const fetchCategoriesForAutocomplete = async (searchQuery) => {
    try {
      const response = await productCategoriesAPI.getAll({ search: searchQuery, limit: 1000 });
      return response.data.data;
    } catch (error) {
      console.error('Error al buscar categorías:', error);
      return [];
    }
  };

  // Fetch suppliers for autocomplete
  const fetchSuppliersForAutocomplete = async (searchQuery) => {
    try {
      const response = await suppliersAPI.getAll({ search: searchQuery, limit: 1000 });
      return response.data.data;
    } catch (error) {
      console.error('Error al buscar proveedores:', error);
      return [];
    }
  };

  const fetchSuppliers = async () => {
    try {
      const response = await suppliersAPI.getAll({ limit: 1000 });
      setSuppliers(response.data.data);
    } catch (error) {
      console.error('Error al cargar proveedores:', error);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    // Validar SKU obligatorio
    if (!formData.sku || formData.sku.trim() === '') {
      toast.error('El SKU es obligatorio');
      return;
    }
    
    try {
      const data = {
        ...formData,
        cost: parseFloat(formData.cost),
        price: parseFloat(formData.price),
        stock: parseInt(formData.stock),
        minStock: parseInt(formData.minStock),
        idealStock: formData.idealStock ? parseInt(formData.idealStock) : null,
        discountPercentage: parseFloat(formData.discountPercentage) || 0,
        expirationDate: formData.expirationDate ? new Date(formData.expirationDate) : null
      };

      if (editingProduct) {
        await productsAPI.update(editingProduct._id, data);
        toast.success('Producto actualizado correctamente');
      } else {
        await productsAPI.create(data);
        toast.success('Producto creado correctamente');
      }

      setShowModal(false);
      setEditingProduct(null);
      resetForm();
      fetchProducts();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al guardar producto');
    }
  };

  const handleEdit = async (product) => {
    setEditingProduct(product);
    
    // Si el producto tiene un proveedor que no está en la lista local, cargarlo
    const supplierId = product.supplier?._id || product.supplier;
    if (supplierId && !suppliers.find(s => s._id === supplierId)) {
      try {
        const response = await suppliersAPI.getById(supplierId);
        setSuppliers(prev => [...prev, response.data.data]);
      } catch (error) {
        console.error('Error al cargar proveedor del producto:', error);
      }
    }
    
    setFormData({
      name: product.name,
      category: product.category?._id || product.category,
      supplier: supplierId || '',
      cost: product.cost.toString(),
      price: product.price.toString(),
      stock: product.stock.toString(),
      minStock: product.minStock.toString(),
      idealStock: product.idealStock ? product.idealStock.toString() : '',
      sku: product.sku || '',
      discountPercentage: (product.discountPercentage || 0).toString(),
      expirationDate: product.expirationDate ? new Date(product.expirationDate).toISOString().split('T')[0] : '',
      isPerishable: product.isPerishable || false
    });
    setShowModal(true);
  };

  const handleDelete = async (id) => {
    setDeleteProductId(id);
    setShowDeleteModal(true);
  };

  const getProductToDelete = () => {
    return products.find(p => p._id === deleteProductId);
  };

  const confirmDelete = async () => {
    try {
      const response = await productsAPI.delete(deleteProductId);
      if (response.data.action === 'archived') {
        toast.success('Producto archivado correctamente');
      } else {
        toast.success('Producto eliminado definitivamente');
      }
      fetchProducts();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al eliminar producto');
    }
  };

  const handleRestore = async (id) => {
    try {
      await productsAPI.restore(id);
      toast.success('Producto restaurado correctamente');
      fetchProducts();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al restaurar producto');
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      category: '',
      supplier: '',
      cost: '',
      price: '',
      stock: '',
      minStock: '0',
      idealStock: '',
      sku: '',
      discountPercentage: '0',
      expirationDate: '',
      isPerishable: false
    });
  };

  const productosDelFiltro = products.filter(product => {
    const matchesActive = showInactive && userRole === 'admin' ? true : product.isActive;
    const matchesOutOfStock = filter === 'out-of-stock' ? product.stock === 0 : true;
    return matchesActive && matchesOutOfStock;
  });
  // Si el producto ajustado ya no entra en el filtro, se muestra hasta arriba para que no "desaparezca"
  const filteredProducts = ajustadoId && ajustado && !productosDelFiltro.some(p => p._id === ajustadoId)
    ? [ajustado, ...productosDelFiltro]
    : productosDelFiltro;

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN'
    }).format(amount);
  };

  const getStockStatus = (product) => {
    if (product.stock === 0) return { color: 'danger', text: 'Agotado' };
    if (product.stock <= product.minStock) return { color: 'warning', text: 'Bajo stock' };
    return { color: 'success', text: 'Disponible' };
  };

  const getExpirationStatus = (product) => {
    if (!product.expirationDate) return { color: 'gray', text: 'Sin fecha' };
    
    const today = new Date();
    const todayGMT7 = new Date(today.toLocaleString('en-US', { timeZone: 'America/Mazatlan' }));
    const expirationDate = new Date(product.expirationDate);
    const daysUntilExpiration = Math.ceil((expirationDate - todayGMT7) / (1000 * 60 * 60 * 24));
    
    if (daysUntilExpiration < 0) return { color: 'danger', text: 'Caducado' };
    if (daysUntilExpiration <= 30) return { color: 'warning', text: `Próximo (${daysUntilExpiration}d)` };
    return { color: 'success', text: 'Vigente' };
  };

  // Un solo estado por producto, el más importante (antes había dos columnas: Caducidad y Estado).
  // Orden: inactivo → agotado → caducado → caduca pronto → bajo el mínimo → disponible.
  const getEstadoProducto = (product) => {
    const fechaCad = product.expirationDate
      ? new Date(product.expirationDate).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
      : null;
    if (product.isActive === false) return { color: 'gray', texto: 'Inactivo' };
    if (product.stock === 0) return { color: 'danger', texto: 'Agotado' };
    if (product.expirationDate) {
      const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Mazatlan' }));
      const dias = Math.ceil((new Date(product.expirationDate) - hoy) / 86400000);
      if (dias < 0) return { color: 'danger', texto: 'Caducado', detalle: `desde ${fechaCad}` };
      if (dias <= 30) return { color: 'warning', texto: dias === 0 ? 'Caduca hoy' : `Caduca en ${dias} ${dias === 1 ? 'día' : 'días'}`, detalle: fechaCad };
    }
    if (product.stock <= product.minStock) return { color: 'warning', texto: 'Bajo stock', detalle: fechaCad ? `caduca ${fechaCad}` : null };
    return { color: 'success', texto: 'Disponible', detalle: fechaCad ? `caduca ${fechaCad}` : null };
  };

  // Barra de stock: llena respecto al stock ideal (o al doble del mínimo); color según el mínimo
  const getStockVisual = (product) => {
    const referencia = product.idealStock > 0 ? product.idealStock : (product.minStock > 0 ? product.minStock * 2 : Math.max(product.stock, 1));
    const porcentaje = Math.max(0, Math.min(100, Math.round((product.stock / referencia) * 100)));
    if (product.stock === 0) return { porcentaje: 0, barra: 'bg-danger-500', texto: 'text-danger-600' };
    if (product.stock <= product.minStock) return { porcentaje, barra: 'bg-warning-500', texto: 'text-warning-600' };
    return { porcentaje, barra: 'bg-success-500', texto: 'text-gray-900 dark:text-dark-text' };
  };

  if (loading) {
    return <SkeletonTable rows={5} columns={8} />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-dark-text">Productos</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-dark-textSecondary">
            Gestiona tu inventario de productos
          </p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="btn btn-primary btn-md"
        >
          <Plus className="h-4 w-4 mr-2" />
          Nuevo Producto
        </button>
      </div>

      {/* Filters */}
      <div className="card">
        <div className="card-body">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="flex-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400 dark:text-dark-textSecondary" />
                <input
                  type="text"
                  placeholder="Buscar productos..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Delete') {
                      setSearchTerm('');
                    }
                  }}
                  className="form-input pl-10"
                />
              </div>
            </div>
            <div className="sm:w-56">
              <select
                value={proveedorFiltro}
                onChange={(e) => { setProveedorFiltro(e.target.value); setPagination(p => ({ ...p, page: 1 })); }}
                className={`form-input ${proveedorFiltro ? 'ring-1 ring-brand-burgundy' : ''}`}
                aria-label="Filtrar por proveedor"
                title="Productos de ese proveedor: su proveedor principal, su catálogo o lo que se le ha comprado"
              >
                <option value="">Todos los proveedores</option>
                {[...suppliers].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es')).map(s => (
                  <option key={s._id} value={s._id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2 sm:gap-2">
              <button
                onClick={() => setFilter('all')}
                className={`btn btn-sm flex-1 sm:flex-none ${filter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
              >
                Todos
              </button>
              <button
                onClick={() => setFilter('low-stock')}
                className={`btn btn-sm flex-1 sm:flex-none ${filter === 'low-stock' ? 'btn-warning' : 'btn-secondary'}`}
              >
                <AlertTriangle className="h-4 w-4 mr-1" />
                Bajo Stock
              </button>
              <button
                onClick={() => setFilter('out-of-stock')}
                className={`btn btn-sm flex-1 sm:flex-none ${filter === 'out-of-stock' ? 'btn-danger' : 'btn-secondary'}`}
              >
                Agotados
              </button>
              {userRole === 'admin' && (
                <button
                  onClick={() => setShowInactive(!showInactive)}
                  className={`btn btn-sm flex-1 sm:flex-none ${showInactive ? 'btn-info' : 'btn-secondary'}`}
                >
                  <EyeOff className="h-4 w-4 mr-1" />
                  {showInactive ? 'Ocultar Inactivos' : 'Mostrar Inactivos'}
                </button>
              )}
              {userRole === 'admin' && (
                <button
                  onClick={() => setShowDeleted(!showDeleted)}
                  className={`btn btn-sm ${showDeleted ? 'btn-danger' : 'btn-secondary'} flex-1 sm:flex-none`}
                >
                  <Trash2 className="h-4 w-4 mr-1" />
                  {showDeleted ? 'Ocultar Eliminados' : 'Mostrar Eliminados'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Products Table */}
<div className="card hover:shadow-md transition-shadow duration-200 flex flex-col max-h-[calc(100vh-320px)]">
  {/* Desktop Table - Hidden on Mobile */}
  <div className="hidden md:block table-container flex-1 overflow-auto">
    <table className="table table-fixed w-full">
      <thead className="sticky top-0 bg-gray-50 dark:bg-dark-surface z-10">
        <tr>
          <th className="w-[28%]">Producto</th>
          <th className="w-[15%]">Categoría</th>
          <th className="w-[15%]">Stock</th>
          <th className="w-[15%] text-right">Precio</th>
          <th className="w-[16%]">Estado</th>
          <th className="w-[11%] text-right"><span className="sr-only">Acciones</span></th>
        </tr>
      </thead>
      <tbody>
              {filteredProducts.map((product) => {
                const estado = getEstadoProducto(product);
                const stock = getStockVisual(product);
                const precioFinal = product.discountPercentage > 0
                  ? product.price * (1 - product.discountPercentage / 100)
                  : product.price;
                const margen = product.margin !== null && product.margin !== undefined ? parseFloat(product.margin) : null;
                return (
                  <tr key={product._id} data-producto={product._id} className={`table-row-divider cursor-pointer ${product._id === ajustadoId ? 'bg-yellow-50 dark:bg-dark-surface ring-2 ring-inset ring-brand-burgundy' : ''}`} onDoubleClick={alDobleClic(() => { if (!showDeleted) handleEdit(product); })} title={showDeleted ? undefined : TITULO_DOBLE_CLIC}>
                    <td>
                      <p className="font-medium text-gray-900 dark:text-dark-text line-clamp-2" title={product.name}>{product.name}</p>
                      {product._id === ajustadoId && <span className="badge badge-success">Recién ajustado</span>}
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary truncate" title={`${product.sku || 'Sin SKU'} · ${product.supplier?.name || 'Sin proveedor'}`}>
                        {product.sku || 'Sin SKU'} · {product.supplier?.name || 'Sin proveedor'}
                      </p>
                    </td>
                    <td className="text-gray-600 dark:text-dark-textSecondary">
                      <span className="line-clamp-2">{product.category?.name || 'Sin categoría'}</span>
                    </td>
                    <td>
                      <p>
                        <span className={`font-medium ${stock.texto}`}>{product.stock}</span>
                        <span className="text-xs text-gray-500 dark:text-dark-textSecondary"> / mín {product.minStock}</span>
                      </p>
                      <div className="mt-1.5 h-1 w-full max-w-[7rem] rounded-full bg-gray-100 dark:bg-dark-surface" aria-hidden="true">
                        <div className={`h-1 rounded-full ${stock.barra}`} style={{ width: `${stock.porcentaje}%` }} />
                      </div>
                    </td>
                    <td className="text-right">
                      <p>
                        {product.discountPercentage > 0 && (
                          <span className="text-xs text-gray-400 dark:text-dark-textSecondary line-through mr-1">{formatCurrency(product.price)}</span>
                        )}
                        <span className="font-semibold text-gray-900 dark:text-dark-text">{formatCurrency(precioFinal)}</span>
                      </p>
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                        costo {formatCurrency(product.cost)}
                        {margen !== null && !isNaN(margen) && (
                          <span className={margen > 30 ? 'text-success-600' : margen > 15 ? 'text-warning-600' : 'text-danger-600'}> · {Math.round(margen)}%</span>
                        )}
                      </p>
                    </td>
                    <td>
                      <span className={`badge badge-${estado.color}`}>{estado.texto}</span>
                      {estado.detalle && (
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-1">{estado.detalle}</p>
                      )}
                    </td>
                    <td className="text-right">
                      <div className="table-actions">
                        {showDeleted ? (
                          <button
                            onClick={() => handleRestore(product._id)}
                            className="p-1.5 rounded-md text-success-600 hover:bg-success-50"
                            title="Restaurar producto"
                            aria-label="Restaurar producto"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        ) : (
                          <>
                            <button
                              onClick={() => handleEdit(product)}
                              className="p-1.5 rounded-md text-gray-500 hover:text-brand-burgundy hover:bg-gray-100 dark:hover:bg-dark-hover"
                              title="Editar"
                              aria-label="Editar producto"
                            >
                              <Edit className="h-4 w-4" />
                            </button>
                            {userRole === 'admin' && (
                              <button
                                onClick={() => irAjuste(product)}
                                className="p-1.5 rounded-md text-gray-500 hover:text-brand-burgundy hover:bg-gray-100 dark:hover:bg-dark-hover"
                                title="Ajuste de inventario"
                                aria-label="Ajuste de inventario"
                              >
                                <ClipboardCheck className="h-4 w-4" />
                              </button>
                            )}
                            {userRole === 'admin' && (
                              <button
                                onClick={() => handleDelete(product._id)}
                                className="p-1.5 rounded-md text-gray-500 hover:text-danger-600 hover:bg-danger-50"
                                title="Eliminar"
                                aria-label="Eliminar producto"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          
          {filteredProducts.length === 0 && (
            <div className="text-center py-8">
              <Package className="h-12 w-12 text-gray-400 dark:text-dark-textSecondary mx-auto mb-4" />
              <p className="text-gray-500 dark:text-dark-textSecondary">No se encontraron productos</p>
            </div>
          )}
        </div>

        {/* Mobile Cards View */}
        <div className="md:hidden space-y-4 p-4 overflow-auto">
          {filteredProducts.map((product, index) => {
            const stockStatus = getStockStatus(product);
            const expirationStatus = getExpirationStatus(product);
            return (
              <div key={product._id} data-producto={product._id} className={`card ${product._id === ajustadoId ? 'ring-2 ring-brand-burgundy' : ''}`}>
                <div className="card-body">
                  {/* Primary Info - Product Name */}
                  <div className="mb-4">
                    <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Producto</p>
                    <p className="text-lg font-semibold text-gray-900 dark:text-dark-text">
                      {product.name}
                    </p>
                    <p className="text-sm text-gray-500 dark:text-dark-textSecondary">SKU: {product.sku}</p>
                    {product._id === ajustadoId && <span className="badge badge-success mt-1">Recién ajustado</span>}
                  </div>

                  {/* Secondary Info - Category and Stock */}
                  <div className="flex items-center justify-between mb-4 pb-4 border-b border-gray-200 dark:border-dark-border">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Categoría</p>
                      <p className="text-sm font-medium text-gray-700 dark:text-dark-text">
                        {product.category?.name || 'Sin categoría'}
                      </p>
                    </div>
                    <span className={`badge badge-${stockStatus.color}`}>
                      {stockStatus.text}
                    </span>
                  </div>

                  {/* Financial Info - Price and Stock */}
                  <div className="flex items-center justify-between mb-4 pb-4 border-b border-gray-200 dark:border-dark-border">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Precio</p>
                      {product.discountPercentage > 0 ? (
                        <div>
                          <span className="text-gray-400 dark:text-dark-textSecondary line-through text-sm">{formatCurrency(product.price)}</span>
                          <p className="text-xl font-bold text-success-600">{formatCurrency(product.price * (1 - product.discountPercentage / 100))}</p>
                        </div>
                      ) : (
                        <p className="text-xl font-bold text-brand-burgundy">{formatCurrency(product.price)}</p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Stock</p>
                      <p className="text-lg font-semibold text-gray-700 dark:text-dark-text">{product.stock}</p>
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary">Mín: {product.minStock}</p>
                    </div>
                  </div>

                  {/* Additional Info - Margin and Expiration */}
                  <div className="flex items-center justify-between mb-4 pb-4 border-b border-gray-200 dark:border-dark-border">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary uppercase tracking-wide mb-1">Margen</p>
                      <p className={`font-medium ${
                        product.margin && parseFloat(product.margin) > 30 ? 'text-success-600' : 
                        product.margin && parseFloat(product.margin) > 15 ? 'text-warning-600' : 
                        product.margin && parseFloat(product.margin) <= 15 ? 'text-danger-600' : 'text-gray-400'
                      }`}>
                        {product.margin !== null && product.margin !== undefined ? `${product.margin}%` : '—'}
                      </p>
                    </div>
                    <span className={`badge badge-${expirationStatus.color}`}>
                      {expirationStatus.text}
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="flex gap-3">
                    {showDeleted ? (
                      <button
                        onClick={() => handleRestore(product._id)}
                        className="flex-1 btn btn-success btn-md"
                      >
                        ♻️ Restaurar
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => handleEdit(product)}
                          className="flex-1 btn btn-primary btn-md"
                        >
                          <Edit className="h-4 w-4 mr-2" />
                          Editar
                        </button>
                        {userRole === 'admin' && (
                          <button
                            onClick={() => irAjuste(product)}
                            className="flex-1 btn btn-secondary btn-md"
                          >
                            <ClipboardCheck className="h-4 w-4 mr-2" />
                            Ajuste
                          </button>
                        )}
                        {userRole === 'admin' && (
                          <button
                            onClick={() => handleDelete(product._id)}
                            className="flex-1 btn btn-danger btn-md"
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Eliminar
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          
          {filteredProducts.length === 0 && (
            <div className="text-center py-8">
              <Package className="h-12 w-12 text-gray-400 dark:text-dark-textSecondary mx-auto mb-4" />
              <p className="text-gray-500 dark:text-dark-textSecondary">No se encontraron productos</p>
            </div>
          )}
        </div>
        
        {!showDeleted && (
          <div className="border-t border-gray-200 dark:border-dark-border p-4 bg-gray-50 dark:bg-dark-surface">
            <Pagination
              pagination={pagination}
              onPageChange={(page) => { setVuelta(null); setPagination({ ...pagination, page }); }}
              onLimitChange={(limit) => { setVuelta(null); setPagination({ ...pagination, limit, page: 1 }); }}
            />
          </div>
        )}
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="modal-overlay" onClick={() => setShowModal(false)} />
          
          <div className="relative modal-content max-w-3xl w-full animate-slide-up max-h-[90vh] flex flex-col">
            {/* Header Sticky */}
            <div className="sticky top-0 bg-white dark:bg-dark-card z-10 p-6 border-b border-gray-200 dark:border-dark-border rounded-t-xl">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-dark-text">
                {editingProduct ? 'Editar Producto' : 'Nuevo Producto'}
              </h3>
            </div>
            
            {/* Contenido Scrolleable */}
            <div className="flex-1 overflow-y-auto p-6">
              <form ref={formRef} onSubmit={handleSubmit}>
                {/* Sección: Información del Producto */}
                <div className="mb-6">
                  <h4 className="text-sm font-semibold text-gray-700 dark:text-dark-textSecondary mb-4 pb-2 border-b border-gray-200 dark:border-dark-border">
                    Información del Producto
                  </h4>
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="md:col-span-2">
                        <label className="form-label">Nombre del producto</label>
                        <input
                          ref={nameInputRef}
                          type="text"
                          required
                          value={formData.name}
                          onChange={(e) => setFormData({...formData, name: e.target.value})}
                          className="form-input"
                        />
                      </div>
                      
                      <div style={{ position: 'relative', zIndex: 100 }}>
                        <label className="form-label">Categoría</label>
                        <Autocomplete
                          placeholder="Buscar categoría..."
                          localOptions={categories}
                          displayValue={(item) => item.name}
                          getOptionValue={(item) => item._id}
                          value={categories.find(c => c._id === formData.category) || null}
                          onChange={(value) => setFormData({...formData, category: value})}
                          minLength={1}
                        />
                      </div>
                      
                      <div style={{ position: 'relative', zIndex: 100 }}>
                        <label className="form-label">Proveedor</label>
                        <Autocomplete
                          placeholder="Buscar proveedor..."
                          fetchOptions={fetchSuppliersForAutocomplete}
                          displayValue={(item) => item.name}
                          getOptionValue={(item) => item._id}
                          value={suppliers.find(s => s._id === formData.supplier) || null}
                          onChange={(value) => setFormData({...formData, supplier: value})}
                          minLength={1}
                        />
                      </div>
                      
                      <div>
                        <label className="form-label">SKU</label>
                        <input
                          type="text"
                          value={formData.sku}
                          onChange={(e) => setFormData({...formData, sku: e.target.value})}
                          className="form-input"
                          placeholder="Se generará automáticamente si se deja vacío"
                        />
                      </div>
                      
                      <div>
                        <label className="form-label">Descuento (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={formData.discountPercentage}
                          onChange={(e) => setFormData({...formData, discountPercentage: e.target.value})}
                          className="form-input"
                          placeholder="0 para sin descuento"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Sección: Precios e Inventario */}
                <div className="mb-6">
                  <h4 className="text-sm font-semibold text-gray-700 dark:text-dark-textSecondary mb-4 pb-2 border-b border-gray-200 dark:border-dark-border">
                    Precios e Inventario
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    <div>
                      <label className="form-label">Costo</label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={formData.cost}
                        onChange={(e) => setFormData({...formData, cost: e.target.value})}
                        className="form-input"
                      />
                    </div>
                    
                    <div>
                      <label className="form-label">Precio</label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={formData.price}
                        onChange={(e) => setFormData({...formData, price: e.target.value})}
                        className="form-input"
                      />
                    </div>
                    
                    <div>
                      <label className="form-label">Stock inicial</label>
                      <input
                        type="number"
                        required
                        min="0"
                        value={formData.stock}
                        onChange={(e) => setFormData({...formData, stock: e.target.value})}
                        className="form-input"
                      />
                    </div>
                    
                    <div>
                      <label className="form-label">Stock mínimo</label>
                      <input
                        type="number"
                        required
                        min="0"
                        value={formData.minStock}
                        onChange={(e) => setFormData({...formData, minStock: e.target.value})}
                        className="form-input"
                      />
                    </div>
                    
                    <div className="md:col-span-2">
                      <label className="form-label">Stock ideal</label>
                      <input
                        type="number"
                        min="0"
                        value={formData.idealStock}
                        onChange={(e) => setFormData({...formData, idealStock: e.target.value})}
                        className="form-input"
                        placeholder="Opcional"
                      />
                    </div>
                  </div>
                </div>

                {/* Sección: Caducidad */}
                <div>
                  <h4 className="text-sm font-semibold text-gray-700 dark:text-dark-textSecondary mb-4 pb-2 border-b border-gray-200 dark:border-dark-border">
                    Caducidad
                  </h4>
                  <div className="space-y-4">
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="isPerishable"
                        checked={formData.isPerishable}
                        onChange={(e) => {
                          const isPerishable = e.target.checked;
                          setFormData({...formData, isPerishable});
                          // Si se marca como perecedero y no hay fecha, establecer +120 días
                          if (isPerishable && !formData.expirationDate && !editingProduct) {
                            // Hoy en Tepic + 120 días (antes partía del día UTC y podía adelantarse uno)
                            const futureDate = new Date(`${hoyTepicISO()}T12:00:00Z`);
                            futureDate.setUTCDate(futureDate.getUTCDate() + 120);
                            setFormData(prev => ({
                              ...prev,
                              isPerishable: true,
                              expirationDate: futureDate.toISOString().split('T')[0]
                            }));
                          }
                          // Si se desmarca como perecedero, limpiar fecha
                          if (!isPerishable && !editingProduct) {
                            setFormData(prev => ({
                              ...prev,
                              isPerishable: false,
                              expirationDate: ''
                            }));
                          }
                        }}
                        className="h-4 w-4 text-brand-burgundy focus:ring-brand-burgundy border-gray-300 rounded"
                      />
                      <label htmlFor="isPerishable" className="text-sm text-gray-700 dark:text-dark-textSecondary">
                        Producto perecedero
                      </label>
                    </div>
                    <div>
                      <label className="form-label">Fecha de caducidad</label>
                      <input
                        type="date"
                        value={formData.expirationDate}
                        onChange={(e) => setFormData({...formData, expirationDate: e.target.value})}
                        disabled={!formData.isPerishable}
                        className={`form-input ${!formData.isPerishable ? 'bg-gray-100' : ''}`}
                      />
                      <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-1">
                        {formData.isPerishable 
                          ? 'El producto perecedero tiene fecha de caducidad automática de 120 días (modificable)'
                          : 'Marque como perecedero para establecer fecha de caducidad'
                        }
                      </p>
                    </div>
                  </div>
                </div>
              </form>
            </div>
            
            {/* Footer Sticky */}
            <div className="sticky bottom-0 bg-white dark:bg-dark-card p-6 border-t border-gray-200 dark:border-dark-border rounded-b-xl">
              <div className="flex justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn btn-secondary btn-md"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  onClick={(e) => {
                    e.preventDefault();
                    formRef.current?.requestSubmit();
                  }}
                  className="btn btn-primary btn-md"
                >
                  {editingProduct ? 'Actualizar' : 'Crear'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeleteModal}
        onClose={() => {
          setShowDeleteModal(false);
          setDeleteProductId(null);
        }}
        onConfirm={confirmDelete}
        title="Eliminar producto"
        message={
          <div>
            <p className="mb-2">¿Estás seguro de que deseas eliminar este producto?</p>
            {getProductToDelete() && (
              <div className="mt-4 p-3 bg-gray-50 dark:bg-dark-surface rounded text-sm">
                <p><strong>Nombre:</strong> {getProductToDelete().name}</p>
                <p><strong>SKU:</strong> {getProductToDelete().sku}</p>
              </div>
            )}
            <p className="mt-3 text-sm text-gray-600 dark:text-dark-textSecondary">
              Si el producto tiene historial de operaciones, será archivado en lugar de eliminarse definitivamente.
            </p>
          </div>
        }
        confirmText="Eliminar"
        type="danger"
      />
    </div>
  );
};

export default Products;
