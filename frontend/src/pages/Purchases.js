import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useKeyboardFormNavigation } from '../hooks/useKeyboardFormNavigation';
import { purchasesAPI, suppliersAPI, productsAPI, supplierProductsAPI } from '../services/api';
import { etiqueta } from '../helpers/etiquetas';
import toast from 'react-hot-toast';
import { alDobleClic } from '../helpers/dobleClic';
import { SkeletonTable } from '../components/Skeleton';
import Pagination from '../components/Pagination';
import Autocomplete from '../components/Autocomplete';
import { useAuth } from '../contexts/AuthContext';
import { formatCalendarDate, hoyTepicISO } from '../helpers/dateUtils';
import {
  Search,
  Plus,
  X,
  TrendingDown,
  Edit,
  PlusCircle,
  MinusCircle,
  ChevronDown,
  ChevronRight
} from 'lucide-react';

// Compra que se borró y se reconstruyó desde su recordatorio de pago: no tiene productos.
const CompraRecuperadaAviso = ({ purchase }) => (
  <div
    className="text-xs text-yellow-800 dark:text-yellow-300"
    title={purchase.recuperada?.nota || 'Compra recuperada sin productos'}
  >
    <span className="inline-block px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-800 font-medium mb-1">Recuperada</span>
    <span className="block">Sin productos. Monto por confirmar con la factura.</span>
  </div>
);

