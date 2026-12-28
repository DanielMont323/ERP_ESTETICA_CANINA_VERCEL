import React, { useState, useEffect, useCallback } from 'react';
import { remindersAPI } from '../services/api';
import { hoyTepicISO, formatCalendarDate } from '../helpers/dateUtils';
import { estadoActual, avisarCambioRecordatorios } from '../helpers/alertasRecordatorios';
import { etiqueta } from '../helpers/etiquetas';
import toast from 'react-hot-toast';
import { alDobleClic, TITULO_DOBLE_CLIC } from '../helpers/dobleClic';
import { Skeleton, SkeletonCard } from '../components/Skeleton';
import ConfirmModal from '../components/ConfirmModal';
import DetallePagoModal from '../components/DetallePagoModal';
import CompletarDosisModal from '../components/CompletarDosisModal';
import RegistrarGastoModal from '../components/RegistrarGastoModal';
import AtenderCaducidadModal from '../components/AtenderCaducidadModal';
import CancelarGastoModal from '../components/CancelarGastoModal';
import { grupoAviso, mensajeAviso, enlaceWhatsapp, abrirWhatsapp, fechaCarnet } from '../helpers/avisoWhatsapp';
import {
  Plus,
  Calendar,
  CheckCircle,
  Edit,
  Trash2,
  Search,
  UserCheck,
  CalendarClock,
  Receipt,
  DollarSign,
  ClipboardCheck,
  MessageCircle,
  CalendarCheck,
  BellOff,
  RotateCcw
} from 'lucide-react';

// Para reutilizar el formulario de edición de siempre con un elemento de la bandeja
const aFormulario = (i) => ({ _id: i.recordatorioId, title: i.titulo, description: i.descripcion, type: i.tipo, priority: i.prioridad, date: i.fecha, status: i.status });

// Se le avisó al dueño (WhatsApp o "Dueño notificado")
const notificado = (i) => Boolean(i.avisosWhatsapp || i.duenoNotificado);
// Avisado y su fecha todavía no llega: se oculta de la vista principal hasta que vuelva a tocar
// (al cumplirse la semana sin respuesta, o el día de la cita confirmada). Se ven en "Dueños notificados".
const esperandoRespuesta = (i, hoy) => notificado(i) && estadoActual(i, hoy) === 'pendiente';

const ESTILO_ESTADO = {
  retrasado: { texto: 'Retrasado', badge: 'badge-danger', borde: 'border-l-4 border-l-danger-500' },
  hoy: { texto: 'Hoy', badge: 'badge-warning', borde: 'border-l-4 border-l-warning-500' },
  pendiente: { texto: 'Pendiente', badge: 'badge-info', borde: 'border-l-4 border-l-transparent' },
  completado: { texto: 'Completado', badge: 'badge-gray', borde: 'border-l-4 border-l-transparent opacity-80' }
};
const TIPOS = [
  { id: 'todos', texto: 'Todos los tipos' },
  { id: 'pago', texto: 'Pagos' },
  { id: 'vacunas', texto: 'Vacunas y desparasitantes' },
  { id: 'puntos', texto: 'Puntos por vencer' },
  { id: 'gastos', texto: 'Gastos por pagar' },
  { id: 'caducidad', texto: 'Productos por caducar' },
  { id: 'otros', texto: 'Otros' },
  { id: 'notificados', texto: 'Dueños notificados' }
];
const VISTAS = [
  { id: 'pendientes', texto: 'Pendientes' },
  { id: 'completados', texto: 'Completados' },
  { id: 'todos', texto: 'Todos' }
];
// completedAt y los avisos se guardan como instante real → se muestran en hora de Tepic
const fechaHora = (f) => (f ? new Date(f).toLocaleString('es-MX', {
  timeZone: 'America/Mazatlan', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
}) : '');
const textoCompletado = (c) => {
  if (!c) return '';
  if (c.motivo === 'siguiente_dosis_aplicada') return `Se aplicó la siguiente dosis el ${formatCalendarDate(c.fecha)}`;
  if (c.motivo === 'cuenta_pagada') return `Se completó solo al pagar la cuenta${c.fecha ? ` · ${fechaHora(c.fecha)}` : ''}`;
  if (c.motivo === 'cuenta_cancelada') return `Se completó solo al cancelar la cuenta${c.fecha ? ` · ${fechaHora(c.fecha)}` : ''}`;
  return `Completado${c.fecha ? ` el ${fechaHora(c.fecha)}` : ''}${c.nombre ? ` por ${c.nombre}` : ''}`;
};

