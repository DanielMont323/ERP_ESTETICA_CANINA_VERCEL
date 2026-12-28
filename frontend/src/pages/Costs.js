import React, { useState, useEffect, useRef } from 'react';
import { useKeyboardFormNavigation } from '../hooks/useKeyboardFormNavigation';
import { costsAPI } from '../services/api';
import { hoyTepicISO } from '../helpers/dateUtils';
import { etiqueta } from '../helpers/etiquetas';
import toast from 'react-hot-toast';
import { alDobleClic, TITULO_DOBLE_CLIC } from '../helpers/dobleClic';
import { SkeletonTable } from '../components/Skeleton';
import ConfirmModal from '../components/ConfirmModal';
import Pagination from '../components/Pagination';
import {
  Plus,
  Edit,
  Trash2,
  Search
} from 'lucide-react';

const Costs = () => {
  const [costs, setCosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [dateRange, setDateRange] = useState({
    startDate: '',
    endDate: ''
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    pages: 0
  });
  const [showModal, setShowModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteCostId, setDeleteCostId] = useState(null);
  const [editingCost, setEditingCost] = useState(null);
  const [formData, setFormData] = useState({
    description: '',
    category: 'renta',
    type: 'fijo',
    amount: 0,
    date: hoyTepicISO(),
    frequency: 'único'
  });

  // Teclado numérico: + pasa al siguiente campo y - regresa al anterior
  const formRef = useRef(null);
  useKeyboardFormNavigation(formRef, showModal);

  useEffect(() => {
    fetchCosts();
  }, [pagination.page, pagination.limit]);

  const fetchCosts = async () => {
    try {
      const params = {
        page: pagination.page,
        limit: pagination.limit
      };
      
      // Agregar filtros de fecha si existen
      if (dateRange.startDate) {
        params.startDate = dateRange.startDate;
      }
      if (dateRange.endDate) {
        params.endDate = dateRange.endDate;
      }
      
      const response = await costsAPI.getAll(params);
      setCosts(response.data.data);
      setPagination(response.data.pagination || pagination);
    } catch (error) {
      toast.error('Error al cargar costos');
    } finally {
      setLoading(false);
    }
  };

  const handleFilterByDate = () => {
    setPagination({ ...pagination, page: 1 });
    fetchCosts();
  };

  const handleClearFilters = () => {
    setDateRange({ startDate: '', endDate: '' });
    setPagination({ ...pagination, page: 1 });
    fetchCosts();
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN'
    }).format(amount);
  };

  const formatDate = (date) => {
    if (!date) return '';
    const d = new Date(date);
    const day = String(d.getUTCDate()).padStart(2, '0');
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    const year = d.getUTCFullYear();
    return `${day}/${month}/${year}`;
  };

  const handleCreateCost = () => {
    setEditingCost(null);
    setFormData({
      description: '',
      category: 'renta',
      type: 'fijo',
      amount: 0,
      date: hoyTepicISO(),
      frequency: 'único'
    });
    setShowModal(true);
  };

  const handleEditCost = (cost) => {
    setEditingCost(cost);
    setFormData({
      description: cost.description,
      category: cost.category,
      type: cost.type,
      amount: cost.amount,
      date: new Date(cost.date).toISOString().split('T')[0],
      frequency: cost.frequency
    });
    setShowModal(true);
  };

  const handleDeleteCost = async (costId) => {
    setDeleteCostId(costId);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    try {
      await costsAPI.delete(deleteCostId);
      toast.success('Costo eliminado correctamente');
      fetchCosts();
    } catch (error) {
      toast.error('Error al eliminar costo');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingCost) {
        await costsAPI.update(editingCost._id, formData);
        toast.success('Costo actualizado correctamente');
      } else {
        await costsAPI.create(formData);
        toast.success('Costo creado correctamente');
      }
      setShowModal(false);
      fetchCosts();
    } catch (error) {
      toast.error('Error al guardar costo');
    }
  };

  if (loading) {
    return <SkeletonTable rows={5} columns={7} />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-500 dark:text-dark-textSecondary dark:text-dark-text">Costos</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-dark-textSecondary">
            Gestiona los costos fijos y variables del negocio
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-full sm:w-64">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400 dark:text-dark-textSecondary" />
              <input
                type="text"
                placeholder="Buscar costos..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="form-input pl-10"
              />
            </div>
          </div>
          <button onClick={handleCreateCost} className="btn btn-primary btn-md">
            <Plus className="h-4 w-4 mr-2" />
            Nuevo Costo
          </button>
        </div>
      </div>

      {/* Date Filters */}
      <div className="card">
        <div className="flex flex-col sm:flex-row gap-4 items-end">
          <div className="flex-1">
            <label className="form-label">Desde</label>
            <input
              type="date"
              value={dateRange.startDate}
              onChange={(e) => setDateRange({ ...dateRange, startDate: e.target.value })}
              className="form-input"
            />
          </div>
          <div className="flex-1">
            <label className="form-label">Hasta</label>
            <input
              type="date"
              value={dateRange.endDate}
              onChange={(e) => setDateRange({ ...dateRange, endDate: e.target.value })}
              min={dateRange.startDate}
              className="form-input"
            />
          </div>
          <div className="flex gap-2">
            <button onClick={handleFilterByDate} className="btn btn-primary btn-md">
              Filtrar
            </button>
            <button onClick={handleClearFilters} className="btn btn-secondary btn-md">
              Limpiar
            </button>
          </div>
        </div>
      </div>

      {/* Costs Table */}
      <div className="card">
        <div className="table-container">
          <table className="table table-responsive">
            <thead>
              <tr>
                <th>Descripción</th>
                <th>Categoría</th>
                <th>Tipo</th>
                <th>Monto</th>
                <th>Fecha</th>
                <th>Frecuencia</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {costs.filter(cost =>
                cost.description?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                cost.category?.toLowerCase().includes(searchTerm.toLowerCase())
              ).length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-8 text-center text-gray-500 dark:text-dark-textSecondary">
                    {dateRange.startDate || dateRange.endDate 
                      ? 'No hay costos registrados en el periodo seleccionado' 
                      : 'No hay costos registrados'}
                  </td>
                </tr>
              ) : (
                costs.filter(cost =>
                  cost.description?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                  cost.category?.toLowerCase().includes(searchTerm.toLowerCase())
                ).map((cost, index) => (
                  <tr key={cost._id} className="table-row-divider cursor-pointer" onDoubleClick={alDobleClic(() => handleEditCost(cost))} title={TITULO_DOBLE_CLIC}>
                    <td className="py-4 font-medium">{cost.description}</td>
                    <td className="py-4">
                      <span className="capitalize badge badge-info">
                        {etiqueta(cost.category)}
                      </span>
                    </td>
                    <td className="py-4">
                      <span className={`capitalize badge badge-${
                        cost.type === 'fijo' ? 'success' : 'warning'
                      }`}>
                        {etiqueta(cost.type)}
                      </span>
                    </td>
                    <td className="py-4 text-right font-medium">
                      {formatCurrency(cost.amount)}
                    </td>
                    <td className="py-4">
                      {formatDate(cost.date)}
                    </td>
                    <td className="py-4">
                      <span className="capitalize">{cost.frequency}</span>
                    </td>
                    <td className="py-4">
                      <div className="flex items-center space-x-2">
                        <button 
                          onClick={() => handleEditCost(cost)}
                          className="text-brand-burgundy hover:text-primary-900"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button 
                          onClick={() => handleDeleteCost(cost._id)}
                          className="text-danger-600 hover:text-danger-900"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          
          <Pagination
            pagination={pagination}
            onPageChange={(page) => setPagination({ ...pagination, page })}
            onLimitChange={(limit) => setPagination({ ...pagination, limit, page: 1 })}
          />
        </div>
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          <div className="flex items-center justify-center min-h-screen px-4">
            <div className="modal-overlay" onClick={() => setShowModal(false)} />
            
            <div className="relative modal-content max-w-md w-full sm:max-w-md p-6 animate-slide-up">
              <h3 className="text-lg font-semibold text-gray-500 dark:text-dark-textSecondary dark:text-dark-text mb-4">
                {editingCost ? 'Editar Costo' : 'Nuevo Costo'}
              </h3>
              <form ref={formRef} onSubmit={handleSubmit} className="mt-4 space-y-4">
                <div>
                  <label className="form-label">Descripción</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={formData.description}
                    onChange={(e) => setFormData({...formData, description: e.target.value})}
                    className="form-input"
                  />
                </div>
                <div>
                  <label className="form-label">Categoría</label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({...formData, category: e.target.value})}
                    className="form-input"
                  >
                    <option value="renta">Renta</option>
                    <option value="servicios">Servicios</option>
                    <option value="nomina">Nómina</option>
                    <option value="materiales">Materiales</option>
                    <option value="marketing">Marketing</option>
                    <option value="mantenimiento">Mantenimiento</option>
                    <option value="impuestos">Impuestos</option>
                    <option value="otros">Otros</option>
                  </select>
                </div>
                <div>
                  <label className="form-label">Tipo</label>
                  <select
                    value={formData.type}
                    onChange={(e) => setFormData({...formData, type: e.target.value})}
                    className="form-input"
                  >
                    <option value="fijo">Fijo</option>
                    <option value="variable">Variable</option>
                  </select>
                </div>
                <div>
                  <label className="form-label">Monto</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={formData.amount}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setFormData({...formData, amount: parseFloat(e.target.value)})}
                    className="form-input"
                  />
                </div>
                <div>
                  <label className="form-label">Fecha</label>
                  <input
                    type="date"
                    required
                    value={formData.date}
                    onChange={(e) => setFormData({...formData, date: e.target.value})}
                    className="form-input"
                  />
                </div>
                <div>
                  <label className="form-label">Frecuencia</label>
                  <select
                    value={formData.frequency}
                    onChange={(e) => setFormData({...formData, frequency: e.target.value})}
                    className="form-input"
                  >
                    <option value="único">Único</option>
                    <option value="mensual">Mensual</option>
                    <option value="bimestral">Bimestral (cada 2 meses)</option>
                    <option value="anual">Anual</option>
                  </select>
                </div>
                <div className="flex justify-end space-x-2">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="btn btn-secondary btn-md"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary btn-md"
                  >
                    {editingCost ? 'Actualizar' : 'Crear'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeleteModal}
        onClose={() => {
          setShowDeleteModal(false);
          setDeleteCostId(null);
        }}
        onConfirm={confirmDelete}
        title="Eliminar costo"
        message="¿Estás seguro de que deseas eliminar este costo? Esta acción no se puede deshacer."
        confirmText="Eliminar"
        type="danger"
      />
    </div>
  );
};

export default Costs;
