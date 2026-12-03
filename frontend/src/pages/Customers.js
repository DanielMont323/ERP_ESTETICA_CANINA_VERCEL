import React, { useState, useEffect, useRef } from 'react';
import { useKeyboardFormNavigation } from '../hooks/useKeyboardFormNavigation';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { customersAPI, salesAPI, puntosAPI } from '../services/api';
import PuntosClienteModal from '../components/PuntosClienteModal';
import BuscarCliente from '../components/BuscarCliente';
import { formatCalendarDate } from '../helpers/dateUtils';
import toast from 'react-hot-toast';
import { alDobleClic, TITULO_DOBLE_CLIC } from '../helpers/dobleClic';
import { Skeleton, SkeletonCard } from '../components/Skeleton';
import ConfirmModal from '../components/ConfirmModal';
import Pagination from '../components/Pagination';
import {
  Plus,
  Search,
  Users,
  Edit,
  Trash2,
  Phone,
  Mail,
  MapPin,
  ChevronDown,
  ChevronUp,
  ShoppingCart,
  Star
} from 'lucide-react';

// ¿Cómo nos conociste? Se guarda el texto elegido; "Otro…" guarda lo que escriban.
const RECOMENDACION = 'Recomendación de un cliente';
const OTRO = '__otro__';
const COMO_NOS_CONOCIO = ['Facebook', 'Instagram', 'TikTok', 'Google / Google Maps', RECOMENDACION, 'Pasaba por el local'];
const comoAFormulario = (valor) => {
  if (!valor) return { comoNosConocio: '', comoOtro: '' };
  return COMO_NOS_CONOCIO.includes(valor) ? { comoNosConocio: valor, comoOtro: '' } : { comoNosConocio: OTRO, comoOtro: valor };
};

