import { useState, useEffect, useMemo } from 'react';
import supabase from '../supabaseClient';

const limpiarCachesRelacionados = () => {
    try {
        sessionStorage.removeItem('anubis_morosos');
        Object.keys(sessionStorage).forEach(k => {
            if (
                k.startsWith('anubis_cuadre_v1_') ||
                k.startsWith('anubis_ruta_') ||
                k.startsWith('anubis_periodicos_v1_')
            ) {
                sessionStorage.removeItem(k);
            }
        });
    } catch { /* ignorar */ }
};

const registrarCierrePostCuadre = (ids) => {
    try {
        const previos = JSON.parse(localStorage.getItem('anubis_cierres_post_cuadre') || '[]');
        const nuevos = [...new Set([...previos, ...ids])];
        localStorage.setItem('anubis_cierres_post_cuadre', JSON.stringify(nuevos));
    } catch { /* ignorar */ }
};

const sumarDias = (fechaBaseStr, dias) => {
    const [a, m, d] = fechaBaseStr.split('-').map(Number);
    const fecha = new Date(Date.UTC(a, m - 1, d));
    fecha.setUTCDate(fecha.getUTCDate() + dias);
    return fecha.toISOString().split('T')[0];
};

const sumarMesesPreservandoDia = (fechaBaseStr, meses) => {
    const [anioIni, mesIni, diaIni] = fechaBaseStr.split('-').map(Number);
    const fechaDestino = new Date(Date.UTC(anioIni, mesIni - 1 + meses, 1));
    const anioDestino = fechaDestino.getUTCFullYear();
    const mesDestino = fechaDestino.getUTCMonth();
    const ultimoDia = new Date(Date.UTC(anioDestino, mesDestino + 1, 0)).getUTCDate();
    const diaEfectivo = Math.min(diaIni, ultimoDia);
    return `${anioDestino}-${String(mesDestino + 1).padStart(2, '0')}-${String(diaEfectivo).padStart(2, '0')}`;
};

