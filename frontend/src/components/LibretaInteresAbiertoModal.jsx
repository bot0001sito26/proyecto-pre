import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import supabase from '../supabaseClient';
import ConfirmModal from './ConfirmModal';
import { generarLibretaPDF } from '../utils/pdf/generarLibretaPDF';
import {
    obtenerInfoFrecuencia,
    calcularEstadoLibreta,
    sumarDias,
    sumarMesesPreservandoDia
} from '../utils/calculos/libretaCalculos';
import CronogramaCortes from './libreta/CronogramaCortes';
import HistorialTransaccionesLibreta from './libreta/HistorialTransaccionesLibreta';
import PanelCierreLibreta from './libreta/PanelCierreLibreta';

export default function LibretaInteresAbiertoModal({ prestamo, onClose, onFinalizar, onUpdate }) {
    const navigate = useNavigate();
    const [movimientos, setMovimientos] = useState([]);
    const [cargando, setCargando] = useState(true);

    const [montoAccion, setMontoAccion] = useState('');
    const [notaAccion, setNotaAccion] = useState('');
    const [tipoAccion, setTipoAccion] = useState(null);

    const [modoLiquidacion, setModoLiquidacion] = useState(false);
    const [mostrarNegociar, setMostrarNegociar] = useState(false);
    const [nuevoInteres, setNuevoInteres] = useState('');

    const [modalConf, setModalConf] = useState({ isOpen: false, titulo: '', mensaje: '', accion: null });

    const [editandoParametros, setEditandoParametros] = useState(false);
    const [fechaRefinanciamiento, setFechaRefinanciamiento] = useState('');
    const [nuevaFrecuencia, setNuevaFrecuencia] = useState('');
    const [nuevosDiasEspeciales, setNuevosDiasEspeciales] = useState('');

    const [editandoFechaInicio, setEditandoFechaInicio] = useState(false);
    const [fechaInicioTemporal, setFechaInicioTemporal] = useState('');

    const hoyStr = useMemo(() => {
        const d = new Date();
        return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().split('T')[0];
    }, []);

    const {
        id: prestamoId,
        cliente_id: clienteIdDirecto,
        fecha_inicio: fechaInicio,
        monto_total: montoTotal,
        cobrador,
        clientes,
        frecuencia,
        estado,
        prestamista_id,
        es_capital_ajeno
    } = prestamo || {};

    const esActivo = estado === 'activo';
    const clienteIdFinal = clienteIdDirecto || clientes?.id;
    const [cobradorLocal, setCobradorLocal] = useState(cobrador || 'principal');

    const infoFrecuencia = useMemo(() => obtenerInfoFrecuencia(frecuencia), [frecuencia]);

    const calculos = useMemo(
        () => calcularEstadoLibreta({ fechaInicio, montoTotal, hoyStr, frecuencia, movimientos }),
        [fechaInicio, montoTotal, hoyStr, frecuencia, movimientos]
    );

    const { capitalActualEnVivo } = calculos;
    const interesSugeridoMensual = (capitalActualEnVivo * 0.20).toFixed(2);
    const interesPorCorteSugerido = (capitalActualEnVivo * 0.20 / infoFrecuencia.cortesPorMes).toFixed(2);

    useEffect(() => {
        if (prestamoId) {
            setCobradorLocal(cobrador || 'principal');
            setFechaRefinanciamiento(hoyStr);
            setFechaInicioTemporal(fechaInicio || '');

            if (frecuencia === 'mensual') setNuevaFrecuencia('mensual');
            else if (frecuencia === 'dias_7') setNuevaFrecuencia('dias_7');
            else if (frecuencia === 'dias_15') setNuevaFrecuencia('dias_15');
            else if (infoFrecuencia.isPersonalizado) {
                setNuevaFrecuencia('dias_especial');
                setNuevosDiasEspeciales(infoFrecuencia.diasFrecuencia.toString());
            }

            setTipoAccion(null);
            setModoLiquidacion(false);
            setMostrarNegociar(false);
            setEditandoParametros(false);
            setEditandoFechaInicio(false);
            fetchMovimientos();
        }
    }, [prestamoId, frecuencia, fechaInicio, infoFrecuencia.isPersonalizado, infoFrecuencia.diasFrecuencia, cobrador, hoyStr]);

    const fetchMovimientos = async () => {
        setCargando(true);
        const { data } = await supabase
            .from('movimientos_mensuales')
            .select('*')
            .eq('prestamo_id', prestamoId)
            .order('fecha', { ascending: false });
        if (data) setMovimientos(data);
        setCargando(false);
    };

    const handleCambiarCobrador = async (nuevoCobrador) => {
        if (!esActivo) return;
        setCobradorLocal(nuevoCobrador);
        const { error } = await supabase.from('prestamos').update({ cobrador: nuevoCobrador }).eq('id', prestamoId);
        if (!error && onUpdate) onUpdate();
        else setCobradorLocal(cobrador || 'principal');
    };

    const ejecutarRefinanciamiento = async (frecFinal) => {
        setModalConf({ isOpen: false, accion: null });
        if (!esActivo) return;
        setCargando(true);

        if (capitalActualEnVivo <= 0) {
            alert('No se puede refinanciar un crédito sin capital pendiente.');
            setCargando(false);
            return;
        }

        await supabase.from('prestamos').update({ estado: 'renovado', fecha_cierre: hoyStr }).eq('id', prestamoId);
        const valorCuotaNuevo = (capitalActualEnVivo * 0.20).toFixed(2);

        const { data: nuevoPrestamo, error } = await supabase.from('prestamos').insert([{
            prestamista_id,
            cliente_id: clienteIdFinal,
            monto_capital: capitalActualEnVivo,
            interes_total: 0,
            monto_total: capitalActualEnVivo,
            saldo_pendiente: capitalActualEnVivo,
            frecuencia: frecFinal,
            valor_cuota: valorCuotaNuevo,
            fecha_inicio: fechaRefinanciamiento,
            cobrador: cobradorLocal,
            es_capital_ajeno: es_capital_ajeno || false,
            tipo_prestamo: 'mensual_interes'
        }]).select().single();

        if (!error && nuevoPrestamo) {
            const fechaCobroStr = frecFinal === 'mensual'
                ? sumarMesesPreservandoDia(fechaRefinanciamiento, 1)
                : sumarDias(fechaRefinanciamiento, parseInt(frecFinal.split('_')[1], 10) || 30);

            await supabase.from('historial_pagos').insert([{
                prestamo_id: nuevoPrestamo.id,
                fecha_cobro: fechaCobroStr,
                estado_cobro: 'pendiente',
                monto_recibido: 0
            }]);

            await supabase.from('movimientos_mensuales').insert([{
                prestamo_id: nuevoPrestamo.id,
                fecha: fechaRefinanciamiento,
                tipo: 'corte_mes',
                monto: capitalActualEnVivo,
                notas: `Refinanciamiento por cambio de frecuencia. Anterior: ${infoFrecuencia.textoFrecuencia}`
            }]);

            setEditandoParametros(false);
            onClose();
            if (onUpdate) onUpdate();
        } else {
            alert('Error al refinanciar: ' + error.message);
            setCargando(false);
        }
    };

    const solicitarCambioFrecuencia = () => {
        if (!esActivo) return;
        let frecFinal = nuevaFrecuencia;
        if (nuevaFrecuencia === 'dias_especial') {
            const diasInt = parseInt(nuevosDiasEspeciales, 10);
            if (!diasInt || diasInt < 1) return alert('Ingresa un número válido de días.');
            frecFinal = `dias_${diasInt}`;
        }

        if (frecFinal === frecuencia) {
            return alert('Selecciona una frecuencia diferente a la actual. Si solo deseas corregir la fecha de inicio, usa el ícono del lápiz (✏️).');
        }

        if (calculos.pendiente > 0) {
            return alert(`Para cambiar la frecuencia, primero debes cobrar o negociar el interés pendiente ($${calculos.pendiente.toFixed(2)}).`);
        }

        const etiquetaNueva = obtenerInfoFrecuencia(frecFinal).textoFrecuencia;
        setModalConf({
            isOpen: true,
            titulo: 'Refinanciar Frecuencia',
            mensaje: `Se cerrará este préstamo y se abrirá uno nuevo en modalidad "${etiquetaNueva}" con el saldo de $${capitalActualEnVivo.toFixed(2)} a partir del ${fechaRefinanciamiento}. ¿Continuar?`,
            accion: () => ejecutarRefinanciamiento(frecFinal)
        });
    };

    const guardarFechaInicio = () => {
        if (!esActivo || !fechaInicioTemporal) return;
        setModalConf({
            isOpen: true,
            titulo: 'Corregir Fecha de Inicio',
            mensaje: `¿Deseas actualizar la fecha de inicio a ${fechaInicioTemporal}? Se recalcularán los cortes y se actualizará el registro en el historial.`,
            accion: async () => {
                setModalConf({ isOpen: false, accion: null });
                setCargando(true);

                const { error: errPrestamo } = await supabase
                    .from('prestamos')
                    .update({ fecha_inicio: fechaInicioTemporal })
                    .eq('id', prestamoId);

                if (errPrestamo) {
                    alert('Error al actualizar la fecha del préstamo: ' + errPrestamo.message);
                    setCargando(false);
                    return;
                }

                await supabase
                    .from('movimientos_mensuales')
                    .update({ fecha: fechaInicioTemporal, notas: 'Fecha de inicio corregida' })
                    .eq('prestamo_id', prestamoId)
                    .eq('tipo', 'corte_mes');

                setEditandoFechaInicio(false);
                setCargando(false);
                fetchMovimientos();
                if (onUpdate) onUpdate();
            }
        });
    };

    const ejecutarGuardado = async (monto) => {
        setModalConf({ isOpen: false, accion: null });
        if (!esActivo) return;

        const { error } = await supabase.from('movimientos_mensuales').insert([{
            prestamo_id: prestamoId,
            fecha: hoyStr,
            tipo: tipoAccion,
            monto,
            notas: notaAccion || (tipoAccion === 'abono_capital' ? 'Abono parcial al capital' : 'Pago de interés')
        }]);

        if (!error) {
            if (tipoAccion === 'abono_capital') {
                await supabase
                    .from('prestamos')
                    .update({ monto_capital: Math.max(0, capitalActualEnVivo - monto) })
                    .eq('id', prestamoId);
            }
            setMontoAccion('');
            setNotaAccion('');
            setTipoAccion(null);
            fetchMovimientos();
            if (onUpdate) onUpdate();
        } else {
            alert('Error al registrar el movimiento.');
        }
    };

    const handleNegociarInteres = (e) => {
        e.preventDefault();
        if (!esActivo) return;
        const nuevoTotal = parseFloat(nuevoInteres);
        if (isNaN(nuevoTotal) || nuevoTotal < 0) return alert('Ingrese un valor válido');

        const diferencia = calculos.pendiente - nuevoTotal;
        if (diferencia === 0) return setMostrarNegociar(false);

        setModalConf({
            isOpen: true,
            titulo: diferencia > 0 ? 'Aplicar Descuento' : 'Aplicar Recargo',
            mensaje: diferencia > 0
                ? `La deuda actual es $${calculos.pendiente.toFixed(2)}. ¿Deseas aplicar un DESCUENTO de $${diferencia.toFixed(2)} para que la deuda baje a $${nuevoTotal.toFixed(2)}?`
                : `La deuda actual es $${calculos.pendiente.toFixed(2)}. ¿Deseas aplicar un RECARGO de $${Math.abs(diferencia).toFixed(2)} para que la deuda suba a $${nuevoTotal.toFixed(2)}?`,
            accion: async () => {
                setModalConf({ isOpen: false, accion: null });
                setCargando(true);
                const { error } = await supabase.from('movimientos_mensuales').insert([{
                    prestamo_id: prestamoId,
                    tipo: 'ajuste_interes',
                    monto: diferencia,
                    fecha: hoyStr,
                    notas: diferencia > 0
                        ? `Negociación: Descuento aplicado para bajar deuda a $${nuevoTotal.toFixed(2)}`
                        : `Ajuste: Recargo aplicado para subir deuda a $${nuevoTotal.toFixed(2)}`
                }]);
                if (!error) {
                    setNuevoInteres('');
                    setMostrarNegociar(false);
                    fetchMovimientos();
                    if (onUpdate) onUpdate();
                } else {
                    alert('Error al aplicar negociación');
                    setCargando(false);
                }
            }
        });
    };

    const ejecutarCierre = async ({ esRenovacion, intCobrado }) => {
        setModalConf({ isOpen: false, accion: null });
        if (!esActivo) return;
        setCargando(true);

        const movs = [];
        if (!esRenovacion && capitalActualEnVivo > 0) {
            movs.push({
                prestamo_id: prestamoId,
                fecha: hoyStr,
                tipo: 'abono_capital',
                monto: capitalActualEnVivo,
                notas: 'Liquidación total del capital'
            });
        }
        if (intCobrado > 0) {
            movs.push({
                prestamo_id: prestamoId,
                fecha: hoyStr,
                tipo: 'pago_interes',
                monto: intCobrado,
                notas: esRenovacion ? 'Pago de interés por renovación' : 'Liquidación final de interés acordado'
            });
        }

        const descuentoEnLiquidacion = calculos.pendiente - intCobrado;
        if (Math.abs(descuentoEnLiquidacion) > 0.009) {
            movs.push({
                prestamo_id: prestamoId,
                fecha: hoyStr,
                tipo: 'ajuste_interes',
                monto: descuentoEnLiquidacion,
                notas: descuentoEnLiquidacion > 0 ? 'Descuento en Liquidación Final' : 'Recargo en Liquidación Final'
            });
        }

        if (movs.length > 0) {
            await supabase.from('movimientos_mensuales').insert(movs);
        }

        setModoLiquidacion(false);

        if (!esRenovacion) {
            await supabase.from('prestamos').update({
                monto_capital: 0,
                saldo_pendiente: 0,
                estado: 'cerrado',
                fecha_cierre: hoyStr
            }).eq('id', prestamoId);

            if (onFinalizar) onFinalizar();
            return;
        }

        await supabase.from('prestamos').update({
            saldo_pendiente: capitalActualEnVivo
        }).eq('id', prestamoId);

        onClose();
        navigate('/nuevo-prestamo', {
            state: {
                preselectClienteId: clienteIdFinal,
                prestamoARenovar: prestamoId,
                prestamoPrevio: {
                    tipo_prestamo: 'mensual_interes',
                    monto_capital: montoTotal,
                    saldo_pendiente: capitalActualEnVivo,
                    frecuencia,
                    cobrador: cobradorLocal,
                    es_capital_ajeno: es_capital_ajeno || false
                }
            }
        });
    };

    return (
        <>
            <div className="fixed inset-0 bg-neutral-950/70 flex items-end md:items-center justify-center p-0 md:p-4 z-50 backdrop-blur-sm transition-opacity">
                <div className="bg-white w-full max-w-lg rounded-t-2xl md:rounded-2xl h-[92vh] md:h-auto max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
                    {/* ENCABEZADO */}
                    <div className={`px-4 py-3 text-white flex justify-between items-center ${infoFrecuencia.isPersonalizado ? 'bg-emerald-900 border-b border-emerald-500/30' : 'bg-neutral-900 border-b border-amber-500/30'}`}>
                        <div className="flex items-center gap-2">
                            <span className={`text-xs font-black uppercase tracking-widest flex items-center gap-1.5 ${infoFrecuencia.isPersonalizado ? 'text-emerald-400' : 'text-amber-500'}`}>
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                                </svg>
                                Libreta Abierta
                            </span>
                            {!esActivo && (
                                <span className="bg-red-500/20 text-red-300 border border-red-400/40 text-[9px] font-black uppercase px-2 py-0.5 rounded">
                                    {estado === 'renovado' ? 'Renovado' : 'Cerrado'}
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => generarLibretaPDF(prestamo, movimientos, calculos)}
                                disabled={cargando}
                                className="text-neutral-300 hover:text-white transition flex items-center gap-1 text-[10px] uppercase font-bold bg-white/10 hover:bg-white/20 px-2 py-1 rounded-md"
                                title="Descargar Estado de Cuenta"
                            >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                </svg>
                                PDF
                            </button>

                            <button onClick={onClose} className="text-neutral-400 hover:text-white transition p-1">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>
                    </div>

                    {/* CUERPO */}
                    <div className="p-3 md:p-4 overflow-y-auto flex-1 bg-amber-50/20 select-none space-y-3">
                        <div className="border-2 border-neutral-900 bg-white shadow-sm p-3 font-mono relative">
                            <div className={`absolute top-0 left-0 w-full h-1 ${infoFrecuencia.isPersonalizado ? 'bg-emerald-500' : 'bg-amber-500'}`}></div>

                            <div className="mb-3 text-xs sm:text-sm font-bold leading-snug text-neutral-700 space-y-1">
                                <div className="flex justify-between items-center border-b border-neutral-200 border-dashed pb-1">
                                    <div className="flex items-center min-w-0">
                                        <span className="w-24 text-neutral-400 shrink-0">Cliente:</span>
                                        <span className="truncate">{clientes?.nombre}</span>
                                    </div>
                                    {esActivo && !editandoParametros && (
                                        <button
                                            onClick={() => { setFechaRefinanciamiento(hoyStr); setEditandoParametros(true); }}
                                            className="text-[9px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded font-black uppercase hover:bg-amber-200 border border-amber-200 flex items-center gap-1 shrink-0"
                                        >
                                            ⚙️ Ajustes
                                        </button>
                                    )}
                                </div>

                                {esActivo && editandoParametros && (
                                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 my-1.5 space-y-2 font-sans">
                                        <div className="flex flex-col gap-0.5">
                                            <label className="text-[9px] font-black uppercase text-amber-800">Nueva Frecuencia (Refinanciar saldo):</label>
                                            <select
                                                value={nuevaFrecuencia}
                                                onChange={(e) => setNuevaFrecuencia(e.target.value)}
                                                className="w-full text-xs font-black bg-white border border-amber-300 rounded p-1.5 outline-none focus:border-amber-500"
                                            >
                                                <option value="dias_7">Semanal (7 Días)</option>
                                                <option value="dias_15">Quincenal (15 Días)</option>
                                                <option value="mensual">Mensual (Mes a Mes)</option>
                                                <option value="dias_especial">Personalizado (Por Días)</option>
                                            </select>
                                        </div>

                                        {nuevaFrecuencia === 'dias_especial' && (
                                            <div className="flex flex-col gap-0.5">
                                                <label className="text-[9px] font-black uppercase text-amber-800">¿Cada cuántos días?</label>
                                                <input
                                                    type="number"
                                                    min="1"
                                                    value={nuevosDiasEspeciales}
                                                    onChange={(e) => setNuevosDiasEspeciales(e.target.value)}
                                                    placeholder="Ej: 40"
                                                    className="w-full text-xs font-black bg-white border border-amber-300 rounded p-1.5 outline-none focus:border-amber-500"
                                                />
                                            </div>
                                        )}

                                        <div className="flex flex-col gap-0.5 pt-1.5 border-t border-amber-200/50">
                                            <label className="text-[9px] font-black uppercase text-amber-800">Fecha de inicio del nuevo acuerdo:</label>
                                            <input
                                                type="date"
                                                value={fechaRefinanciamiento}
                                                onChange={(e) => setFechaRefinanciamiento(e.target.value)}
                                                className="w-full text-xs font-black bg-white border border-amber-300 rounded p-1.5 outline-none focus:border-amber-500"
                                            />
                                        </div>

                                        <div className="flex gap-2 pt-1">
                                            <button
                                                onClick={() => setEditandoParametros(false)}
                                                className="flex-1 bg-white border border-gray-300 text-gray-600 font-black py-1.5 rounded text-[10px] uppercase tracking-wider hover:bg-gray-50"
                                            >
                                                Cancelar
                                            </button>
                                            <button
                                                onClick={solicitarCambioFrecuencia}
                                                className="flex-1 bg-amber-500 text-white font-black py-1.5 rounded text-[10px] uppercase tracking-wider hover:bg-amber-600 shadow-sm"
                                            >
                                                Refinanciar
                                            </button>
                                        </div>
                                    </div>
                                )}

                                <div className="flex justify-between items-center border-b border-neutral-200 border-dashed pb-1">
                                    <div className="flex items-center gap-1.5">
                                        <span className="w-24 text-neutral-400">Inicio:</span>
                                        {esActivo && editandoFechaInicio ? (
                                            <div className="flex items-center gap-1">
                                                <input
                                                    type="date"
                                                    value={fechaInicioTemporal}
                                                    onChange={(e) => setFechaInicioTemporal(e.target.value)}
                                                    className="text-xs font-black bg-amber-50 border border-amber-300 rounded px-1 py-0.5 outline-none"
                                                />
                                                <button onClick={guardarFechaInicio} className="text-[10px] bg-green-600 text-white px-1.5 py-0.5 rounded font-black hover:bg-green-700">✓</button>
                                                <button onClick={() => setEditandoFechaInicio(false)} className="text-[10px] bg-gray-200 text-gray-700 px-1.5 py-0.5 rounded font-black hover:bg-gray-300">✕</button>
                                            </div>
                                        ) : (
                                            <div className="flex items-center gap-1.5">
                                                <span>{fechaInicio}</span>
                                                {esActivo && (
                                                    <button
                                                        onClick={() => { setFechaInicioTemporal(fechaInicio); setEditandoFechaInicio(true); }}
                                                        className="text-neutral-400 hover:text-amber-600 transition p-0.5"
                                                        title="Corregir Fecha de Inicio"
                                                    >
                                                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                                        </svg>
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="flex border-b border-neutral-200 border-dashed pb-1">
                                    <span className="w-24 text-neutral-400">Frecuencia:</span>
                                    <span className="font-black text-amber-600">{infoFrecuencia.textoFrecuencia}</span>
                                </div>

                                <div className="flex border-b border-neutral-200 border-dashed pb-1 pt-0.5">
                                    <span className="w-24 text-neutral-400">Capital Actual:</span>
                                    <span className="text-neutral-900 text-sm sm:text-base font-black tabular-nums">${capitalActualEnVivo.toFixed(2)}</span>
                                </div>
                                <div className="flex border-b border-neutral-200 border-dashed pb-1 text-amber-700">
                                    <span className="w-24 text-neutral-400 font-bold">Int. Mens. (20%):</span>
                                    <span className="font-black tabular-nums">${interesSugeridoMensual}</span>
                                </div>
                                {infoFrecuencia.cortesPorMes > 1 && (
                                    <div className="flex border-b border-neutral-200 border-dashed pb-1 text-amber-600">
                                        <span className="w-24 text-neutral-400 font-bold">Int. por Corte:</span>
                                        <span className="font-black tabular-nums">${interesPorCorteSugerido}</span>
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-2 mb-2.5">
                                <div className="bg-gray-100 p-1.5 rounded-lg border border-gray-200 text-center">
                                    <span className="block text-[9px] font-black uppercase text-gray-500">Cortes Transc.</span>
                                    <span className="text-xs font-black text-gray-800">{cargando ? '...' : `${calculos.cortes} cortes`}</span>
                                </div>
                                <div className="bg-gray-100 p-1.5 rounded-lg border border-gray-200 text-center">
                                    <span className="block text-[9px] font-black uppercase text-gray-500">Próximo Corte</span>
                                    <span className="text-xs font-black text-gray-800">{cargando ? '...' : calculos.proximoCorte}</span>
                                </div>
                            </div>

                            <CronogramaCortes mesesAgrupados={calculos.mesesAgrupados} />

                            <div className={`p-2.5 rounded-xl border mb-3 text-center shadow-inner transition-colors duration-300 ${cargando ? 'bg-gray-50 border-gray-200' : calculos.pendiente > 0 ? 'bg-red-50 border-red-200 text-red-800' : 'bg-green-50 border-green-200 text-green-800'}`}>
                                <p className="text-[9px] font-black uppercase tracking-widest mb-0.5">
                                    {cargando ? 'Calculando...' : calculos.pendiente > 0 ? 'Interés Atrasado (Pendiente)' : 'Interés Pendiente'}
                                </p>
                                <p className="text-xl font-black tabular-nums">${cargando ? '0.00' : calculos.pendiente.toFixed(2)}</p>

                                {esActivo && calculos.pendiente > 0 && !modoLiquidacion && (
                                    <button onClick={() => setMostrarNegociar(!mostrarNegociar)} className="mt-1.5 text-[9px] font-black uppercase bg-white/60 px-2 py-0.5 rounded border border-current hover:bg-white/90">
                                        {mostrarNegociar ? 'Cancelar Negociación' : 'Negociar Deuda'}
                                    </button>
                                )}

                                <div className="text-[9px] font-bold mt-1.5 flex justify-center gap-3 text-neutral-600 tabular-nums">
                                    <span>Gen: <b className="text-neutral-900">${cargando ? '...' : calculos.generado.toFixed(2)}</b></span>
                                    <span>Pag: <b className="text-neutral-900">${cargando ? '...' : calculos.pagado.toFixed(2)}</b></span>
                                    {calculos.ajustes !== 0 && <span className="text-purple-600">Ajuste: <b>${Math.abs(calculos.ajustes).toFixed(2)}</b></span>}
                                </div>
                            </div>

                            {esActivo && mostrarNegociar && (
                                <div className="bg-purple-50 p-2.5 rounded-xl border border-purple-200 mb-3 font-sans">
                                    <h3 className="text-[10px] font-black uppercase tracking-widest text-purple-700 mb-0.5">Acuerdo de Pago</h3>
                                    <p className="text-[9px] text-purple-600 mb-1.5">Ingresa el <strong>nuevo monto total</strong> que debe pagarte de interés.</p>
                                    <form onSubmit={handleNegociarInteres} className="flex gap-2">
                                        <input type="number" step="0.01" min="0" required value={nuevoInteres} onChange={(e) => setNuevoInteres(e.target.value)} placeholder="Ej: 50.00" className="flex-1 bg-white border border-purple-300 rounded p-1.5 text-purple-900 text-xs font-bold outline-none tabular-nums" />
                                        <button type="submit" disabled={cargando} className="bg-purple-600 text-white px-3 rounded font-black text-[9px] uppercase tracking-wider hover:bg-purple-700">Aplicar</button>
                                    </form>
                                </div>
                            )}

                            <div className="space-y-3 font-sans">
                                {esActivo && (
                                    <>
                                        <div className="grid grid-cols-2 gap-2">
                                            <button
                                                onClick={() => setTipoAccion('abono_capital')}
                                                disabled={cargando || modoLiquidacion}
                                                className={`py-2.5 px-2 rounded-xl font-black text-[11px] uppercase tracking-wider border transition-all ${tipoAccion === 'abono_capital' ? 'bg-neutral-900 text-amber-500 border-neutral-900' : 'bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200 disabled:opacity-50'}`}
                                            >
                                                + Abono Capital
                                            </button>
                                            <button
                                                onClick={() => { setTipoAccion('pago_interes'); if (calculos.pendiente > 0) setMontoAccion(calculos.pendiente.toFixed(2)); }}
                                                disabled={cargando || modoLiquidacion}
                                                className={`py-2.5 px-2 rounded-xl font-black text-[11px] uppercase tracking-wider border transition-all ${tipoAccion === 'pago_interes' ? 'bg-neutral-900 text-amber-500 border-neutral-900' : 'bg-green-100 text-green-800 border-green-300 hover:bg-green-200 disabled:opacity-50'}`}
                                            >
                                                + Pago Interés
                                            </button>
                                        </div>

                                        {tipoAccion && (
                                            <div className="bg-amber-50 border border-amber-300 rounded-xl p-2.5 space-y-2">
                                                <div className="flex justify-between items-center">
                                                    <span className="text-[10px] font-black uppercase tracking-widest text-amber-900">
                                                        Registrar {tipoAccion === 'abono_capital' ? 'Abono a Capital' : 'Pago de Interés'}
                                                    </span>
                                                    <button onClick={() => { setTipoAccion(null); setMontoAccion(''); }} className="text-amber-800 font-bold text-xs">✕</button>
                                                </div>
                                                <div className="flex gap-2">
                                                    <input type="number" step="0.01" min="0.01" placeholder="Monto ($)" value={montoAccion} onChange={(e) => setMontoAccion(e.target.value)} className="w-1/2 bg-white border border-amber-200 rounded-lg p-1.5 text-xs font-bold outline-none focus:border-amber-500 tabular-nums" autoFocus />
                                                    <input type="text" placeholder="Nota opcional..." value={notaAccion} onChange={(e) => setNotaAccion(e.target.value)} className="w-1/2 bg-white border border-amber-200 rounded-lg p-1.5 text-xs font-medium outline-none focus:border-amber-500" />
                                                </div>
                                                <button
                                                    onClick={() => {
                                                        const m = parseFloat(montoAccion);
                                                        if (isNaN(m) || m <= 0) return alert('Ingresa un monto válido.');
                                                        setModalConf({ isOpen: true, titulo: 'Confirmar Acción', mensaje: `¿Registrar $${m.toFixed(2)}?`, accion: () => ejecutarGuardado(m) });
                                                    }}
                                                    className="w-full bg-amber-500 text-neutral-950 font-black py-2 rounded-lg text-[11px] uppercase tracking-wider hover:bg-amber-600 transition"
                                                >
                                                    Guardar Movimiento
                                                </button>
                                            </div>
                                        )}
                                    </>
                                )}

                                <HistorialTransaccionesLibreta cargando={cargando} movimientos={movimientos} />
                            </div>
                        </div>

                        <div className="flex flex-col gap-1.5 bg-gray-50 p-2.5 rounded-xl border border-gray-100">
                            <span className="text-[9px] font-black uppercase text-gray-400 tracking-widest text-center">
                                {esActivo ? '¿Quién cobra este crédito?' : 'Cobrador asignado'}
                            </span>
                            <div className="flex bg-gray-200 p-0.5 rounded-lg">
                                <button
                                    onClick={() => handleCambiarCobrador('principal')}
                                    disabled={!esActivo}
                                    className={`flex-1 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-md transition-all disabled:cursor-not-allowed ${cobradorLocal === 'principal' ? 'bg-neutral-900 text-amber-500 shadow-sm' : 'text-gray-500 hover:text-neutral-800'}`}
                                >
                                    Yo (Principal)
                                </button>
                                <button
                                    onClick={() => handleCambiarCobrador('ayudante')}
                                    disabled={!esActivo}
                                    className={`flex-1 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-md transition-all disabled:cursor-not-allowed ${cobradorLocal === 'ayudante' ? 'bg-neutral-900 text-amber-500 shadow-sm' : 'text-gray-500 hover:text-neutral-800'}`}
                                >
                                    Ayudante
                                </button>
                            </div>
                        </div>
                    </div>

                    <PanelCierreLibreta
                        estado={estado}
                        modoLiquidacion={modoLiquidacion}
                        onAbrirPanel={() => { setTipoAccion(null); setMostrarNegociar(false); setModoLiquidacion(true); }}
                        onCerrarPanel={() => setModoLiquidacion(false)}
                        capitalActualEnVivo={capitalActualEnVivo}
                        pendiente={calculos.pendiente}
                        nombreCliente={clientes?.nombre}
                        onSolicitarConfirmacion={({ titulo, mensaje, datosCierre }) =>
                            setModalConf({ isOpen: true, titulo, mensaje, accion: () => ejecutarCierre(datosCierre) })
                        }
                    />
                </div>
            </div>

            <ConfirmModal
                isOpen={modalConf.isOpen}
                titulo={modalConf.titulo}
                mensaje={modalConf.mensaje}
                onConfirm={modalConf.accion}
                onCancel={() => setModalConf({ isOpen: false, accion: null })}
            />
        </>
    );
}