const Customers = () => {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    pages: 0
  });
  const [showModal, setShowModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteCustomerId, setDeleteCustomerId] = useState(null);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [expandedCustomerId, setExpandedCustomerId] = useState(null);
  const [customerSales, setCustomerSales] = useState({});
  const [puntosDe, setPuntosDe] = useState(null); // cliente cuyo panel de puntos está abierto
  const [recomendadoPor, setRecomendadoPor] = useState(null); // cliente que lo recomendó (al crear)
  const [loadingSales, setLoadingSales] = useState({});
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    notes: '', comoNosConocio: '', comoOtro: ''
  });
  const nameInputRef = useRef(null);
  const formRef = useRef(null);

  useEffect(() => {
    fetchCustomers();
  }, [pagination.page, pagination.limit, searchTerm]);

  // Listener para evento personalizado de F6 contextual (nuevo cliente)
  useEffect(() => {
    const handleOpenNewCustomer = () => {
      setEditingCustomer(null);
      setFormData({
        name: '',
        phone: '',
        email: '',
        address: '',
        notes: '', comoNosConocio: '', comoOtro: ''
      });
      setShowModal(true);
      // Colocar foco en el campo nombre después de que el modal se abra
      setTimeout(() => {
        nameInputRef.current?.focus();
      }, 100);
    };

    window.addEventListener('openNewCustomer', handleOpenNewCustomer);
    return () => window.removeEventListener('openNewCustomer', handleOpenNewCustomer);
  }, []);

  // Navegación por teclado en formulario
  useKeyboardFormNavigation(formRef, showModal);

  // Manejo de ESC para cerrar modal
  useEscapeKey(() => setShowModal(false), showModal);

  const fetchCustomers = async () => {
    try {
      const params = {
        page: pagination.page,
        limit: pagination.limit
      };
      if (searchTerm) {
        params.search = searchTerm;
      }
      const response = await customersAPI.getAll(params);
      console.log('Clientes cargados:', response.data.data);
      setCustomers(response.data.data);
      setPagination(response.data.pagination || pagination);
    } catch (error) {
      console.error('Error al cargar clientes:', error);
      toast.error('Error al cargar clientes');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const { comoOtro, ...datos } = formData;
      datos.comoNosConocio = formData.comoNosConocio === OTRO ? comoOtro.trim() : formData.comoNosConocio;
      if (editingCustomer) {
        await customersAPI.update(editingCustomer._id, datos);
        toast.success('Cliente actualizado correctamente');
      } else {
        const creado = await customersAPI.create(datos);
        toast.success('Cliente creado correctamente');
        // Quién lo recomendó (opcional): se registra aparte; si falla, el cliente ya quedó creado
        const nuevoId = creado.data?.data?._id;
        if (formData.comoNosConocio === RECOMENDACION && recomendadoPor && nuevoId) {
          try {
            const r = await puntosAPI.asignarReferido(nuevoId, { recomendadoPor: recomendadoPor._id });
            toast.success(`Recomendado por ${r.data.data.referidoPor.name}`);
          } catch (err) {
            toast.error(err.response?.data?.message || 'No se pudo registrar quién lo recomendó');
          }
        }
      }

      setShowModal(false);
      setEditingCustomer(null);
      setRecomendadoPor(null);
      resetForm();
      fetchCustomers();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al guardar cliente');
    }
  };

  const handleEdit = (customer) => {
    setEditingCustomer(customer);
    setFormData({
      name: customer.name,
      phone: customer.phone,
      email: customer.email || '',
      address: customer.address || '',
      notes: customer.notes || '',
      ...comoAFormulario(customer.comoNosConocio)
    });
    setShowModal(true);
  };

  const handleDelete = async (id) => {
    setDeleteCustomerId(id);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    try {
      await customersAPI.delete(deleteCustomerId);
      toast.success('Cliente desactivado correctamente');
      fetchCustomers();
    } catch (error) {
      toast.error('Error al desactivar cliente');
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      phone: '',
      email: '',
      address: '',
      notes: '', comoNosConocio: '', comoOtro: ''
    });
  };

  const fetchCustomerSales = async (customerId) => {
    if (customerSales[customerId] || loadingSales[customerId]) return;
    
    setLoadingSales(prev => ({ ...prev, [customerId]: true }));
    try {
      const response = await salesAPI.getAll({ customer: customerId });
      setCustomerSales(prev => ({ ...prev, [customerId]: response.data.data }));
    } catch (error) {
      console.error('Error al cargar ventas de cliente:', error);
      setCustomerSales(prev => ({ ...prev, [customerId]: [] }));
    } finally {
      setLoadingSales(prev => ({ ...prev, [customerId]: false }));
    }
  };

  const toggleExpand = (customerId) => {
    if (expandedCustomerId === customerId) {
      setExpandedCustomerId(null);
    } else {
      setExpandedCustomerId(customerId);
      fetchCustomerSales(customerId);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <Skeleton variant="title" className="w-48" />
            <Skeleton variant="text" className="w-64 mt-2" />
          </div>
          <Skeleton variant="button" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-dark-text">Clientes</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-dark-textSecondary">
            Gestiona la información de tus clientes
          </p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="btn btn-primary btn-md"
        >
          <Plus className="h-4 w-4 mr-2" />
          Nuevo Cliente
        </button>
      </div>

      {/* Search */}
      <div className="card">
        <div className="card-body">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400 dark:text-dark-textSecondary" />
            <input
              type="text"
              placeholder="Buscar clientes..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="form-input pl-10"
            />
          </div>
        </div>
      </div>

      {/* Customers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {customers.map((customer) => (
          <div key={customer._id} className="card cursor-pointer" onDoubleClick={alDobleClic(() => handleEdit(customer))} title={TITULO_DOBLE_CLIC}>
            <div className="card-body">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <h3 className="text-lg font-medium text-gray-900 dark:text-dark-text">{customer.name}</h3>
                  {customer.puntos?.saldo > 0 && (<span className="badge badge-info mt-1 inline-flex items-center gap-1"><Star className="h-3 w-3" />{customer.puntos.saldo} pts</span>)}
                  <div className="mt-2 space-y-1">
                    <div className="flex items-center text-sm text-gray-600 dark:text-dark-textSecondary">
                      <Phone className="h-4 w-4 mr-2" />
                      {customer.phone}
                    </div>
                    {customer.email && (
                      <div className="flex items-center text-sm text-gray-600 dark:text-dark-textSecondary">
                        <Mail className="h-4 w-4 mr-2" />
                        {customer.email}
                      </div>
                    )}
                    {customer.address && (
                      <div className="flex items-center text-sm text-gray-600 dark:text-dark-textSecondary">
                        <MapPin className="h-4 w-4 mr-2" />
                        {customer.address}
                      </div>
                    )}
                  </div>
                  {customer.notes && (
                    <p className="mt-2 text-sm text-gray-500 dark:text-dark-textSecondary">{customer.notes}</p>
                  )}
                  {customer.comoNosConocio && (
                    <p className="mt-1 text-xs text-gray-500 dark:text-dark-textSecondary">Nos conoció por: {customer.comoNosConocio}</p>
                  )}
                  {customer.mascotas && customer.mascotas.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-gray-200 dark:border-dark-border">
                      <div className="flex items-center text-sm font-medium text-gray-700 dark:text-dark-textSecondary mb-2">
                        <Users className="h-4 w-4 mr-2" />
                        Mascotas ({customer.mascotas.length})
                      </div>
                      <div className="space-y-1">
                        {customer.mascotas.map((mascota) => (
                          <div key={mascota._id} className="text-xs text-gray-600 dark:text-dark-textSecondary flex items-center">
                            <span className="mr-2">•</span>
                            {mascota.name} ({mascota.type} - {mascota.breed})
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => setPuntosDe(customer)}
                    className="text-violet-600 hover:text-violet-800"
                    title="Puntos"
                    aria-label="Puntos"
                  >
                    <Star className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => toggleExpand(customer._id)}
                    className="text-brand-burgundy hover:text-primary-900"
                    title="Ver historial de ventas"
                  >
                    {expandedCustomerId === customer._id ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    onClick={() => handleEdit(customer)}
                    className="text-brand-burgundy hover:text-primary-900"
                  >
                    <Edit className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(customer._id)}
                    className="text-danger-600 hover:text-danger-900"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Sales History */}
              {expandedCustomerId === customer._id && (
                <div className="mt-4 pt-4 border-t border-gray-200 dark:border-dark-border">
                  <h4 className="font-medium text-gray-900 dark:text-dark-text mb-3 flex items-center">
                    <ShoppingCart className="h-4 w-4 mr-2" />
                    Historial de Ventas
                  </h4>
                  {loadingSales[customer._id] ? (
                    <div className="text-sm text-gray-500 dark:text-dark-textSecondary">Cargando ventas...</div>
                  ) : customerSales[customer._id]?.length > 0 ? (
                    <div className="space-y-2">
                      {customerSales[customer._id].map((sale) => (
                        <div key={sale._id} className="text-sm bg-gray-50 dark:bg-dark-surface p-2 rounded">
                          <div className="flex justify-between">
                            <span className="font-medium">
                              {formatCalendarDate(sale.date)}
                            </span>
                            <span className="text-gray-600 dark:text-dark-textSecondary">
                              ${sale.total?.toFixed(2) || '0.00'}
                            </span>
                          </div>
                          <div className="text-gray-500 dark:text-dark-textSecondary text-xs">
                            {sale.items?.map((item, idx) => (
                              <span key={idx}>
                                {item.quantity}x {item.item?.name || 'Producto'}
                                {idx < sale.items.length - 1 && ', '}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-sm text-gray-500 dark:text-dark-textSecondary">No hay ventas registradas</div>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {customers.length === 0 && (
        <div className="text-center py-8">
          <Users className="h-12 w-12 text-gray-400 dark:text-dark-textSecondary mx-auto mb-4" />
          <p className="text-gray-500 dark:text-dark-textSecondary">No se encontraron clientes</p>
        </div>
      )}

      <Pagination
        pagination={pagination}
        onPageChange={(page) => setPagination({ ...pagination, page })}
        onLimitChange={(limit) => setPagination({ ...pagination, limit, page: 1 })}
      />

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="modal-overlay" onClick={() => setShowModal(false)} />
          
          <div className="relative modal-content max-w-lg w-full max-h-[90vh] flex flex-col animate-slide-up">
            {/* Header Sticky */}
            <div className="sticky top-0 bg-white dark:bg-dark-card z-10 p-6 border-b border-gray-200 dark:border-dark-border rounded-t-xl">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-dark-text">
                {editingCustomer ? 'Editar Cliente' : 'Nuevo Cliente'}
              </h3>
            </div>
            
            {/* Contenido Scrolleable */}
            <div className="flex-1 overflow-y-auto p-6">
              <form ref={formRef} onSubmit={handleSubmit}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="form-label">Nombre completo *</label>
                    <input
                      ref={nameInputRef}
                      type="text"
                      required
                      value={formData.name}
                      onChange={(e) => setFormData({...formData, name: e.target.value})}
                      className="form-input"
                    />
                  </div>
                  
                  <div>
                    <label className="form-label">Teléfono *</label>
                    <input
                      type="tel"
                      required
                      value={formData.phone}
                      onChange={(e) => setFormData({...formData, phone: e.target.value})}
                      className="form-input"
                      placeholder="10 dígitos"
                    />
                  </div>
                  
                  <div>
                    <label className="form-label">Email</label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({...formData, email: e.target.value})}
                      className="form-input"
                      placeholder="correo@ejemplo.com"
                    />
                  </div>
                  
                  <div className="md:col-span-2">
                    <label className="form-label">Dirección</label>
                    <textarea
                      value={formData.address}
                      onChange={(e) => setFormData({...formData, address: e.target.value})}
                      className="form-input"
                      rows={2}
                      placeholder="Calle, número, colonia..."
                    />
                  </div>
                  
                  <div className="md:col-span-2">
                    <label className="form-label" htmlFor="como-nos-conocio">¿Cómo nos conociste?</label>
                    <select
                      id="como-nos-conocio"
                      value={formData.comoNosConocio}
                      onChange={(e) => setFormData({ ...formData, comoNosConocio: e.target.value })}
                      className="form-input"
                    >
                      <option value="">Sin especificar</option>
                      {COMO_NOS_CONOCIO.map(o => <option key={o} value={o}>{o}</option>)}
                      <option value={OTRO}>Otro…</option>
                    </select>
                    {formData.comoNosConocio === OTRO && (
                      <input
                        type="text"
                        value={formData.comoOtro}
                        onChange={(e) => setFormData({ ...formData, comoOtro: e.target.value })}
                        className="form-input mt-2"
                        maxLength={100}
                        placeholder="¿Cómo? Ej. volante, evento, radio…"
                        aria-label="Otro: cómo nos conoció"
                      />
                    )}
                  </div>

                  {!editingCustomer && formData.comoNosConocio === RECOMENDACION && (
                    <div className="md:col-span-2">
                      <label className="form-label">¿Quién lo recomendó? (opcional)</label>
                      <BuscarCliente value={recomendadoPor} onChange={setRecomendadoPor} ariaLabel="Cliente que lo recomendó" />
                      <p className="text-xs text-gray-500 mt-1">Con su primera compra, él y quien lo recomendó ganan 5 puntos.</p>
                    </div>
                  )}

                  <div className="md:col-span-2">
                    <label className="form-label">Notas</label>
                    <textarea
                      value={formData.notes}
                      onChange={(e) => setFormData({...formData, notes: e.target.value})}
                      className="form-input"
                      rows={3}
                      placeholder="Notas adicionales..."
                    />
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
                  {editingCustomer ? 'Actualizar' : 'Crear'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {puntosDe && <PuntosClienteModal cliente={puntosDe} onClose={() => { setPuntosDe(null); fetchCustomers(); }} />}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeleteModal}
        onClose={() => {
          setShowDeleteModal(false);
          setDeleteCustomerId(null);
        }}
        onConfirm={confirmDelete}
        title="Desactivar cliente"
        message="¿Estás seguro de que deseas desactivar este cliente? Esta acción se puede deshacer más tarde."
        confirmText="Desactivar"
        type="danger"
      />
    </div>
  );
};

export default Customers;