const Bandeja = ({ items, ocultos = 0, onAtenderCaducidad, todos = [], onAvisar, onConfirmar, conteo, vista, setVista, filtroTipo, setFiltroTipo, hoy, onCompletar, onNotificar, onReagendar, onEditar, onVerPago, onEliminar, onRegistrarGasto, onCancelarGasto, ocupado }) => (
  <div className="space-y-4">
    <div className="flex flex-col md:flex-row md:items-center gap-3">
      <div className="inline-flex rounded-lg border border-gray-200 dark:border-dark-border overflow-hidden" role="tablist" aria-label="Ver recordatorios">
        {VISTAS.map(v => (
          <button
            key={v.id}
            role="tab"
            aria-selected={vista === v.id}
            onClick={() => setVista(v.id)}
            className={`px-3 py-1.5 text-sm font-medium ${vista === v.id ? 'bg-brand-burgundy text-white' : 'bg-white dark:bg-dark-card text-gray-700 dark:text-dark-textSecondary hover:bg-gray-50'}`}
          >
            {v.texto}
          </button>
        ))}
      </div>
      <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)} className="form-input md:w-60" aria-label="Tipo de recordatorio">
        {TIPOS.map(t => <option key={t.id} value={t.id}>{t.texto}</option>)}
      </select>
      {vista !== 'completados' && (
        <p className="text-sm text-gray-600 dark:text-dark-textSecondary md:ml-auto">
          <span className="text-danger-600 font-semibold">{conteo.retrasado} retrasados</span>
          {' · '}<span className="text-warning-700 font-semibold">{conteo.hoy} para hoy</span>
          {' · '}{conteo.pendiente} próximos
        </p>
      )}
    </div>
    {ocultos > 0 && (
      <p className="text-sm text-gray-600 dark:text-dark-textSecondary bg-success-50 dark:bg-transparent rounded px-3 py-2" data-ocultos>
        {ocultos} {ocultos === 1 ? 'recordatorio oculto: ya se avisó al dueño y espera respuesta' : 'recordatorios ocultos: ya se avisó al dueño y esperan respuesta'}. Vuelven a aparecer cuando les toque.{' '}
        <button type="button" onClick={() => setFiltroTipo('notificados')} className="text-brand-burgundy font-medium underline">Ver dueños notificados</button>
      </p>
    )}

    {items.length === 0 ? (
      <div className="text-center py-10 text-gray-500 dark:text-dark-textSecondary">
        {filtroTipo === 'notificados' ? 'No hay dueños notificados' : vista === 'completados' ? 'No hay recordatorios completados' : 'No hay recordatorios pendientes 🎉'}
      </div>
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map(item => {
          const estado = estadoActual(item, hoy);
          const e = ESTILO_ESTADO[estado];
          const manual = item.origen === 'manual';
          const pendiente = estado !== 'completado';
          const grupo = item.origen === 'carnet' && pendiente ? grupoAviso(item, todos) : [item];
          const junto = grupo.filter(g => g.id !== item.id);
          return (
            <div
              key={item.id}
              className={`card ${e.borde} ${manual ? 'cursor-pointer' : ''}`}
              onDoubleClick={manual && !item.caducidadAtendida && !item.gastoCancelado ? alDobleClic(() => (item.tipo === 'pago' ? onVerPago(item) : onEditar(item.original))) : undefined}
              title={manual && !item.caducidadAtendida && !item.gastoCancelado ? (item.tipo === 'pago' ? 'Doble clic para ver la compra y la cuenta por pagar' : TITULO_DOBLE_CLIC) : undefined}
              data-estado={estado}
            >
              <div className="card-body space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-base font-medium text-gray-800 dark:text-dark-text">{item.titulo}</h3>
                  <span className={`badge ${e.badge} shrink-0`}>{item.origen === 'caducidad' && estado === 'retrasado' ? 'Caducado' : item.gastoCancelado ? 'Cancelado' : e.texto}</span>
                </div>
                {item.descripcion && <p className="text-sm text-gray-600 dark:text-dark-textSecondary">{item.descripcion}</p>}
                {item.dueno?.telefono && pendiente && (
                  <p className="text-sm text-gray-600 dark:text-dark-textSecondary">Tel. dueño: <a className="text-brand-burgundy" href={`tel:${item.dueno.telefono}`}>{item.dueno.telefono}</a></p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-dark-textSecondary">
                  <span className="inline-flex items-center">
                    <Calendar className="h-4 w-4 mr-1" />
                    {item.origen === 'carnet' && item.reagendado ? 'Recordatorio: ' : item.origen === 'carnet' ? 'Próxima dosis: ' : item.origen === 'puntos' ? 'Se reinician: ' : item.origen === 'gasto' ? 'Toca pagar: ' : item.origen === 'caducidad' ? (item.producto?.caducado ? 'Caducó: ' : 'Caduca: ') : ''}{formatCalendarDate(item.fecha)}
                  </span>
                  <span className="badge badge-gray">{item.origen === 'gasto' || item.gastoCancelado ? 'Gasto' : item.origen === 'caducidad' ? 'Caducidad' : etiqueta(item.tipo)}</span>
                  {manual && item.prioridad && <span className="badge badge-gray">Prioridad {item.prioridad}</span>}
                </div>
                {item.origen === 'carnet' && item.reagendado && (
                  <p className="text-sm text-gray-600 dark:text-dark-textSecondary">Fecha en el carnet: {formatCalendarDate(fechaCarnet(item))}</p>
                )}
                {item.reagendado && !(item.avisosWhatsapp && item.reagendado.nota === item.avisosWhatsapp.ultimo.nota) && (
                  <p className="text-xs flex items-start gap-1 text-primary-800 bg-primary-50 dark:bg-transparent rounded px-2 py-1">
                    <CalendarClock className="h-3.5 w-3.5 shrink-0 mt-px" />
                    Reagendado{item.reagendado.veces > 1 ? ` (${item.reagendado.veces} veces)` : ''}: era el {formatCalendarDate(item.reagendado.anterior)}{item.reagendado.nombre ? ` · por ${item.reagendado.nombre}` : ''}{item.reagendado.nota ? ` · ${item.reagendado.nota}` : ''}
                  </p>
                )}
                {item.avisosWhatsapp && (
                  <p className="text-xs flex items-start gap-1 text-success-700 bg-success-50 rounded px-2 py-1" data-aviso-whatsapp>
                    <MessageCircle className="h-3.5 w-3.5 shrink-0 mt-px" />
                    Avisado por WhatsApp{item.avisosWhatsapp.veces > 1 ? ` (${item.avisosWhatsapp.veces} veces)` : ''} el {fechaHora(item.avisosWhatsapp.ultimo.en)}{item.avisosWhatsapp.ultimo.nombre ? ` por ${item.avisosWhatsapp.ultimo.nombre}` : ''}{pendiente && item.reagendado?.nota === item.avisosWhatsapp.ultimo.nota ? (estado === 'pendiente' ? ` · si no confirma, vuelve a aparecer el ${formatCalendarDate(item.fecha)}` : ' · sin respuesta: toca volver a avisar') : ''}
                  </p>
                )}
                {item.duenoNotificado && !item.avisosWhatsapp && (
                  <p className="text-xs inline-flex items-center gap-1 text-success-700 bg-success-50 rounded px-2 py-1">
                    <UserCheck className="h-3.5 w-3.5" />
                    Dueño notificado el {fechaHora(item.duenoNotificado.fecha)}{item.duenoNotificado.nombre ? ` por ${item.duenoNotificado.nombre}` : ''}
                  </p>
                )}
                {!pendiente && <p className="text-xs text-gray-500 dark:text-dark-textSecondary">{item.gastoCancelado ? textoCompletado(item.completado).replace(/^Completado/, 'Cancelado') : item.caducidadAtendida ? textoCompletado(item.completado).replace(/^Completado/, 'Atendido') : textoCompletado(item.completado)}</p>}

                {junto.length > 0 && (
                  <p className="text-xs text-gray-500 dark:text-dark-textSecondary">Se avisa en el mismo mensaje junto con: {junto.map(g => g.titulo).join(', ')}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {/* Puntos por vencer: es solo un aviso; desaparece solo cuando el saldo se reinicia */}
                  {/* Gasto por pagar: se quita al registrar el pago en Costos, o con "Cancelar aviso" si no toca pagarlo */}
                  {pendiente && item.origen === 'gasto' && (
                    <button onClick={() => onRegistrarGasto(item)} className="btn btn-sm btn-success inline-flex items-center gap-1">
                      <DollarSign className="h-4 w-4" /> Registrar pago
                    </button>
                  )}
                  {pendiente && item.origen === 'gasto' && (
                    <button onClick={() => onCancelarGasto(item)} className="btn btn-sm btn-secondary inline-flex items-center gap-1" title="Quitar este aviso sin registrar ningún pago">
                      <BellOff className="h-4 w-4" /> Cancelar aviso
                    </button>
                  )}
                  {item.gastoCancelado && (
                    <button onClick={() => onEliminar(item.recordatorioId)} className="btn btn-sm btn-secondary inline-flex items-center gap-1" title="Deshacer la cancelación">
                      <RotateCcw className="h-4 w-4" /> Volver a avisar
                    </button>
                  )}
                  {/* Caducidad: se quita sola al vender o dar de baja las piezas, o con "Atender" y una nota de qué se hizo */}
                  {pendiente && item.origen === 'caducidad' && (
                    <button onClick={() => onAtenderCaducidad(item)} className="btn btn-sm btn-success inline-flex items-center gap-1" title="Escribir qué se hizo con el producto y quitar el aviso">
                      <ClipboardCheck className="h-4 w-4" /> Atender
                    </button>
                  )}
                  {pendiente && !['puntos', 'gasto', 'caducidad'].includes(item.origen) && (
                    <button onClick={() => onCompletar(item)} disabled={ocupado === item.id} className="btn btn-sm btn-success inline-flex items-center gap-1">
                      <CheckCircle className="h-4 w-4" /> Completar
                    </button>
                  )}
                  {pendiente && item.origen === 'carnet' && (
                    <button
                      onClick={() => onAvisar(grupo)}
                      disabled={ocupado === item.id || !enlaceWhatsapp(item.dueno?.telefono, '')}
                      className="btn btn-sm btn-success inline-flex items-center gap-1"
                      title={enlaceWhatsapp(item.dueno?.telefono, '') ? 'Abre la app de WhatsApp con el mensaje para el dueño. El recordatorio vuelve a aparecer en 1 semana si no confirma.' : 'El dueño no tiene un teléfono válido registrado'}
                    >
                      <MessageCircle className="h-4 w-4" /> Notificar cliente
                    </button>
                  )}
                  {pendiente && item.origen === 'carnet' && (item.avisosWhatsapp || item.duenoNotificado) && (
                    <button onClick={() => onConfirmar(grupo)} disabled={ocupado === item.id} className="btn btn-sm btn-primary inline-flex items-center gap-1" title="El dueño confirmó: poner la fecha de la cita">
                      <CalendarCheck className="h-4 w-4" /> Confirmó cita
                    </button>
                  )}
                  {pendiente && item.origen !== 'carnet' && item.puedeNotificarDueno && !item.duenoNotificado && (
                    <button onClick={() => onNotificar(item)} disabled={ocupado === item.id} className="btn btn-sm btn-secondary inline-flex items-center gap-1" title="Registra que ya se le avisó al dueño. El recordatorio sigue pendiente.">
                      <UserCheck className="h-4 w-4" /> Dueño notificado
                    </button>
                  )}
                  {pendiente && item.origen === 'carnet' && (
                    <button onClick={() => onReagendar(item)} disabled={ocupado === item.id} className="btn btn-sm btn-secondary inline-flex items-center gap-1" title="Cambiar la fecha del recordatorio. Sigue pendiente.">
                      <CalendarClock className="h-4 w-4" /> Reagendar
                    </button>
                  )}
                  {manual && !item.gastoCancelado && (
                    <span className="ml-auto flex items-center gap-2">
                      {item.tipo === 'pago' && (
                        <button onClick={() => onVerPago(item)} className="text-gray-600 hover:text-gray-900" title="Ver compra y cuenta por pagar" aria-label="Ver compra y cuenta por pagar">
                          <Receipt className="h-4 w-4" />
                        </button>
                      )}
                      {!item.caducidadAtendida && (
                        <button onClick={() => onEditar(item.original)} className="text-brand-burgundy hover:text-primary-900" title="Editar" aria-label="Editar">
                          <Edit className="h-4 w-4" />
                        </button>
                      )}
                      <button onClick={() => onEliminar(item.recordatorioId)} className="text-danger-600 hover:text-danger-900" title="Eliminar" aria-label="Eliminar">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    )}
  </div>
);

const Reminders = () => {
  const [bandeja, setBandeja] = useState({ items: [], conteo: { retrasado: 0, hoy: 0, pendiente: 0, completado: 0 } });
  const [vista, setVista] = useState('pendientes');
  const [filtroTipo, setFiltroTipo] = useState('todos');
  const [ocupado, setOcupado] = useState(null);
  const [detallePago, setDetallePago] = useState(null);
  const [completarDosis, setCompletarDosis] = useState(null);
  const [registrarGasto, setRegistrarGasto] = useState(null);
  const [atenderCaducidad, setAtenderCaducidad] = useState(null);
  const [cancelarGasto, setCancelarGasto] = useState(null);
  const [hoy, setHoy] = useState(hoyTepicISO());
  const [automaticReminders, setAutomaticReminders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showAutomatic, setShowAutomatic] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteReminderId, setDeleteReminderId] = useState(null);
  const [editingReminder, setEditingReminder] = useState(null);
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    type: 'pago',
    priority: 'media',
    date: hoyTepicISO(),
    status: 'pendiente'
  });

  const fetchReminders = useCallback(async () => {
    try {
      const response = await remindersAPI.getBandeja(vista);
      setBandeja(response.data.data);
    } catch (error) {
      toast.error('Error al cargar recordatorios');
    } finally {
      setLoading(false);
    }
  }, [vista]);

  useEffect(() => { fetchReminders(); }, [fetchReminders]);
  useEffect(() => { fetchAutomaticReminders(); }, []);

  // A medianoche (Tepic) los de ayer pasan a "Retrasado" sin recargar
  useEffect(() => {
    const t = setInterval(() => setHoy(hoyTepicISO()), 60000);
    return () => clearInterval(t);
  }, []);

  const refrescar = () => { fetchReminders(); avisarCambioRecordatorios(); };

  const completar = async (item) => {
    // Vacunas y desparasitaciones del carnet: preguntar si se aplicó (registrarla) o solo cerrar
    if (item.origen === 'carnet') { setCompletarDosis(item); return; }
    setOcupado(item.id);
    try {
      if (item.origen === 'carnet') await remindersAPI.atenderCarnet(item.carnetId, item.aplicacionId);
      else await remindersAPI.complete(item.recordatorioId);
      toast.success(vista === 'pendientes' ? 'Completado. Lo encuentras en "Completados".' : 'Recordatorio completado');
      refrescar();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al completar recordatorio');
      refrescar();
    } finally {
      setOcupado(null);
    }
  };

  const notificar = async (item) => {
    setOcupado(item.id);
    try {
      if (item.origen === 'carnet') await remindersAPI.notificarDuenoCarnet(item.carnetId, item.aplicacionId);
      else await remindersAPI.notificarDueno(item.recordatorioId);
      toast.success('Aviso al dueño registrado. El recordatorio sigue pendiente.');
      refrescar();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al registrar el aviso');
      refrescar();
    } finally {
      setOcupado(null);
    }
  };

  // "Notificar cliente": abre WhatsApp con el mensaje (vacuna y desparasitación del mismo día juntas)
  // y registra el aviso; el recordatorio se reagenda solo a 1 semana para volver a aparecer si no confirma.
  const avisarWhatsapp = async (grupo) => {
    const item = grupo[0];
    const url = enlaceWhatsapp(item.dueno?.telefono, mensajeAviso(grupo));
    if (!url) { toast.error('El dueño no tiene un teléfono válido registrado'); return; }
    abrirWhatsapp(url); // abre la app de WhatsApp desde la misma pestaña (en el clic, para que el navegador lo permita)
    setOcupado(item.id);
    try {
      const r = await remindersAPI.avisarWhatsapp(grupo.map(g => ({ carnetId: g.carnetId, aplicacionId: g.aplicacionId })));
      toast.success(`Aviso registrado. Si no confirma, vuelve a aparecer el ${formatCalendarDate(r.data.data.vuelveAAparecer)}`);
      refrescar();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error al registrar el aviso');
      refrescar();
    } finally {
      setOcupado(null);
    }
  };

  const texto = searchTerm.trim().toLowerCase();
  const bandejaFiltrada = (bandeja.items || [])
    .filter(i => filtroTipo === 'todos'
      || (filtroTipo === 'pago' && i.tipo === 'pago')
      || (filtroTipo === 'vacunas' && (i.tipo === 'vacuna' || i.tipo === 'desparasitante'))
      || (filtroTipo === 'puntos' && i.tipo === 'puntos')
      || (filtroTipo === 'gastos' && (i.tipo === 'gasto' || i.gastoCancelado))
      || (filtroTipo === 'caducidad' && (i.tipo === 'caducidad' || i.caducidadAtendida))
      || (filtroTipo === 'otros' && !i.caducidadAtendida && !i.gastoCancelado && !['pago', 'vacuna', 'desparasitante', 'puntos', 'gasto', 'caducidad'].includes(i.tipo))
      || (filtroTipo === 'notificados' && notificado(i)))
    .filter(i => !texto || i.titulo?.toLowerCase().includes(texto) || i.descripcion?.toLowerCase().includes(texto))
    .map(i => (i.origen === 'manual' ? { ...i, original: aFormulario(i) } : i));
  // En la vista principal se ocultan los ya avisados que esperan respuesta (salvo en el filtro "Dueños notificados")
  const ocultarAvisados = vista === 'pendientes' && filtroTipo !== 'notificados';
  const ocultos = ocultarAvisados ? bandejaFiltrada.filter(i => esperandoRespuesta(i, hoy)).length : 0;
  const bandejaVisible = ocultarAvisados ? bandejaFiltrada.filter(i => !esperandoRespuesta(i, hoy)) : bandejaFiltrada;
  const conteoVista = { retrasado: 0, hoy: 0, pendiente: 0, completado: 0 };
  bandejaVisible.forEach(i => { conteoVista[estadoActual(i, hoy)] += 1; });

  const fetchAutomaticReminders = async () => {
    try {
      const response = await remindersAPI.getAutomaticAll();
      setAutomaticReminders(response.data.data);
    } catch (error) {
      console.error('Error al cargar recordatorios automáticos:', error);
    }
  };

  const handleCreateReminder = () => {
    setEditingReminder(null);
    setFormData({
      title: '',
      description: '',
      type: 'pago',
      priority: 'media',
      date: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mazatlan' }),
      status: 'pendiente'
    });
    setShowModal(true);
  };

  const handleEditReminder = (reminder) => {
    setEditingReminder(reminder);
    setFormData({
      title: reminder.title,
      description: reminder.description || '',
      type: reminder.type,
      priority: reminder.priority,
      date: new Date(reminder.date).toLocaleDateString('en-CA', { timeZone: 'UTC' }),
      status: reminder.status
    });
    setShowModal(true);
  };

  const handleDeleteReminder = async (reminderId) => {
    setDeleteReminderId(reminderId);
    setShowDeleteModal(true);
  };

  const esDeshacerGasto = Boolean((bandeja.items || []).find(i => i.recordatorioId === deleteReminderId)?.gastoCancelado);

  const confirmDelete = async () => {
    try {
      await remindersAPI.delete(deleteReminderId);
      toast.success(esDeshacerGasto ? 'Listo, se vuelve a avisar de este gasto' : 'Recordatorio eliminado correctamente');
      refrescar();
    } catch (error) {
      toast.error('Error al eliminar recordatorio');
    }
  };

  const getUrgencyColor = (urgency) => {
    switch (urgency) {
      case 'vencida': return 'danger';
      case 'hoy': return 'danger';
      case 'manana': return 'warning';
      case 'proxima': return 'info';
      default: return 'info';
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingReminder) {
        await remindersAPI.update(editingReminder._id, formData);
        toast.success('Recordatorio actualizado correctamente');
      } else {
        await remindersAPI.create(formData);
        toast.success('Recordatorio creado correctamente');
      }
      setShowModal(false);
      refrescar();
    } catch (error) {
      toast.error('Error al guardar recordatorio');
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-700 dark:text-dark-textSecondary dark:text-dark-text">Recordatorios</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-dark-textSecondary">
            Gestiona tus recordatorios y tareas pendientes
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-full sm:w-64">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400 dark:text-dark-textSecondary" />
              <input
                type="text"
                placeholder="Buscar recordatorios..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="form-input pl-10"
              />
            </div>
          </div>
          <button 
            onClick={() => setShowAutomatic(!showAutomatic)}
            className={`btn btn-md ${showAutomatic ? 'btn-primary' : 'btn-secondary'}`}
          >
            {showAutomatic ? 'Ver Manuales' : 'Ver Automáticos'}
          </button>
          <button onClick={handleCreateReminder} className="btn btn-primary btn-md">
            <Plus className="h-4 w-4 mr-2" />
            Nuevo Recordatorio
          </button>
        </div>
      </div>

      {/* Automatic Reminders */}
      {showAutomatic && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-dark-card-50 border border-gray-200 dark:border-dark-border rounded-lg p-4">
            <p className="text-sm text-blue-800">
              <strong>Recordatorios automáticos:</strong> Generados automáticamente desde cuentas por pagar y carnets de vacunación.
            </p>
          </div>
          
          {automaticReminders.length === 0 ? (
            <div className="text-center py-8 text-gray-50 dark:bg-dark-surface0 dark:text-dark-textSecondary">
              No hay recordatorios automáticos pendientes
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {automaticReminders.filter(reminder =>
                reminder.title?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                reminder.description?.toLowerCase().includes(searchTerm.toLowerCase())
              ).map((reminder) => (
                <div key={reminder.id} className="card">
                  <div className="card-body">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <h3 className="text-lg font-medium text-gray-700 dark:text-dark-textSecondary dark:text-dark-text">{reminder.title}</h3>
                        {reminder.description && (
                          <p className="mt-1 text-sm text-gray-600 dark:text-dark-textSecondary">{reminder.description}</p>
                        )}
                        <div className="mt-3 space-y-2">
                          <div className="flex items-center text-sm text-gray-600 dark:text-dark-textSecondary">
                            <Calendar className="h-4 w-4 mr-2" />
                            {new Date(reminder.date).toLocaleDateString('es-MX', { timeZone: 'UTC' })}
                          </div>
                          <div className="flex items-center justify-between">
                            <span className={`capitalize badge badge-${getUrgencyColor(reminder.urgency)}`}>
                              {reminder.urgencyText}
                            </span>
                            <span className="text-xs text-gray-50 dark:bg-dark-surface0 dark:text-dark-textSecondary capitalize">
                              {reminder.type.replace('_', ' ')}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Manual Reminders */}
      {!showAutomatic && <Bandeja items={bandejaVisible} ocultos={ocultos} conteo={conteoVista} vista={vista} setVista={setVista} filtroTipo={filtroTipo} setFiltroTipo={setFiltroTipo} hoy={hoy} todos={bandeja.items} onAvisar={avisarWhatsapp} onConfirmar={(grupo) => setCompletarDosis({ ...grupo[0], grupo, pasoInicial: 'reagendar', confirmarCita: true })} onCompletar={completar} onNotificar={notificar} onReagendar={(item) => setCompletarDosis({ ...item, pasoInicial: 'reagendar' })} onEditar={handleEditReminder} onVerPago={setDetallePago} onEliminar={handleDeleteReminder} onRegistrarGasto={setRegistrarGasto} onAtenderCaducidad={setAtenderCaducidad} onCancelarGasto={setCancelarGasto} ocupado={ocupado} />}

      {atenderCaducidad && (
        <AtenderCaducidadModal item={atenderCaducidad} onClose={() => setAtenderCaducidad(null)} onListo={() => { setAtenderCaducidad(null); refrescar(); }} />
      )}

      {cancelarGasto && (
        <CancelarGastoModal item={cancelarGasto} onClose={() => setCancelarGasto(null)} onListo={() => { setCancelarGasto(null); refrescar(); }} />
      )}

      {registrarGasto && (
        <RegistrarGastoModal item={registrarGasto} onClose={() => setRegistrarGasto(null)} onGuardado={() => { setRegistrarGasto(null); refrescar(); }} />
      )}

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          <div className="flex items-center justify-center min-h-screen px-4">
            <div className="modal-overlay" onClick={() => setShowModal(false)} />
            
            <div className="relative modal-content max-w-md w-full sm:max-w-md p-6 animate-slide-up">
              <h3 className="text-lg font-semibold text-gray-700 dark:text-dark-textSecondary dark:text-dark-text mb-4">
                {editingReminder ? 'Editar Recordatorio' : 'Nuevo Recordatorio'}
              </h3>
              <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                <div>
                  <label className="form-label">Título</label>
                  <input
                    type="text"
                    required
                    value={formData.title}
                    onChange={(e) => setFormData({...formData, title: e.target.value})}
                    className="form-input"
                  />
                </div>
                <div>
                  <label className="form-label">Descripción</label>
                  <textarea
                    value={formData.description}
                    onChange={(e) => setFormData({...formData, description: e.target.value})}
                    className="form-input"
                    rows="3"
                  />
                </div>
                <div>
                  <label className="form-label">Tipo</label>
                  <select
                    value={formData.type}
                    onChange={(e) => setFormData({...formData, type: e.target.value})}
                    className="form-input"
                  >
                    <option value="pago">Pago</option>
                    <option value="vacuna">Vacuna</option>
                    <option value="consulta">Consulta</option>
                    <option value="cita">Cita</option>
                    <option value="inventario">Inventario</option>
                    <option value="mantenimiento">Mantenimiento</option>
                    <option value="otro">Otro</option>
                  </select>
                </div>
                <div>
                  <label className="form-label">Prioridad</label>
                  <select
                    value={formData.priority}
                    onChange={(e) => setFormData({...formData, priority: e.target.value})}
                    className="form-input"
                  >
                    <option value="baja">Baja</option>
                    <option value="media">Media</option>
                    <option value="alta">Alta</option>
                  </select>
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
                    {editingReminder ? 'Actualizar' : 'Crear'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {detallePago && (
        <DetallePagoModal
          recordatorio={detallePago}
          onClose={() => setDetallePago(null)}
          onEditar={() => { const r = detallePago.original; setDetallePago(null); handleEditReminder(r); }}
        />
      )}
      {completarDosis && (
        <CompletarDosisModal
          item={completarDosis}
          pasoInicial={completarDosis.pasoInicial || 'elegir'}
          onClose={() => setCompletarDosis(null)}
          onListo={() => { setCompletarDosis(null); refrescar(); }}
        />
      )}
      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeleteModal}
        onClose={() => {
          setShowDeleteModal(false);
          setDeleteReminderId(null);
        }}
        onConfirm={confirmDelete}
        title={esDeshacerGasto ? 'Volver a avisar' : 'Eliminar recordatorio'}
        message={esDeshacerGasto ? 'Se quita la cancelación y el aviso regresa a Pendientes si todavía toca pagarlo.' : '¿Estás seguro de que deseas eliminar este recordatorio? Esta acción no se puede deshacer.'}
        confirmText={esDeshacerGasto ? 'Volver a avisar' : 'Eliminar'}
        type={esDeshacerGasto ? 'warning' : 'danger'}
      />
    </div>
  );
};

export default Reminders;