const Purchases = () => {
  const { user } = useAuth();
  const [purchases, setPurchases] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectedPurchase, setSelectedPurchase] = useState(null);
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    pages: 0
  });
  const [formData, setFormData] = useState({
    proveedor: '',
    type: 'contado',
    paymentMethod: 'efectivo',
    user: 'default_user',
    items: [],
    notes: '',
    invoice: '',
    receiptNumber: '',
    hasIVA: false,
    ivaRate: 0.16,
    date: ''
  });
  const [modificationIdempotencyKey, setModificationIdempotencyKey] = useState(null);
  const [currentItem, setCurrentItem] = useState({
    product: '',
    productName: '',
    quantity: 1,
    unitCost: 0,
    hasTax: false,
    taxRate: 0.16,
    costIncludesTax: false,
    expirationDate: '',
    precioPublico: null
  });
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [discountInfo, setDiscountInfo] = useState(null);
  const [selectedSupplierInfo, setSelectedSupplierInfo] = useState(null);
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [editingItemIndex, setEditingItemIndex] = useState(null);
  const productSearchInputRef = useRef(null);
  const formRef = useRef(null);

  // Función para generar una key única de idempotencia
  const generateIdempotencyKey = () => {
    return `mod-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  };

  // Función para reiniciar el formulario a valores iniciales
  const resetForm = () => {
    setFormData({
      proveedor: '',
      type: 'contado',
      paymentMethod: 'efectivo',
      user: 'default_user',
      items: [],
      notes: '',
      invoice: '',
      receiptNumber: '',
      hasIVA: false,
      ivaRate: 0.16,
      date: ''
    });
    setCurrentItem({
      product: '',
      productName: '',
      quantity: 1,
      unitCost: 0,
      hasTax: false,
      taxRate: 0.16,
      costIncludesTax: false,
      expirationDate: '',
      precioPublico: null
    });
    setSelectedProduct(null);
    setDiscountInfo(null);
    setSelectedSupplierInfo(null);
    setProductSearchQuery('');
    setSearchResults([]);
    setEditingItemIndex(null);
    setModificationIdempotencyKey(null);
  };

  // Listener para evento personalizado de F4 contextual (nueva compra)
  useEffect(() => {
    const handleOpenNewPurchase = () => {
      resetForm();
      setShowModal(true);
      setIsEditMode(false);
      setSelectedPurchase(null);
      // Colocar foco en el campo de búsqueda de producto después de que el modal se abra
      setTimeout(() => {
        productSearchInputRef.current?.focus();
      }, 100);
    };

    window.addEventListener('openNewPurchase', handleOpenNewPurchase);
    return () => window.removeEventListener('openNewPurchase', handleOpenNewPurchase);
  }, []);

  // Navegación por teclado en formulario
  useKeyboardFormNavigation(formRef, showModal);

  const fetchData = useCallback(async () => {
    try {
      const params = {
        page: pagination.page,
        limit: pagination.limit
      };
      if (selectedSupplier) params.proveedor = selectedSupplier;
      if (skuSearch) params.sku = skuSearch;
      if (searchTerm) params.search = searchTerm;
      const purchasesRes = await purchasesAPI.getAll(params);
      setPurchases(purchasesRes.data.data);
      setPagination(purchasesRes.data.pagination || pagination);
    } catch (error) {
      toast.error('Error al cargar datos');
    } finally {
      setLoading(false);
    }
  }, [selectedSupplier, skuSearch, searchTerm, pagination.page, pagination.limit]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    fetchSuppliers();
    fetchProducts();
  }, []);

  // Atajo ESC para cerrar modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && showModal) {
        setShowModal(false);
        setIsEditMode(false);
        setSelectedPurchase(null);
        resetForm();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showModal]);

  const fetchSuppliers = async () => {
    try {
      const suppliersRes = await suppliersAPI.getAll({ limit: 1000 });
      setSuppliers(suppliersRes.data.data);
    } catch (error) {
      console.error('Error al cargar proveedores:', error);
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

  // Fetch products for autocomplete
  const fetchProductsForAutocomplete = async (searchQuery) => {
    try {
      const response = await productsAPI.search(searchQuery);
      return response.data.data;
    } catch (error) {
      console.error('Error al buscar productos:', error);
      return [];
    }
  };

  const fetchProducts = async () => {
    try {
      const productsRes = await productsAPI.getAll();
      setProducts(productsRes.data.data);
    } catch (error) {
      console.error('Error al cargar productos:', error);
    }
  };

  // Búsqueda de productos con debounce
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (productSearchQuery.trim()) {
        try {
          const response = await productsAPI.search(productSearchQuery);
          setSearchResults(response.data.data);
        } catch (error) {
          console.error('Error searching products:', error);
          setSearchResults([]);
        }
      } else {
        setSearchResults([]);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [productSearchQuery]);

  // Manejo de ENTER para escaneo de SKU
  const handleProductSearchKeyDown = async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      
      if (!productSearchQuery.trim()) return;

      try {
        const response = await productsAPI.search(productSearchQuery);
        const results = response.data.data;

        if (results.length === 1) {
          // Producto único (escaneo): se agrega directo a la lista, sin presionar "Agregar"
          const product = results[0];
          await agregarEscaneado(product);

          setProductSearchQuery('');
          setSearchResults([]);
          
          // Mantener foco en el campo para escaneo continuo
          setTimeout(() => {
            productSearchInputRef.current?.focus();
          }, 100);
        } else if (results.length > 1) {
          // Múltiples resultados - mostrar en lista dropdown
          setSearchResults(results);
        } else {
          toast.error('Producto no encontrado');
          setProductSearchQuery('');
          setSearchResults([]);
        }
      } catch (error) {
        toast.error('Error al buscar producto');
        console.error('Error searching product:', error);
      }
    }
  };

  // Agregar un producto escaneado directo a la lista. Si ya está, suma una pieza.
  // Si no hay costo (ni del proveedor ni del producto), se carga en el formulario para capturarlo.
  const itemsRef = useRef([]);
  itemsRef.current = formData.items;
  const cargarEnFormulario = (item, index, product) => {
    setEditingItemIndex(index);
    setSelectedProduct(product || products.find(p => p._id === item.product) || { _id: item.product, name: item.productName });
    setCurrentItem({
      product: item.product,
      productName: item.productName,
      quantity: item.quantity,
      unitCost: item.unitCost,
      hasTax: !!item.hasTax,
      taxRate: item.taxRate ?? 0.16,
      costIncludesTax: !!item.costIncludesTax,
      expirationDate: item.expirationDate || '',
      precioPublico: item.precioPublico ?? null
    });
    setDiscountInfo(null);
  };

  const agregarEscaneado = async (product) => {
    // Si hay varios lotes del mismo producto, la pieza escaneada se suma al último (el más reciente)
    let idx = -1;
    itemsRef.current.forEach((it, i) => { if (it.product === product._id) idx = i; });
    if (idx !== -1) {
      const nueva = (Number(itemsRef.current[idx].quantity) || 0) + 1;
      const actualizado = { ...itemsRef.current[idx], quantity: nueva };
      itemsRef.current = itemsRef.current.map((it, i) => (i === idx ? actualizado : it));
      setFormData(prev => ({ ...prev, items: prev.items.map((it, i) => (i === idx ? { ...it, quantity: nueva } : it)) }));
      cargarEnFormulario(actualizado, idx, product);
      toast.success(`${product.name}: ${nueva} piezas`);
      return;
    }
    let unitCost = Number(product.cost) || 0;
    if (formData.proveedor) {
      try {
        const r = await supplierProductsAPI.getAll({ supplier: formData.proveedor, product: product._id, active: true });
        if (r.data.data.length > 0) unitCost = Number(r.data.data[0].baseCost) || unitCost;
      } catch (e) { /* se usa el costo del producto */ }
    }
    if (!(unitCost > 0)) {
      await handleProductChange(product._id);
      toast(`Captura el costo de "${product.name}" y presiona Agregar`, { icon: 'ℹ️' });
      return;
    }
    const nuevo = {
      product: product._id, productName: product.name, quantity: 1, unitCost,
      hasTax: false, taxRate: 0.16, costIncludesTax: false, expirationDate: '', precioPublico: product.price ?? null
    };
    const nuevoIndex = itemsRef.current.length;
    itemsRef.current = [...itemsRef.current, nuevo];
    setFormData(prev => ({ ...prev, items: [...prev.items, nuevo] }));
    cargarEnFormulario(nuevo, nuevoIndex, product);
    toast.success(`${product.name} agregado`);
  };

  const handleItemPriceChange = (index, valor) => {
    cambiarItem(index, { precioPublico: valor === '' ? null : valor });
  };

  const handleItemExpirationChange = (index, fecha) => {
    cambiarItem(index, { expirationDate: fecha });
  };

  // Mismo producto con otra caducidad: abre un renglón nuevo (otro lote) justo debajo.
  // Si el renglón tiene varias piezas, le pasa 1 al lote nuevo; si tiene 1, el lote nuevo suma 1 pieza.
  const agregarOtroLote = (index) => {
    const base = formData.items[index];
    if (!base) return;
    const qty = Number(base.quantity) || 0;
    const nuevo = { ...base, quantity: 1, expirationDate: '' };
    const items = [...formData.items];
    if (qty > 1) items[index] = { ...base, quantity: qty - 1 };
    items.splice(index + 1, 0, nuevo);
    setFormData(prev => ({ ...prev, items }));
    if (editingItemIndex !== null && editingItemIndex > index) setEditingItemIndex(editingItemIndex + 1);
    if (editingItemIndex === index && qty > 1) setCurrentItem(prev => ({ ...prev, quantity: qty - 1 }));
    toast.success(qty > 1
      ? `Otro lote de ${base.productName}: se pasó 1 pieza al renglón nuevo. Ajusta piezas y caducidad.`
      : `Otro lote de ${base.productName} con 1 pieza. Ajusta piezas y caducidad.`);
  };

  const handleAddItem = async () => {
    if (!currentItem.product || currentItem.quantity <= 0 || currentItem.unitCost <= 0) {
      toast.error('Completa todos los campos del item');
      return;
    }

    if (editingItemIndex !== null) {
      // Actualizar item existente
      const updatedItems = [...formData.items];
      updatedItems[editingItemIndex] = { ...currentItem };
      setFormData({ ...formData, items: updatedItems });
      setEditingItemIndex(null);
      toast.success('Producto actualizado');
    } else {
      // Agregar nuevo item
      const newItem = { ...currentItem };
      setFormData({
        ...formData,
        items: [...formData.items, newItem]
      });
      toast.success('Producto agregado');
    }
    
    setCurrentItem({ product: '', productName: '', quantity: 1, unitCost: 0, hasTax: false, taxRate: 0.16, costIncludesTax: false, expirationDate: '', precioPublico: null });
    setSelectedProduct(null);
    setDiscountInfo(null);
  };

  const handleRemoveItem = (index) => {
    setFormData({
      ...formData,
      items: formData.items.filter((_, i) => i !== index)
    });
    // Si eliminamos el item que se está editando, limpiar editingItemIndex
    if (editingItemIndex === index) {
      setEditingItemIndex(null);
      setCurrentItem({ product: '', productName: '', quantity: 1, unitCost: 0, hasTax: false, taxRate: 0.16, costIncludesTax: false, expirationDate: '', precioPublico: null });
      setSelectedProduct(null);
    } else if (editingItemIndex !== null && editingItemIndex > index) {
      setEditingItemIndex(editingItemIndex - 1);
    }
  };

  const cambiarItem = (index, cambios) => {
    setFormData(prev => ({ ...prev, items: prev.items.map((it, i) => (i === index ? { ...it, ...cambios } : it)) }));
    if (index === editingItemIndex) setCurrentItem(prev => ({ ...prev, ...cambios }));
  };

  const handleItemQuantityChange = (index, newQuantity) => {
    const q = parseInt(newQuantity, 10);
    if (!(q > 0)) return;
    cambiarItem(index, { quantity: q });
  };

  const handleItemCostChange = (index, newCost) => {
    const c = parseFloat(newCost);
    if (Number.isNaN(c) || c < 0) return;
    cambiarItem(index, { unitCost: c });
  };

  // Helper para actualizar el item actualmente seleccionado en formData.items
  const updateCurrentItemInList = (updates) => {
    if (editingItemIndex !== null) {
      const updatedItems = [...formData.items];
      updatedItems[editingItemIndex] = {
        ...updatedItems[editingItemIndex],
        ...updates
      };
      setFormData({ ...formData, items: updatedItems });
    }
  };

  const handleProductChange = async (productId) => {
    let product = products.find(p => p._id === productId);
    
    // Si no se encuentra en el array local, buscarlo por ID
    if (!product && productId) {
      try {
        const productRes = await productsAPI.getById(productId);
        if (productRes.data.data) {
          product = productRes.data.data;
        }
      } catch (error) {
        console.error('Error al buscar producto por ID:', error);
      }
    }
    
    // Guardar el producto seleccionado para el Autocomplete
    setSelectedProduct(product);
    
    let unitCost = product?.cost || 0;
    
    // Buscar si este producto ya existe en formData.items
    const existingItemIndex = formData.items.findIndex(item => item.product === productId);
    
    if (existingItemIndex !== -1) {
      // Si ya existe, cargar sus valores en currentItem y establecer editingItemIndex
      const existingItem = formData.items[existingItemIndex];
      setEditingItemIndex(existingItemIndex);
      setCurrentItem({
        product: productId,
        productName: product?.name || '',
        quantity: existingItem.quantity,
        unitCost: existingItem.unitCost,
        hasTax: existingItem.hasTax,
        taxRate: existingItem.taxRate,
        costIncludesTax: existingItem.costIncludesTax,
        expirationDate: existingItem.expirationDate || '',
        precioPublico: product?.price ?? existingItem.precioPublico ?? null
      });
      return;
    } else {
      // Si no existe, limpiar editingItemIndex
      setEditingItemIndex(null);
    }
    
    // Buscar condiciones de descuento si hay proveedor seleccionado
    if (formData.proveedor && productId) {
      try {
        const supplierProductsRes = await supplierProductsAPI.getAll({
          supplier: formData.proveedor,
          product: productId,
          active: true
        });
        
        if (supplierProductsRes.data.data.length > 0) {
          const supplierProduct = supplierProductsRes.data.data[0];
          setDiscountInfo({
            discountPercentage: supplierProduct.discountPercentage,
            discountDays: supplierProduct.discountDays,
            baseCost: supplierProduct.baseCost
          });
          
          // Actualizar el costo unitario con el costo base del proveedor
          unitCost = supplierProduct.baseCost;
        } else {
          setDiscountInfo(null);
        }
      } catch (error) {
        console.error('Error al buscar descuentos:', error);
        setDiscountInfo(null);
      }
    }
    
    // Actualizar currentItem en una sola operación
    setCurrentItem({
      product: productId,
      productName: product?.name || '',
      quantity: currentItem.quantity || 1,
      unitCost: unitCost,
      hasTax: currentItem.hasTax !== undefined ? currentItem.hasTax : false,
      taxRate: currentItem.taxRate || 0.16,
      costIncludesTax: currentItem.costIncludesTax || false,
      expirationDate: '',
      precioPublico: product?.price ?? null
    });
  };

  const handleSupplierChange = async (supplierId) => {
    setFormData({...formData, proveedor: supplierId});
    setDiscountInfo(null);
    
    if (supplierId) {
      const supplier = suppliers.find(s => s._id === supplierId);
      setSelectedSupplierInfo(supplier);
    } else {
      setSelectedSupplierInfo(null);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (formData.items.length === 0) {
        toast.error('Agrega al menos un item');
        return;
      }

      console.log('Enviando datos de compra:', formData);
      
      // Agregar fecha personalizada si se seleccionó
      const dataToSend = { ...formData };
      if (formData.date) {
        dataToSend.date = formData.date;
      }
      
      // Agregar key de idempotencia para modificaciones (PUT)
      if (isEditMode && modificationIdempotencyKey) {
        dataToSend.lastModificationIdempotencyKey = modificationIdempotencyKey;
      }
      
      let response;
      if (isEditMode) {
        response = await purchasesAPI.update(selectedPurchase._id, dataToSend);
      } else {
        response = await purchasesAPI.create(dataToSend);
      }
      
      console.log('Respuesta del servidor:', response);
      toast.success(isEditMode ? 'Compra actualizada correctamente' : 'Compra creada correctamente');
      setShowModal(false);
      setIsEditMode(false);
      setSelectedPurchase(null);
      setProductSearchQuery('');
      setSearchResults([]);
      setModificationIdempotencyKey(null);
      setFormData({
        proveedor: '',
        type: 'contado',
        paymentMethod: 'efectivo',
        user: 'default_user',
        items: [],
        notes: '',
        invoice: '',
        receiptNumber: '',
        hasIVA: false,
        ivaRate: 0.16,
        date: ''
      });
      fetchData();
    } catch (error) {
      console.error('Error al guardar compra:', error);
      console.error('Detalles del error:', error.response?.data);
      // No limpiar la key en caso de error para permitir reintentos
      toast.error(`Error: ${error.response?.data?.message || 'Error al guardar compra'}`);
    }
  };

  const handleEditClick = (purchase) => {
    setSelectedPurchase(purchase);
    setIsEditMode(true);
    
    // Generar nueva key de idempotencia para esta modificación
    setModificationIdempotencyKey(generateIdempotencyKey());
    
    // Procesar items para asegurar que tengan productName
    const processedItems = (purchase.items || []).map(item => ({
      ...item,
      productName: item.productName || item.product?.name || 'Producto no disponible',
      hasTax: item.hasTax !== undefined ? item.hasTax : true,
      taxRate: item.taxRate !== undefined ? item.taxRate : 0.16,
      expirationDate: item.expirationDate ? new Date(item.expirationDate).toISOString().slice(0, 10) : '',
      precioPublico: item.product?.price ?? null
    }));
    
    // Cargar datos de la compra en el formulario
    const purchaseDate = purchase.date ? new Date(purchase.date) : null;
    const formattedDate = purchaseDate && !isNaN(purchaseDate.getTime()) 
      ? `${purchaseDate.getUTCFullYear()}-${String(purchaseDate.getUTCMonth() + 1).padStart(2, '0')}-${String(purchaseDate.getUTCDate()).padStart(2, '0')}` 
      : '';
    
    setFormData({
      proveedor: purchase.proveedor?._id || '',
      type: purchase.type || 'contado',
      paymentMethod: purchase.paymentMethod || 'efectivo',
      user: purchase.user || 'default_user',
      items: processedItems,
      notes: purchase.notes || '',
      invoice: purchase.invoice || '',
      receiptNumber: purchase.receiptNumber || '',
      hasIVA: purchase.hasIVA || false,
      ivaRate: purchase.ivaRate || 0.16,
      date: formattedDate
    });
    
    // Cargar información del proveedor para descuento
    if (purchase.proveedor) {
      const supplierInfo = suppliers.find(s => s._id === purchase.proveedor._id);
      if (supplierInfo) {
        setSelectedSupplierInfo(supplierInfo);
        setDiscountInfo({
          discountPercentage: supplierInfo.earlyPaymentDiscount || 0,
          creditDays: supplierInfo.creditDays || 0
        });
      }
    }
    
    setShowModal(true);
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN'
    }).format(amount);
  };

  const calculateSavings = () => {
    if (!discountInfo || !currentItem.unitCost) return 0;
    const baseTotal = currentItem.unitCost * currentItem.quantity;
    return baseTotal * (discountInfo.discountPercentage / 100);
  };

  const calculateBaseTotal = () => {
    return formData.items.reduce((sum, item) => {
      let base;
      if (item.costIncludesTax && item.hasTax) {
        base = item.unitCost / (1 + (item.taxRate || 0.16));
      } else {
        base = item.unitCost;
      }
      return sum + (item.quantity * base);
    }, 0);
  };

  const calculateTotalIVA = () => {
    return formData.items.reduce((sum, item) => {
      if (!item.hasTax) return sum;
      
      let base;
      if (item.costIncludesTax) {
        base = item.unitCost / (1 + (item.taxRate || 0.16));
      } else {
        base = item.unitCost;
      }
      
      const subtotal = item.quantity * base;
      const itemTax = subtotal * (item.taxRate || 0.16);
      return sum + itemTax;
    }, 0);
  };

  const calculateEarlyPaymentDiscount = () => {
    if (formData.type !== 'credito' || !selectedSupplierInfo || !selectedSupplierInfo.earlyPaymentDiscount) {
      return 0;
    }
    const baseTotal = calculateBaseTotal();
    return baseTotal * (selectedSupplierInfo.earlyPaymentDiscount / 100);
  };

  const calculateTotalWithDiscount = () => {
    const baseTotal = calculateBaseTotal();
    const discount = calculateEarlyPaymentDiscount();
    return baseTotal - discount;
  };

  const handleCancelPurchase = async (purchaseId) => {
    if (!window.confirm('¿Estás seguro de que deseas cancelar esta compra?\n\nEsto revertirá el stock al inventario y, si es una compra a crédito, cancelará la cuenta por pagar asociada.')) {
      return;
    }

    try {
      await purchasesAPI.delete(purchaseId);
      toast.success('Compra cancelada correctamente');
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al cancelar compra');
    }
  };

  const filteredPurchases = purchases;

  // Compra con el detalle de artículos desplegado en la tabla
  const [compraAbierta, setCompraAbierta] = useState(null);

  // Días entre hoy (Tepic) y una fecha de calendario guardada a medianoche/mediodía UTC
  const diasHasta = (fecha) => {
    const hoy = hoyTepicISO();
    const d = new Date(fecha).toISOString().slice(0, 10);
    return Math.round((Date.parse(d) - Date.parse(hoy)) / 86400000);
  };

  // Columna "Vence": contado no vence; crédito muestra la fecha y cuánto falta o cuánto lleva vencida
  const infoVencimiento = (purchase) => {
    if (purchase.status === 'cancelada') return { texto: '—', clase: 'text-gray-400' };
    if (purchase.type === 'contado') {
      return { texto: 'Contado', clase: 'text-gray-600 dark:text-dark-textSecondary', detalle: purchase.paymentMethod ? etiqueta(purchase.paymentMethod) : null };
    }
    if (!purchase.dueDate) return { texto: 'Crédito', clase: 'text-gray-600' };
    if (purchase.status === 'pagada') return { texto: formatCalendarDate(purchase.dueDate), clase: 'text-gray-600 dark:text-dark-textSecondary', detalle: 'Pagada' };
    const dias = diasHasta(purchase.dueDate);
    if (dias < 0) return { texto: formatCalendarDate(purchase.dueDate), clase: 'text-danger-600 font-medium', detalle: `vencida hace ${-dias} ${dias === -1 ? 'día' : 'días'}` };
    if (dias === 0) return { texto: formatCalendarDate(purchase.dueDate), clase: 'text-warning-600 font-medium', detalle: 'vence hoy' };
    return { texto: formatCalendarDate(purchase.dueDate), clase: dias <= 3 ? 'text-warning-600' : 'text-gray-900 dark:text-dark-text', detalle: `en ${dias} ${dias === 1 ? 'día' : 'días'}` };
  };

  const estadoCompra = (purchase) => {
    if (purchase.status === 'cancelada') return { color: 'danger', texto: 'Cancelada' };
    if (purchase.status === 'pagada') return { color: 'success', texto: 'Pagada' };
    if (purchase.type === 'credito' && purchase.dueDate && diasHasta(purchase.dueDate) < 0) return { color: 'danger', texto: 'Vencida' };
    return { color: 'warning', texto: etiqueta(purchase.status) };
  };

  if (loading) {
    return <SkeletonTable rows={5} columns={8} />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-brand-burgundy">Compras</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-dark-textSecondary">
            Gestiona las compras a proveedores con descuentos por pronto pago
          </p>
        </div>
        <button onClick={() => { resetForm(); setShowModal(true); }} className="btn btn-primary btn-md hover:shadow-sm transition-shadow duration-200">
          <Plus className="h-4 w-4 mr-2" />
          Nueva Compra
        </button>
      </div>

      {/* Filters */}
      <div className="card hover:shadow-md transition-shadow duration-200">
        <div className="card-body p-4 sm:p-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            <div>
              <label className="form-label">Filtrar por proveedor</label>
              <Autocomplete
                placeholder="Todos los proveedores"
                fetchOptions={fetchSuppliersForAutocomplete}
                displayValue={(item) => item.name}
                getOptionValue={(item) => item._id}
                value={suppliers.find(s => s._id === selectedSupplier) || null}
                onChange={(value) => setSelectedSupplier(value)}
                minLength={1}
              />
            </div>
            <div>
              <label className="form-label">Buscar compras</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400 dark:text-dark-textSecondary" />
                <input
                  type="text"
                  placeholder="Proveedor, factura, folio, notas..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="form-input pl-10"
                />
              </div>
            </div>
            <div>
              <label className="form-label">Buscar por SKU</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400 dark:text-dark-textSecondary" />
                <input
                  type="text"
                  placeholder="SKU del producto..."
                  value={skuSearch}
                  onChange={(e) => setSkuSearch(e.target.value)}
                  className="form-input pl-10"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Purchases Table */}
      <div className="card hover:shadow-md transition-shadow duration-200 flex flex-col max-h-[calc(100vh-320px)]">
        {/* Mobile: Cards View */}
        <div className="block sm:hidden flex-1 overflow-auto p-4 space-y-3">
          {filteredPurchases.map((purchase, index) => (
            <div key={purchase._id} className="border border-gray-200 dark:border-dark-border rounded-lg p-3 bg-white dark:bg-dark-card space-y-2">
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <p className="font-medium text-gray-900 dark:text-dark-text text-sm">
                    {purchase.proveedor?.name || 'Sin proveedor'}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                    {formatCalendarDate(purchase.date)}
                  </p>
                </div>
                <div className="flex space-x-2">
                  {user?.role === 'admin' && !purchase.recuperada?.origen && (
                    <button
                      onClick={() => handleEditClick(purchase)}
                      disabled={purchase.status === 'cancelada'}
                      className="text-blue-600 hover:text-blue-800 disabled:text-gray-400"
                    >
                      <Edit className="h-4 w-4" />
                    </button>
                  )}
                  {user?.role === 'admin' && purchase.status !== 'cancelada' && (
                    <button
                      onClick={() => handleCancelPurchase(purchase._id)}
                      className="text-red-600 hover:text-red-800"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              
              <div className="text-sm">
                {purchase.recuperada?.origen && <CompraRecuperadaAviso purchase={purchase} />}
                {purchase.items?.map((item, idx) => (
                  <div key={idx} className="text-gray-600 dark:text-dark-textSecondary">
                    <span className="truncate block">{item.productName || item.product?.name || 'Producto no disponible'}</span> x {item.quantity}
                  </div>
                ))}
              </div>
              
              <div className="flex justify-between items-center text-sm">
                <div className="flex space-x-3">
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                    purchase.type === 'contado' ? 'bg-blue-100 text-blue-800' : 'bg-yellow-100 text-yellow-800'
                  }`}>
                    {etiqueta(purchase.type)}
                  </span>
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                    purchase.status === 'pagada' ? 'bg-green-100 text-green-800' : 
                    purchase.status === 'pendiente' ? 'bg-yellow-100 text-yellow-800' : 
                    purchase.status === 'cancelada' ? 'bg-red-100 text-red-800' : 'bg-red-100 text-red-800'
                  }`}>
                    {etiqueta(purchase.status)}
                  </span>
                </div>
                <div className="font-bold text-gray-900 dark:text-dark-text">
                  {formatCurrency(purchase.total)}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop: Table View */}
        <div className="hidden sm:block table-container flex-1 overflow-auto">
          <table className="table table-fixed w-full">
            <thead className="sticky top-0 bg-gray-50 dark:bg-dark-surface z-10">
              <tr>
                <th className="w-[11%]">Fecha</th>
                <th className="w-[22%]">Proveedor · folio</th>
                <th className="w-[23%]">Artículos</th>
                <th className="w-[14%]">Vence</th>
                <th className="w-[13%] text-right">Total</th>
                <th className="w-[9%]">Estado</th>
                {user?.role === 'admin' && <th className="w-[8%] text-right"><span className="sr-only">Acciones</span></th>}
              </tr>
            </thead>
            <tbody>
              {filteredPurchases.map((purchase) => {
                const abierta = compraAbierta === purchase._id;
                const items = purchase.items || [];
                const piezas = items.reduce((s, i) => s + (i.quantity || 0), 0);
                const nombre = i => i.productName || i.product?.name || 'Producto no disponible';
                const vence = infoVencimiento(purchase);
                const estado = estadoCompra(purchase);
                return (
                  <React.Fragment key={purchase._id}>
                    <tr
                      className={`table-row-divider cursor-pointer ${abierta ? 'bg-gray-50 dark:bg-dark-hover' : ''} ${purchase.status === 'cancelada' ? 'opacity-60' : ''}`}
                      onClick={() => setCompraAbierta(abierta ? null : purchase._id)}
                      onDoubleClick={alDobleClic(() => {
                        if (user?.role === 'admin' && !purchase.recuperada?.origen && purchase.status !== 'cancelada') { setCompraAbierta(null); handleEditClick(purchase); }
                      })}
                      title={user?.role === 'admin' && !purchase.recuperada?.origen && purchase.status !== 'cancelada' ? 'Clic: ver artículos · Doble clic: editar' : 'Clic: ver artículos'}
                    >
                      <td>{formatCalendarDate(purchase.date)}</td>
                      <td>
                        <p className="font-medium text-gray-900 dark:text-dark-text truncate" title={purchase.proveedor?.name}>{purchase.proveedor?.name || 'Sin proveedor'}</p>
                        <p className="text-xs text-gray-500 dark:text-dark-textSecondary truncate" title={purchase.invoice || ''}>
                          {purchase.invoice ? `Folio ${purchase.invoice}` : 'Sin folio'}
                        </p>
                      </td>
                      <td>
                        {purchase.recuperada?.origen ? (
                          <CompraRecuperadaAviso purchase={purchase} />
                        ) : (
                          <>
                            <p className="flex items-center gap-1 text-gray-900 dark:text-dark-text">
                              {abierta ? <ChevronDown className="h-4 w-4 flex-shrink-0 text-gray-400" /> : <ChevronRight className="h-4 w-4 flex-shrink-0 text-gray-400" />}
                              {piezas} {piezas === 1 ? 'pieza' : 'piezas'}
                            </p>
                            <p className="text-xs text-gray-500 dark:text-dark-textSecondary truncate pl-5" title={items.map(nombre).join(', ')}>
                              {items[0] ? nombre(items[0]) : '—'}{items.length > 1 ? ` +${items.length - 1}` : ''}
                            </p>
                          </>
                        )}
                      </td>
                      <td>
                        <p className={vence.clase}>{vence.texto}</p>
                        {vence.detalle && <p className="text-xs text-gray-500 dark:text-dark-textSecondary">{vence.detalle}</p>}
                      </td>
                      <td className="text-right">
                        <p className="font-semibold text-gray-900 dark:text-dark-text">{formatCurrency(purchase.total)}</p>
                        {(purchase.totalIVA > 0 || purchase.totalDiscount > 0) && (
                          <p className="text-xs text-gray-500 dark:text-dark-textSecondary">
                            {purchase.totalIVA > 0 && `IVA ${formatCurrency(purchase.totalIVA)}`}
                            {purchase.totalIVA > 0 && purchase.totalDiscount > 0 && ' · '}
                            {purchase.totalDiscount > 0 && <span className="text-success-600">−{formatCurrency(purchase.totalDiscount)}</span>}
                          </p>
                        )}
                      </td>
                      <td>
                        <span className={`badge badge-${estado.color}`}>{estado.texto}</span>
                      </td>
                      {user?.role === 'admin' && (
                        <td className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="table-actions">
                            {!purchase.recuperada?.origen && purchase.status !== 'cancelada' && (
                              <button
                                onClick={() => handleEditClick(purchase)}
                                className="p-1.5 rounded-md text-gray-500 hover:text-brand-burgundy hover:bg-gray-100 dark:hover:bg-dark-hover"
                                title="Editar compra"
                                aria-label="Editar compra"
                              >
                                <Edit className="h-4 w-4" />
                              </button>
                            )}
                            {purchase.status !== 'cancelada' && (
                              <button
                                onClick={() => handleCancelPurchase(purchase._id)}
                                className="p-1.5 rounded-md text-gray-500 hover:text-danger-600 hover:bg-danger-50"
                                title="Cancelar compra"
                                aria-label="Cancelar compra"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                    {abierta && (
                      <tr className="bg-gray-50 dark:bg-dark-hover">
                        <td colSpan={user?.role === 'admin' ? 7 : 6} className="pt-0">
                          <div className="ml-[11%] pl-3 pb-1 max-w-2xl">
                            {items.length > 0 ? (
                              <table className="table-detalle w-full text-sm">
                                <tbody>
                                  {items.map((item, i) => (
                                    <tr key={i}>
                                      <td className="py-1 pl-0 pr-3 border-0 text-gray-700 dark:text-dark-text">{nombre(item)}</td>
                                      <td className="py-1 pr-3 border-0 text-right text-gray-500 whitespace-nowrap">{item.quantity} × {formatCurrency(item.unitCost ?? item.baseUnitCost ?? 0)}</td>
                                      <td className="py-1 pr-0 border-0 text-right font-medium whitespace-nowrap">{formatCurrency(item.subtotal ?? (item.quantity * (item.baseUnitCost || 0)))}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : (
                              <p className="text-sm text-gray-500 py-1">Sin productos registrados.</p>
                            )}
                            <p className="mt-2 text-xs text-gray-500 dark:text-dark-textSecondary">
                              {etiqueta(purchase.type)}
                              {purchase.type === 'contado' && purchase.paymentMethod && ` · ${etiqueta(purchase.paymentMethod)}`}
                              {purchase.baseTotal > 0 && ` · Subtotal ${formatCurrency(purchase.baseTotal)}`}
                              {purchase.user?.name && ` · Registró: ${purchase.user.name}`}
                              {purchase.notes && ` · Nota: ${purchase.notes}`}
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
        </div>
        
        <div className="border-t border-gray-200 dark:border-dark-border p-4 bg-gray-50 dark:bg-dark-surface">
          <Pagination
            pagination={pagination}
            onPageChange={(page) => setPagination({ ...pagination, page })}
            onLimitChange={(limit) => setPagination({ ...pagination, limit, page: 1 })}
          />
        </div>
      </div>

      {/* Modal for New Purchase */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="modal-overlay" onClick={() => setShowModal(false)} />
          
          <div className="relative modal-content max-w-4xl w-full max-h-[90vh] flex flex-col animate-slide-up">
            {/* Header Sticky */}
            <div className="sticky top-0 bg-white dark:bg-dark-card z-10 p-4 sm:p-6 border-b border-gray-200 dark:border-dark-border rounded-t-xl">
              <div className="flex justify-between items-center">
                <h2 className="text-lg sm:text-xl font-semibold text-gray-900 dark:text-dark-text">
                  {isEditMode ? 'Editar Compra' : 'Nueva Compra'}
                </h2>
                <button onClick={() => {
                  setShowModal(false);
                  setIsEditMode(false);
                  setSelectedPurchase(null);
                  resetForm();
                }} className="text-gray-400 dark:text-dark-textSecondary hover:text-gray-600 dark:text-dark-textSecondary transition-colors">
                  <X className="h-6 w-6" />
                </button>
              </div>
            </div>

            {/* Contenido Scrolleable */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-6">
              <form ref={formRef} onSubmit={handleSubmit}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="form-label">Proveedor</label>
                    <Autocomplete
                      placeholder="Buscar proveedor..."
                      fetchOptions={fetchSuppliersForAutocomplete}
                      displayValue={(item) => item.name}
                      getOptionValue={(item) => item._id}
                      value={suppliers.find(s => s._id === formData.proveedor) || null}
                      onChange={(value) => handleSupplierChange(value)}
                      required={true}
                      minLength={1}
                    />
                    {selectedSupplierInfo && (
                      <div className="mt-2 text-sm space-y-1">
                        <div className="text-gray-600 dark:text-dark-textSecondary">
                          Crédito: {selectedSupplierInfo.creditDays > 0 ? `${selectedSupplierInfo.creditDays} días` : 'Contado'}
                        </div>
                        {selectedSupplierInfo.earlyPaymentDiscount > 0 && (
                          <div className="text-green-600 font-medium">
                            Descuento pronto pago: {selectedSupplierInfo.earlyPaymentDiscount}%
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="form-label">Tipo de compra</label>
                    <select
                      required
                      value={formData.type}
                      onChange={(e) => setFormData({...formData, type: e.target.value})}
                      className="form-input"
                    >
                      <option value="contado">Contado</option>
                      <option value="credito">Crédito</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="form-label">Número de Factura</label>
                    <input
                      type="text"
                      value={formData.invoice}
                      onChange={(e) => setFormData({...formData, invoice: e.target.value})}
                      className="form-input"
                      placeholder="Opcional"
                    />
                  </div>
                  <div>
                    <label className="form-label">Número de Recibo</label>
                    <input
                      type="text"
                      value={formData.receiptNumber}
                      onChange={(e) => setFormData({...formData, receiptNumber: e.target.value})}
                      className="form-input"
                      placeholder="Opcional"
                    />
                  </div>
                </div>

                {/* Purchase Date */}
                <div>
                  <label className="form-label">Fecha de compra (opcional)</label>
                  <input
                    type="date"
                    value={formData.date}
                    onChange={(e) => setFormData({...formData, date: e.target.value})}
                    max={hoyTepicISO()}
                    className="form-input"
                  />
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary mt-1">
                    Si no seleccionas una fecha, se usará la fecha y hora actual
                  </p>
                </div>

                {/* Items Section */}
                <div className="border border-gray-200 dark:border-dark-border rounded-xl p-4 mb-4 bg-gray-50 dark:bg-dark-surface">
                  <h3 className="font-semibold text-gray-900 dark:text-dark-text mb-3">Agregar Productos</h3>
                  
                  {/* Campo de búsqueda por nombre o SKU con lector de código de barras */}
                  <div className="mb-4">
                    <label className="form-label">Buscar producto por nombre o SKU...</label>
                    <input
                      ref={productSearchInputRef}
                      type="text"
                      value={productSearchQuery}
                      onChange={(e) => setProductSearchQuery(e.target.value)}
                      onKeyDown={handleProductSearchKeyDown}
                      className="form-input"
                      placeholder="Escribe o escanea código de barras..."
                      autoFocus
                    />
                    {searchResults.length > 0 && (
                      <div className="mt-2 border border-gray-200 dark:border-dark-border rounded-xl max-h-48 overflow-y-auto bg-white dark:bg-dark-card">
                        {searchResults.map(product => (
                          <div
                            key={product._id}
                            onClick={async () => {
                              await handleProductChange(product._id);
                              setProductSearchQuery('');
                              setSearchResults([]);
                            }}
                            className="p-3 hover:bg-gray-50 dark:bg-dark-surface cursor-pointer border-b border-gray-100 last:border-0"
                          >
                            <p className="font-medium text-gray-900 dark:text-dark-text">{product.name}</p>
                            <p className="text-sm text-gray-500 dark:text-dark-textSecondary">SKU: {product.sku}</p>
                            <p className="text-sm font-medium text-brand-burgundy">
                              Costo: {formatCurrency(product.cost)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-4">
                    <div className="sm:col-span-2 lg:col-span-1">
                      <label className="form-label">Producto</label>
                      <Autocomplete
                        placeholder="Buscar producto..."
                        fetchOptions={fetchProductsForAutocomplete}
                        displayValue={(item) => `${item.name} (${item.sku || 'Sin SKU'})`}
                        getOptionValue={(item) => item._id}
                        value={selectedProduct || null}
                        onChange={(value) => handleProductChange(value)}
                        minLength={1}
                        allowDeleteClear={true}
                      />
                    </div>
                    <div>
                      <label className="form-label">Cantidad</label>
                      <input
                        type="number"
                        min="1"
                        value={currentItem.quantity}
                        onChange={(e) => {
                          const newQuantity = parseInt(e.target.value) || 1;
                          setCurrentItem({...currentItem, quantity: newQuantity});
                          updateCurrentItemInList({ quantity: newQuantity });
                        }}
                        className="form-input"
                      />
                    </div>
                    <div>
                      <label className="form-label">Costo Unitario</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={currentItem.unitCost}
                        onChange={(e) => {
                          const newCost = parseFloat(e.target.value) || 0;
                          setCurrentItem({...currentItem, unitCost: newCost});
                          updateCurrentItemInList({ unitCost: newCost });
                        }}
                        className="form-input"
                      />
                    </div>
                    <div>
                      <label className="form-label">IVA</label>
                      <div className="flex items-center space-x-2 mt-2">
                        <input
                          type="checkbox"
                          checked={currentItem.hasTax}
                          onChange={(e) => {
                            const newHasTax = e.target.checked;
                            setCurrentItem({...currentItem, hasTax: newHasTax, costIncludesTax: newHasTax ? currentItem.costIncludesTax : false});
                            updateCurrentItemInList({ hasTax: newHasTax, costIncludesTax: newHasTax ? currentItem.costIncludesTax : false });
                          }}
                          className="h-4 w-4 text-brand-burgundy focus:ring-primary-500 border-gray-300 rounded"
                        />
                        <span className="text-sm">Lleva IVA</span>
                      </div>
                      {currentItem.hasTax && (
                        <div className="flex items-center space-x-2 mt-1">
                          <input
                            type="checkbox"
                            checked={currentItem.costIncludesTax}
                            onChange={(e) => {
                              const newCostIncludesTax = e.target.checked;
                              setCurrentItem({...currentItem, costIncludesTax: newCostIncludesTax});
                              updateCurrentItemInList({ costIncludesTax: newCostIncludesTax });
                            }}
                            className="h-4 w-4 text-brand-burgundy focus:ring-primary-500 border-gray-300 rounded"
                          />
                          <span className="text-sm">IVA incluido</span>
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="form-label">Precio al público</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={currentItem.precioPublico ?? ''}
                        onChange={(e) => {
                          const v = e.target.value === '' ? null : e.target.value;
                          setCurrentItem({ ...currentItem, precioPublico: v });
                          updateCurrentItemInList({ precioPublico: v });
                        }}
                        className="form-input"
                        placeholder="Sin precio"
                        title="Al guardar la compra se actualiza el precio de venta del producto"
                      />
                      {Number(currentItem.precioPublico) > 0 && currentItem.unitCost > 0 && (
                        <p className={`text-xs mt-1 ${Number(currentItem.precioPublico) > currentItem.unitCost ? 'text-success-700' : 'text-danger-600'}`}>
                          Margen: {Math.round((1 - currentItem.unitCost / Number(currentItem.precioPublico)) * 100)}%
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="form-label">Caducidad (opcional)</label>
                      <input
                        type="date"
                        value={currentItem.expirationDate || ''}
                        onChange={(e) => {
                          setCurrentItem({ ...currentItem, expirationDate: e.target.value });
                          updateCurrentItemInList({ expirationDate: e.target.value });
                        }}
                        className="form-input"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4 flex items-end">
                      <button
                        type="button"
                        onClick={handleAddItem}
                        className="btn btn-primary btn-md w-full sm:w-auto"
                      >
                        {editingItemIndex !== null ? 'Listo' : 'Agregar'}
                      </button>
                      {editingItemIndex !== null && (
                        <span className="ml-3 self-center text-xs text-gray-500 dark:text-dark-textSecondary">
                          Editando "{formData.items[editingItemIndex]?.productName}" de la lista: los cambios se guardan al momento.
                        </span>
                      )}
                      {editingItemIndex !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingItemIndex(null);
                            setCurrentItem(prev => ({ ...prev, quantity: 1, expirationDate: '' }));
                            toast(`Nuevo lote de ${formData.items[editingItemIndex]?.productName}: pon sus piezas y su caducidad y presiona Agregar`, { icon: 'ℹ️' });
                          }}
                          className="btn btn-secondary btn-md w-full sm:w-auto sm:ml-3 mt-2 sm:mt-0"
                        >
                          + Agregar como otro lote (otra caducidad)
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Discount Info */}
                  {discountInfo && (
                    <div className="bg-success-50 border border-success-200 rounded-xl p-3 mb-4">
                      <div className="flex items-center text-success-700">
                        <TrendingDown className="h-5 w-5 mr-2" />
                        <div>
                          <p className="font-semibold">
                            {discountInfo.discountPercentage}% de descuento disponible
                          </p>
                          <p className="text-sm">
                            Ahorra {formatCurrency(calculateSavings())} si pagas en {discountInfo.discountDays} días
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Items List */}
                  {formData.items.length > 0 && (
                    <div className="block sm:hidden space-y-3">
                      {formData.items.map((item, index) => (
                        <div key={index} className="space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <button type="button" onClick={() => cargarEnFormulario(item, index)} className={`font-medium text-sm text-left ${index === editingItemIndex ? 'text-brand-burgundy' : 'text-gray-900 dark:text-dark-text'}`}>
                                {item.productName || 'Producto no disponible'}
                              </button>
                              <p className="text-sm text-gray-500 dark:text-dark-textSecondary">
                                {formatCurrency(item.unitCost)} c/u
                              </p>
                              <label className="text-xs text-gray-500 dark:text-dark-textSecondary flex items-center gap-2 mt-1">
                                Precio público
                                <input type="number" min="0" step="0.01" value={item.precioPublico ?? ''} onChange={(e) => handleItemPriceChange(index, e.target.value)} className="form-input text-xs py-1 w-24" />
                              </label>
                              <label className="text-xs text-gray-500 dark:text-dark-textSecondary flex items-center gap-2 mt-1">
                                Caducidad
                                <input type="date" value={item.expirationDate || ''} onChange={(e) => handleItemExpirationChange(index, e.target.value)} className="form-input text-xs py-1 w-36" />
                              </label>
                              <button type="button" onClick={() => agregarOtroLote(index)} className="text-xs text-brand-burgundy hover:underline mt-1" aria-label={`Otro lote de ${item.productName || 'producto'} con otra caducidad`}>
                                + Otro lote (otra caducidad)
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(index)}
                              className="text-danger-600 hover:text-danger-900 ml-2 flex-shrink-0"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                          
                          <div className="flex items-center space-x-2">
                            <button
                              type="button"
                              onClick={() => handleItemQuantityChange(index, item.quantity - 1)}
                              className="text-gray-400 dark:text-dark-textSecondary hover:text-gray-600"
                            >
                              <MinusCircle className="h-4 w-4" />
                            </button>
                            <input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) => handleItemQuantityChange(index, e.target.value)}
                              className="form-input w-16 text-center text-sm py-1"
                            />
                            <button
                              type="button"
                              onClick={() => handleItemQuantityChange(index, item.quantity + 1)}
                              className="text-gray-400 dark:text-dark-textSecondary hover:text-gray-600"
                            >
                              <PlusCircle className="h-4 w-4" />
                            </button>
                          </div>
                          
                          <div className="flex justify-between items-center text-sm pl-2">
                            <div>
                              <span className="text-gray-600 dark:text-dark-textSecondary">IVA: </span>
                              {!item.hasTax ? (
                                <span className="text-gray-500 dark:text-dark-textSecondary">Sin IVA</span>
                              ) : item.costIncludesTax ? (
                                <span className="text-brand-burgundy font-medium">
                                  {((item.taxRate || 0.16) * 100).toFixed(0)}% incluido
                                </span>
                              ) : (
                                <span className="text-gray-700 dark:text-dark-textSecondary">
                                  {((item.taxRate || 0.16) * 100).toFixed(0)}%
                                </span>
                              )}
                            </div>
                            <div className="font-semibold text-gray-900 dark:text-dark-text">
                              {formatCurrency(item.quantity * item.unitCost)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Desktop: Table View */}
                  {formData.items.length > 0 && (
                    <div className="hidden sm:block border border-gray-200 dark:border-dark-border rounded-xl p-3 bg-white dark:bg-dark-card overflow-x-auto -mx-3 px-3">
                      <table className="w-full text-sm min-w-[760px]">
                        <thead>
                          <tr>
                            <th className="text-left py-2">Producto</th>
                            <th className="text-left py-2">Cantidad</th>
                            <th className="text-left py-2">Costo Unitario</th>
                            <th className="text-left py-2">Precio público</th>
                            <th className="text-left py-2">Caducidad</th>
                            <th className="text-left py-2">IVA</th>
                            <th className="text-left py-2">Subtotal</th>
                            <th className="py-2"></th>
                          </tr>
                        </thead>
                        <tbody>
                          {formData.items.map((item, index) => (
                            <tr key={index}>
                              <td>
                                <button
                                  type="button"
                                  onClick={() => cargarEnFormulario(item, index)}
                                  className={`text-left hover:underline ${index === editingItemIndex ? 'font-semibold text-brand-burgundy' : ''}`}
                                  title="Editar en el formulario"
                                >
                                  {item.productName || 'Producto no disponible'}
                                </button>
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min="1"
                                  value={item.quantity}
                                  onChange={(e) => handleItemQuantityChange(index, e.target.value)}
                                  className="form-input w-20"
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={item.unitCost}
                                  onChange={(e) => handleItemCostChange(index, e.target.value)}
                                  className="form-input w-24"
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={item.precioPublico ?? ''}
                                  onChange={(e) => handleItemPriceChange(index, e.target.value)}
                                  className="form-input w-24"
                                  placeholder="—"
                                  aria-label={`Precio al público de ${item.productName || 'producto'}`}
                                  title="Al guardar la compra se actualiza el precio de venta del producto"
                                />
                              </td>
                              <td>
                                <input
                                  type="date"
                                  value={item.expirationDate || ''}
                                  onChange={(e) => handleItemExpirationChange(index, e.target.value)}
                                  className="form-input w-36"
                                  aria-label={`Caducidad de ${item.productName || 'producto'}`}
                                />
                                <button
                                  type="button"
                                  onClick={() => agregarOtroLote(index)}
                                  className="block mt-1 whitespace-nowrap text-xs font-medium text-brand-burgundy border border-brand-burgundy rounded-md px-2 py-0.5 hover:bg-brand-burgundy hover:text-white transition-colors"
                                  aria-label={`Otro lote de ${item.productName || 'producto'} con otra caducidad`}
                                  title="El mismo producto pero con otra fecha de caducidad: se agrega en su propio renglón"
                                >
                                  + Otro lote (otra caducidad)
                                </button>
                              </td>
                              <td className="whitespace-nowrap text-sm">
                                <label className="flex items-center gap-1">
                                  <input
                                    type="checkbox"
                                    checked={!!item.hasTax}
                                    onChange={(e) => cambiarItem(index, { hasTax: e.target.checked, costIncludesTax: e.target.checked ? item.costIncludesTax : false })}
                                    className="h-4 w-4 text-brand-burgundy border-gray-300 rounded"
                                    aria-label={`Lleva IVA ${item.productName || ''}`}
                                  />
                                  {((item.taxRate || 0.16) * 100).toFixed(0)}%
                                </label>
                                {item.hasTax && (
                                  <label className="flex items-center gap-1 mt-1 text-xs">
                                    <input
                                      type="checkbox"
                                      checked={!!item.costIncludesTax}
                                      onChange={(e) => cambiarItem(index, { costIncludesTax: e.target.checked })}
                                      className="h-3 w-3 text-brand-burgundy border-gray-300 rounded"
                                    />
                                    incluido
                                  </label>
                                )}
                              </td>
                              <td>{formatCurrency(item.quantity * item.unitCost)}</td>
                              <td>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(index)}
                                  className="text-danger-600 hover:text-danger-900 transition-colors"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Purchase Summary - Always show when there are items */}
                  {formData.items.length > 0 && (
                    <div className="border border-gray-200 dark:border-dark-border rounded-xl p-4 bg-gray-50 dark:bg-dark-surface">
                      <h4 className="font-semibold text-gray-900 dark:text-dark-text mb-3">Resumen de Compra</h4>
                      <div className="text-sm space-y-2">
                        <div className="flex justify-between">
                          <span className="text-gray-600 dark:text-dark-textSecondary">Subtotal:</span>
                          <span className="font-medium">{formatCurrency(calculateBaseTotal())}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-gray-600 dark:text-dark-textSecondary">IVA:</span>
                          <span className="font-medium">{formatCurrency(calculateTotalIVA())}</span>
                        </div>
                        {formData.type === 'credito' && calculateEarlyPaymentDiscount() > 0 && (
                          <>
                            <div className="flex justify-between text-gray-600 dark:text-dark-textSecondary">
                              <span>Total sin descuento por pronto pago:</span>
                              <span className="font-medium">{formatCurrency(calculateBaseTotal() + calculateTotalIVA())}</span>
                            </div>
                            <div className="flex justify-between text-green-600">
                              <span className="text-gray-600 dark:text-dark-textSecondary">Descuento pronto pago ({selectedSupplierInfo?.earlyPaymentDiscount}%):</span>
                              <span className="font-medium">-{formatCurrency(calculateEarlyPaymentDiscount())}</span>
                            </div>
                            <div className="flex justify-between border-t border-gray-200 dark:border-dark-border pt-2">
                              <span className="font-semibold">Total con descuento:</span>
                              <span className="font-semibold text-brand-burgundy">{formatCurrency(calculateBaseTotal() + calculateTotalIVA() - calculateEarlyPaymentDiscount())}</span>
                            </div>
                            <div className="flex justify-between text-green-600 text-xs pt-1 border-t border-green-200">
                              <span>Ahorro:</span>
                              <span className="font-medium">{formatCurrency(calculateEarlyPaymentDiscount())}</span>
                            </div>
                          </>
                        )}
                        {formData.type === 'credito' && calculateEarlyPaymentDiscount() === 0 && (
                          <>
                            <div className="flex justify-between text-gray-600 dark:text-dark-textSecondary">
                              <span>Total sin descuento por pronto pago:</span>
                              <span className="font-medium">{formatCurrency(calculateBaseTotal() + calculateTotalIVA())}</span>
                            </div>
                            <div className="flex justify-between text-gray-500 dark:text-dark-textSecondary text-xs">
                              <span>Descuento pronto pago:</span>
                              <span>No disponible</span>
                            </div>
                            <div className="flex justify-between border-t border-gray-200 dark:border-dark-border pt-2">
                              <span className="font-semibold">Total:</span>
                              <span className="font-semibold text-brand-burgundy">{formatCurrency(calculateBaseTotal() + calculateTotalIVA())}</span>
                            </div>
                          </>
                        )}
                        {formData.type === 'contado' && (
                          <>
                            <div className="flex justify-between text-gray-500 dark:text-dark-textSecondary text-xs">
                              <span>Descuento pronto pago:</span>
                              <span>No aplica en contado</span>
                            </div>
                            <div className="flex justify-between border-t border-gray-200 dark:border-dark-border pt-2">
                              <span className="font-semibold">Total:</span>
                              <span className="font-semibold text-brand-burgundy">{formatCurrency(calculateBaseTotal() + calculateTotalIVA())}</span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mb-4">
                  <div>
                    <label className="form-label">Método de pago</label>
                    <select
                      value={formData.paymentMethod}
                      onChange={(e) => setFormData({...formData, paymentMethod: e.target.value})}
                      className="form-input"
                      disabled={formData.type === 'credito'}
                    >
                      <option value="efectivo">Efectivo</option>
                      <option value="transferencia">Transferencia</option>
                      <option value="tarjeta">Tarjeta</option>
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Factura</label>
                    <input
                      type="text"
                      value={formData.invoice}
                      onChange={(e) => setFormData({...formData, invoice: e.target.value})}
                      className="form-input"
                    />
                  </div>
                </div>

                <div className="mb-4">
                  <label className="form-label">Notas</label>
                  <textarea
                    value={formData.notes}
                    onChange={(e) => setFormData({...formData, notes: e.target.value})}
                    className="form-input"
                    rows="2"
                  />
                </div>
              </form>
            </div>
            
            {/* Footer Sticky */}
            <div className="sticky bottom-0 bg-white dark:bg-dark-card p-4 sm:p-6 border-t border-gray-200 dark:border-dark-border rounded-b-xl">
              <div className="flex flex-col sm:flex-row justify-end gap-2 sm:space-x-2 sm:gap-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setProductSearchQuery('');
                    setSearchResults([]);
                  }}
                  className="btn btn-secondary btn-md w-full sm:w-auto"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  onClick={(e) => {
                    e.preventDefault();
                    formRef.current?.requestSubmit();
                  }}
                  className="btn btn-primary btn-md w-full sm:w-auto"
                >
                  {isEditMode ? 'Actualizar Compra' : 'Crear Compra'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Purchases;