export default function UnificarPeriodicoModal({ prestamoActual, onClose, onCompletado }) {
    const hoyStr = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000)
        .toISOString()
        .split('T')[0];

    const [cargando, setCargando] = useState(true);
    const [guardando, setGuardando] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');

    const [prestamosDiarios, setPrestamosDiarios] = useState([]);
    const [seleccionados, setSeleccionados] = useState([prestamoActual.id]);

    const [frecuencia, setFrecuencia] = useState('mensual');
    const [diasPersonalizados, setDiasPersonalizados] = useState('30');
    const [fechaInicio, setFechaInicio] = useState(hoyStr);
    const [fechaDesembolso, setFechaDesembolso] = useState(hoyStr);
    const [porcentajeInteres, setPorcentajeInteres] = useState('20');
    const [retirarGananciaDeCaja, setRetirarGananciaDeCaja] = useState(false);

    useEffect(() => {
        const cargarDiariosCliente = async () => {
            setCargando(true);
            const clienteId = prestamoActual.cliente_id || prestamoActual.clientes?.id;
            const { data: lista } = await supabase
                .from('prestamos')
                .select('id, prestamista_id, cliente_id, monto_capital, interes_total, monto_total, saldo_pendiente, valor_cuota, fecha_inicio, cobrador, es_capital_ajeno, tipo_prestamo')
                .eq('cliente_id', clienteId)
                .eq('estado', 'activo')
                .eq('tipo_prestamo', 'cuota_fija');

            if (!lista || lista.length === 0) {
                setPrestamosDiarios([]);
                setCargando(false);
                return;
            }

            const ids = lista.map(p => p.id);
            const { data: cuotas } = await supabase
                .from('historial_pagos')
                .select('id, prestamo_id, estado_cobro, monto_recibido')
                .in('prestamo_id', ids)
                .range(0, 9999);

            const cuotasPorPrestamo = {};
            (cuotas || []).forEach(c => {
                (cuotasPorPrestamo[c.prestamo_id] ||= []).push(c);
            });

            const enriquecidos = lista.map(p => {
                const cs = cuotasPorPrestamo[p.id] || [];
                const pagadas = cs.filter(c => c.estado_cobro === 'pagado');
                const pendientes = cs.filter(c => c.estado_cobro === 'pendiente' || c.estado_cobro === 'no_pago');
                const valorCuota = Number(p.valor_cuota || 0);
                const montoTotal = Number(p.monto_total || 0);
                const interesTotal = Number(p.interes_total || 0);
                const capitalOriginal = Number(p.monto_capital || 0) > 0
                    ? Number(p.monto_capital)
                    : Math.max(0, montoTotal - interesTotal);
                const totalPagado = pagadas.reduce((s, c) => s + Number(c.monto_recibido || valorCuota), 0);
                const saldoPendiente = Number((pendientes.length * valorCuota).toFixed(2));
                const gananciaLiberada = Math.max(0, Number(((totalPagado + saldoPendiente) - capitalOriginal).toFixed(2)));

                return {
                    ...p,
                    totalCuotas: cs.length,
                    cuotasPagadas: pagadas.length,
                    cuotasPendientes: pendientes.length,
                    capitalOriginal,
                    totalPagado: Number(totalPagado.toFixed(2)),
                    saldoPendiente,
                    gananciaLiberada
                };
            });

            setPrestamosDiarios(enriquecidos);
            setSeleccionados(enriquecidos.some(p => p.id === prestamoActual.id) ? [prestamoActual.id] : [enriquecidos[0].id]);
            setCargando(false);
        };

        cargarDiariosCliente();
    }, [prestamoActual]);

    const toggleSeleccion = (id) => {
        setSeleccionados(prev =>
            prev.includes(id)
                ? (prev.length > 1 ? prev.filter(x => x !== id) : prev)
                : [...prev, id]
        );
    };

    const resumen = useMemo(() => {
        const elegidos = prestamosDiarios.filter(p => seleccionados.includes(p.id));
        const capitalOriginal = elegidos.reduce((s, p) => s + p.capitalOriginal, 0);
        const totalPagado = elegidos.reduce((s, p) => s + p.totalPagado, 0);
        const saldoPendiente = elegidos.reduce((s, p) => s + p.saldoPendiente, 0);
        const gananciaLiberada = elegidos.reduce((s, p) => s + p.gananciaLiberada, 0);
        const porc = parseFloat(porcentajeInteres) || 0;
        const valorCuotaInteres = Number(((saldoPendiente * porc) / 100).toFixed(2));

        // En SQL, cerrar los diarios y abrir el periódico por saldoPendiente
        // ya descuenta exactamente gananciaLiberada. Si NO se retira efectivo, compensamos con +gananciaLiberada.
        const ajusteInyeccion = retirarGananciaDeCaja ? 0 : Number(gananciaLiberada.toFixed(2));

        return {
            elegidos,
            capitalOriginal: Number(capitalOriginal.toFixed(2)),
            totalPagado: Number(totalPagado.toFixed(2)),
            saldoPendiente: Number(saldoPendiente.toFixed(2)),
            gananciaLiberada: Number(gananciaLiberada.toFixed(2)),
            valorCuotaInteres,
            ajusteInyeccion
        };
    }, [prestamosDiarios, seleccionados, porcentajeInteres, retirarGananciaDeCaja]);

    const calcularFechaCorte = () => {
        if (frecuencia === 'dias') return sumarDias(fechaInicio, parseInt(diasPersonalizados, 10) || 30);
        if (frecuencia === 'semanal') return sumarDias(fechaInicio, 7);
        if (frecuencia === 'quincenal') return sumarDias(fechaInicio, 15);
        return sumarMesesPreservandoDia(fechaInicio, 1);
    };

    const handleConfirmar = async () => {
        if (resumen.elegidos.length === 0 || resumen.saldoPendiente <= 0) {
            setErrorMsg('Selecciona al menos un préstamo con saldo pendiente mayor a $0.');
            return;
        }

        const fechaContable = fechaDesembolso || hoyStr;
        setGuardando(true);
        setErrorMsg('');

        const frecAGuardar =
            frecuencia === 'dias'
                ? `dias_${parseInt(diasPersonalizados, 10) || 30}`
                : frecuencia === 'semanal'
                    ? 'dias_7'
                    : frecuencia === 'quincenal'
                        ? 'dias_15'
                        : 'mensual';

        const primerCobro = calcularFechaCorte();
        const prestamistaId = prestamoActual.prestamista_id || resumen.elegidos[0].prestamista_id;
        const clienteId = prestamoActual.cliente_id || prestamoActual.clientes?.id;
        const esAjeno = resumen.elegidos.some(p => p.es_capital_ajeno);

        // 1. Crear el nuevo préstamo periódico por el saldo unificado
        const { data: nuevoPrestamo, error: errNuevo } = await supabase
            .from('prestamos')
            .insert([{
                prestamista_id: prestamistaId,
                cliente_id: clienteId,
                monto_capital: resumen.saldoPendiente,
                interes_total: 0,
                monto_total: resumen.saldoPendiente,
                saldo_pendiente: resumen.saldoPendiente,
                frecuencia: frecAGuardar,
                valor_cuota: resumen.valorCuotaInteres,
                fecha_inicio: fechaInicio,
                fecha_desembolso: fechaContable,
                cobrador: prestamoActual.cobrador || 'principal',
                tipo_prestamo: 'mensual_interes',
                es_capital_ajeno: esAjeno
            }])
            .select()
            .single();

        if (errNuevo || !nuevoPrestamo) {
            setErrorMsg(`Error al crear el periódico: ${errNuevo?.message || 'desconocido'}`);
            setGuardando(false);
            return;
        }

        // 2. Generar primer corte en historial_pagos y movimiento inicial en movimientos_mensuales
        await Promise.all([
            supabase.from('historial_pagos').insert([{
                prestamo_id: nuevoPrestamo.id,
                fecha_cobro: primerCobro,
                estado_cobro: 'pendiente',
                monto_recibido: 0
            }]),
            supabase.from('movimientos_mensuales').insert([{
                prestamo_id: nuevoPrestamo.id,
                fecha: fechaInicio,
                tipo: 'corte_mes',
                monto: resumen.saldoPendiente,
                notas: `Unificación de ${resumen.elegidos.length} préstamo(s) diario(s). Primer corte: ${primerCobro}`
            }])
        ]);

        // 3. Cerrar los préstamos diarios como 'renovado' en la misma fecha contable
        await Promise.all(
            resumen.elegidos.flatMap(p => [
                supabase
                    .from('prestamos')
                    .update({ estado: 'renovado', saldo_pendiente: 0, fecha_cierre: fechaContable })
                    .eq('id', p.id),
                supabase
                    .from('historial_pagos')
                    .update({
                        estado_cobro: 'renovado',
                        monto_recibido: p.valor_cuota,
                        fecha_cobro: fechaContable,
                        fecha_pago_real: fechaContable
                    })
                    .eq('prestamo_id', p.id)
                    .in('estado_cobro', ['pendiente', 'no_pago'])
            ])
        );

        // 4. Si NO se retira la ganancia en efectivo, compensar el descuento automático del SQL
        if (!esAjeno && resumen.ajusteInyeccion > 0) {
            await supabase.from('inyecciones_caja').insert([{
                prestamista_id: prestamistaId,
                monto: resumen.ajusteInyeccion,
                fecha: fechaContable,
                nota: `Compensación unificación a periódico (${prestamoActual.clientes?.nombre || 'Cliente'}) — ganancia dejada en caja`
            }]);
        }

        registrarCierrePostCuadre(resumen.elegidos.map(p => p.id));
        limpiarCachesRelacionados();
        setGuardando(false);
        onCompletado?.();
    };

    return (
        <div className="fixed inset-0 bg-neutral-950/75 flex items-end md:items-center justify-center p-0 md:p-4 z-[60] backdrop-blur-sm">
            <div className="bg-white w-full max-w-md rounded-t-2xl md:rounded-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
                <div className="p-4 bg-neutral-900 text-white flex justify-between items-center border-b border-amber-500/30">
                    <div>
                        <h2 className="text-xs font-black uppercase tracking-widest text-amber-400">
                            Pasar / Unificar a Periódico
                        </h2>
                        <p className="text-[11px] text-neutral-300 font-bold">
                            {prestamoActual.clientes?.nombre}
                        </p>
                    </div>
                    <button onClick={onClose} className="text-neutral-400 hover:text-white p-1">✕</button>
                </div>

                <div className="p-4 overflow-y-auto space-y-4 text-xs">
                    {cargando ? (
                        <div className="flex justify-center py-8">
                            <div className="w-7 h-7 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
                        </div>
                    ) : (
                        <>
                            <div className="space-y-2">
                                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">
                                    1. Selecciona los diarios a unificar
                                </p>
                                {prestamosDiarios.map(p => {
                                    const checked = seleccionados.includes(p.id);
                                    return (
                                        <label
                                            key={p.id}
                                            className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition ${checked ? 'bg-amber-50 border-amber-400' : 'bg-gray-50 border-gray-200'
                                                }`}
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleSeleccion(p.id)}
                                                    className="accent-amber-500 w-4 h-4"
                                                />
                                                <div>
                                                    <p className="font-black text-gray-900">
                                                        Crédito ${p.monto_total} (Cap. ${p.capitalOriginal.toFixed(2)})
                                                    </p>
                                                    <p className="text-[10px] text-gray-500 font-semibold">
                                                        {p.cuotasPagadas}/{p.totalCuotas} pagadas • Inicio: {p.fecha_inicio}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="text-right">
                                                <span className="block font-black text-amber-700">${p.saldoPendiente.toFixed(2)}</span>
                                                <span className="block text-[9px] text-gray-400">pendiente</span>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>

                            <div className="bg-neutral-900 text-white rounded-xl p-3 space-y-2">
                                <div className="flex justify-between text-[11px]">
                                    <span className="text-neutral-400">Ya pagó en cuotas:</span>
                                    <span className="font-bold">${resumen.totalPagado.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between text-[11px]">
                                    <span className="text-neutral-400">Interés total de los diarios:</span>
                                    <span className="font-bold text-emerald-400">+${resumen.gananciaLiberada.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between text-sm border-t border-neutral-800 pt-2">
                                    <span className="font-black text-amber-400">Nuevo Capital Periódico:</span>
                                    <span className="font-black text-amber-400">${resumen.saldoPendiente.toFixed(2)}</span>
                                </div>
                            </div>

                            <label className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 rounded-xl p-3 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={retirarGananciaDeCaja}
                                    onChange={(e) => setRetirarGananciaDeCaja(e.target.checked)}
                                    className="accent-emerald-600 w-4 h-4 mt-0.5"
                                />
                                <div>
                                    <p className="font-black text-emerald-900 text-[11px]">
                                        Retirar ganancia de caja hoy (${resumen.gananciaLiberada.toFixed(2)})
                                    </p>
                                    <p className="text-[10px] text-emerald-700">
                                        {retirarGananciaDeCaja
                                            ? 'El sistema descontará esta ganancia de tu caja disponible.'
                                            : 'No sacarás billetes hoy: tu caja disponible se mantendrá igual.'}
                                    </p>
                                </div>
                            </label>

                            <div className="space-y-2.5 border-t border-gray-100 pt-3">
                                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">
                                    2. Configurar nuevo préstamo periódico
                                </p>
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="block text-[9px] font-black uppercase text-gray-500 mb-1">Fecha Inicio (Corte)</label>
                                        <input
                                            type="date"
                                            value={fechaInicio}
                                            onChange={(e) => setFechaInicio(e.target.value)}
                                            className="w-full border border-gray-200 rounded-lg p-2 font-bold bg-gray-50"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[9px] font-black uppercase text-gray-500 mb-1">Fecha Desembolso (Cuadre)</label>
                                        <input
                                            type="date"
                                            value={fechaDesembolso}
                                            onChange={(e) => setFechaDesembolso(e.target.value)}
                                            className="w-full border border-gray-200 rounded-lg p-2 font-bold bg-gray-50"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[9px] font-black uppercase text-gray-500 mb-1">Interés (%)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={porcentajeInteres}
                                        onChange={(e) => setPorcentajeInteres(e.target.value)}
                                        className="w-full border border-gray-200 rounded-lg p-2 font-bold bg-gray-50"
                                    />
                                </div>

                                <div className="grid grid-cols-4 gap-1.5">
                                    {['semanal', 'quincenal', 'mensual', 'dias'].map(f => (
                                        <button
                                            key={f}
                                            type="button"
                                            onClick={() => setFrecuencia(f)}
                                            className={`py-2 rounded-lg text-[10px] font-black uppercase border ${frecuencia === f
                                                ? 'bg-amber-100 border-amber-400 text-amber-800'
                                                : 'bg-white border-gray-200 text-gray-500'
                                                }`}
                                        >
                                            {f === 'mensual' ? 'Mes' : f === 'dias' ? 'Días' : f}
                                        </button>
                                    ))}
                                </div>

                                {frecuencia === 'dias' && (
                                    <input
                                        type="number"
                                        min="1"
                                        value={diasPersonalizados}
                                        onChange={(e) => setDiasPersonalizados(e.target.value)}
                                        placeholder="Cada cuántos días"
                                        className="w-full border border-amber-200 rounded-lg p-2 font-bold text-center"
                                    />
                                )}

                                <p className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 text-center">
                                    Cuota de interés: ${resumen.valorCuotaInteres.toFixed(2)} • Primer corte: {calcularFechaCorte()}
                                </p>
                            </div>

                            {errorMsg && (
                                <p className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg p-2">
                                    {errorMsg}
                                </p>
                            )}
                        </>
                    )}
                </div>

                <div className="p-4 border-t border-gray-200 bg-gray-50 flex gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 bg-white border border-gray-300 text-gray-700 font-black py-3 rounded-xl text-[10px] uppercase tracking-wider"
                    >
                        Cancelar
                    </button>
                    <button
                        type="button"
                        disabled={cargando || guardando || resumen.saldoPendiente <= 0}
                        onClick={handleConfirmar}
                        className="flex-1 bg-amber-500 hover:bg-amber-600 text-neutral-950 font-black py-3 rounded-xl text-[10px] uppercase tracking-wider disabled:opacity-50"
                    >
                        {guardando ? 'Procesando...' : 'Unificar a Periódico'}
                    </button>
                </div>
            </div>
        </div>
    );
}