import { useState, useEffect, useMemo } from 'react';
import supabase from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { useNavigate, Link, useLocation } from 'react-router-dom';

const limpiarCachesCuadre = () => {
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

export default function NuevoPrestamo() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const clientePreseleccionado = location.state?.preselectClienteId || '';
    const prestamoARenovar = location.state?.prestamoARenovar || null;
    const prestamoPrevio = location.state?.prestamoPrevio || null;

    const mapearFrecuenciaInicial = () => {
        if (!prestamoPrevio) return 'diario';
        if (prestamoPrevio.tipo_prestamo !== 'mensual_interes') return 'diario';
        const f = prestamoPrevio.frecuencia;
        if (f === 'dias_7') return 'semanal';
        if (f === 'dias_15') return 'quincenal';
        if (f === 'mensual') return 'mensual';
        if (f?.startsWith('dias_')) return 'dias';
        return 'semanal';
    };

    const mapearDiasIniciales = () => {
        const f = prestamoPrevio?.frecuencia;
        if (f?.startsWith('dias_') && f !== 'dias_7' && f !== 'dias_15') {
            return f.split('_')[1];
        }
        return '';
    };

    const [clientes, setClientes] = useState([]);
    const [clienteId, setClienteId] = useState(clientePreseleccionado);

    const [tipoPrestamo, setTipoPrestamo] = useState(prestamoPrevio?.tipo_prestamo || 'cuota_fija');
    const [montoCapital, setMontoCapital] = useState('');
    const [interes, setInteres] = useState(prestamoPrevio?.tipo_prestamo === 'mensual_interes' ? '0' : '');

    const [frecuencia, setFrecuencia] = useState(mapearFrecuenciaInicial);
    const [numeroCuotas, setNumeroCuotas] = useState(30);
    const [diasPersonalizados, setDiasPersonalizados] = useState(mapearDiasIniciales);
    const [cobrador, setCobrador] = useState(prestamoPrevio?.cobrador || 'principal');
    const [esCapitalAjeno, setEsCapitalAjeno] = useState(Boolean(prestamoPrevio?.es_capital_ajeno));

    const [infoRenovacion, setInfoRenovacion] = useState(null);

    const hoyEstandar = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];
    const [fechaInicio, setFechaInicio] = useState(hoyEstandar);
    const [fechaDesembolso, setFechaDesembolso] = useState(hoyEstandar);
    const [desembolsoEditadoManual, setDesembolsoEditadoManual] = useState(false);
    const [guardando, setGuardando] = useState(false);

    useEffect(() => {
        if (user?.id) {
            supabase.from('clientes').select('id, nombre').eq('prestamista_id', user.id).order('nombre')
                .then(({ data }) => { if (data) setClientes(data); });
        }
    }, [user]);

    useEffect(() => {
        if (!prestamoARenovar) return;

        const cargarDatosRenovacion = async () => {
            const [{ data: pViejo }, { data: cuotasViejas }, { data: movsMensuales }] = await Promise.all([
                supabase
                    .from('prestamos')
                    .select('id, cliente_id, monto_capital, interes_total, monto_total, saldo_pendiente, valor_cuota, cobrador, es_capital_ajeno, tipo_prestamo, frecuencia')
                    .eq('id', prestamoARenovar)
                    .single(),
                supabase
                    .from('historial_pagos')
                    .select('id, estado_cobro, monto_recibido')
                    .eq('prestamo_id', prestamoARenovar),
                supabase
                    .from('movimientos_mensuales')
                    .select('id, tipo, monto')
                    .eq('prestamo_id', prestamoARenovar)
            ]);

            if (!pViejo) return;

            if (pViejo.tipo_prestamo === 'mensual_interes') {
                const capitalOriginalViejo = Number(pViejo.monto_capital || pViejo.monto_total || 0);
                const abonosCapital = (movsMensuales || [])
                    .filter(m => m.tipo === 'abono_capital')
                    .reduce((sum, m) => sum + Number(m.monto || 0), 0);

                const interesPagado = (movsMensuales || [])
                    .filter(m => m.tipo === 'pago_interes')
                    .reduce((sum, m) => sum + Number(m.monto || 0), 0);

                const capitalPendiente = pViejo.saldo_pendiente != null
                    ? Number(pViejo.saldo_pendiente)
                    : Math.max(0, capitalOriginalViejo - abonosCapital);

                setInfoRenovacion({
                    esPeriodico: true,
                    capitalOriginalViejo,
                    abonosCapital,
                    interesPagado,
                    saldoDescontado: capitalPendiente,
                    gananciaLiberada: interesPagado
                });
                setTipoPrestamo('mensual_interes');
            } else {
                const montoTotalViejo = Number(pViejo.monto_total || 0);
                const interesViejo = Number(pViejo.interes_total || 0);
                const capitalOriginalViejo = Math.max(0, montoTotalViejo - interesViejo);
                const valorCuotaVieja = Number(pViejo.valor_cuota || 0);

                const pagadas = (cuotasViejas || []).filter(c => c.estado_cobro === 'pagado');
                const pendientes = (cuotasViejas || []).filter(c => c.estado_cobro === 'pendiente' || c.estado_cobro === 'no_pago');

                const totalPagadoViejo = pagadas.reduce(
                    (sum, c) => sum + Number(c.monto_recibido || valorCuotaVieja),
                    0
                );
                const saldoDescontado = pendientes.length * valorCuotaVieja;
                const gananciaLiberada = Math.max(0, (totalPagadoViejo + saldoDescontado) - capitalOriginalViejo);

                setInfoRenovacion({
                    esPeriodico: false,
                    capitalOriginalViejo,
                    interesViejo,
                    montoTotalViejo,
                    valorCuotaVieja,
                    cuotasPagadasCount: pagadas.length,
                    cuotasPendientesCount: pendientes.length,
                    totalPagadoViejo,
                    saldoDescontado,
                    gananciaLiberada
                });
            }

            if (pViejo.cliente_id && !clienteId) setClienteId(pViejo.cliente_id);
            if (pViejo.cobrador) setCobrador(pViejo.cobrador);
            setEsCapitalAjeno(Boolean(pViejo.es_capital_ajeno));
        };

        cargarDatosRenovacion();
    }, [prestamoARenovar]);

    const efectivoNetoEntregar = useMemo(() => {
        if (!infoRenovacion || montoCapital === '') return null;
        const nuevoCap = parseFloat(montoCapital) || 0;
        return nuevoCap - infoRenovacion.saldoDescontado;
    }, [infoRenovacion, montoCapital]);

    const handleCambiarTipoPrestamo = (nuevoTipo) => {
        setTipoPrestamo(nuevoTipo);
        if (nuevoTipo === 'mensual_interes') {
            setFrecuencia('semanal');
            setInteres('0');
        } else {
            setFrecuencia('diario');
            setNumeroCuotas(30);
            setInteres('');
        }
    };

    const handleCambiarFechaInicio = (nuevaFecha) => {
        setFechaInicio(nuevaFecha);
        if (!desembolsoEditadoManual && nuevaFecha >= hoyEstandar) {
            setFechaDesembolso(nuevaFecha);
        }
    };

    const sumarDias = (fechaBaseStr, dias) => {
        const [a, m, d] = fechaBaseStr.split('-').map(Number);
        const fecha = new Date(Date.UTC(a, m - 1, d));
        fecha.setUTCDate(fecha.getUTCDate() + dias);
        return fecha.toISOString().split('T')[0];
    };

    const sumarMesesPreservandoDia = (fechaBaseStr, mesesAMultiplicar) => {
        const [anioIni, mesIni, diaIni] = fechaBaseStr.split('-').map(Number);
        const fechaDestino = new Date(Date.UTC(anioIni, mesIni - 1 + mesesAMultiplicar, 1));
        const anioDestino = fechaDestino.getUTCFullYear();
        const mesDestino = fechaDestino.getUTCMonth();
        const ultimoDia = new Date(Date.UTC(anioDestino, mesDestino + 1, 0)).getUTCDate();
        const diaEfectivo = Math.min(diaIni, ultimoDia);
        return `${anioDestino}-${String(mesDestino + 1).padStart(2, '0')}-${String(diaEfectivo).padStart(2, '0')}`;
    };

    const handleCrearPrestamo = async (e) => {
        e.preventDefault();

        const capital = parseFloat(montoCapital);
        const interesTotal = tipoPrestamo === 'cuota_fija' ? parseFloat(interes) : 0;

        if (!clienteId || capital <= 0 || !fechaInicio) {
            alert("Por favor, ingrese valores válidos mayores a cero.");
            return;
        }

        if (infoRenovacion && capital < infoRenovacion.saldoDescontado) {
            alert(`El nuevo capital ($${capital.toFixed(2)}) no puede ser menor al saldo pendiente a descontar ($${infoRenovacion.saldoDescontado.toFixed(2)}).`);
            return;
        }

        setGuardando(true);
        const montoTotal = capital + interesTotal;
        let valorCuota = 0;
        let cuotasFinales = 1;
        let frecAGuardar = frecuencia;

        if (tipoPrestamo === 'cuota_fija') {
            cuotasFinales = parseInt(numeroCuotas, 10);
            valorCuota = (montoTotal / cuotasFinales).toFixed(2);
        } else {
            valorCuota = (capital * 0.20).toFixed(2);
            if (frecuencia === 'dias') {
                const diasInt = parseInt(diasPersonalizados, 10) || 30;
                frecAGuardar = `dias_${diasInt}`;
            } else if (frecuencia === 'semanal') {
                frecAGuardar = 'dias_7';
            } else if (frecuencia === 'quincenal') {
                frecAGuardar = 'dias_15';
            } else {
                frecAGuardar = 'mensual';
            }
        }

        const fechaSalidaCaja = fechaDesembolso || fechaInicio;

        const { data: prestamo, error: errorPrestamo } = await supabase
            .from('prestamos')
            .insert([{
                prestamista_id: user.id,
                cliente_id: clienteId,
                monto_capital: capital,
                interes_total: interesTotal,
                monto_total: montoTotal,
                saldo_pendiente: montoTotal,
                frecuencia: frecAGuardar,
                valor_cuota: valorCuota,
                fecha_inicio: fechaInicio,
                fecha_desembolso: fechaSalidaCaja,
                cobrador,
                tipo_prestamo: tipoPrestamo,
                es_capital_ajeno: esCapitalAjeno
            }]).select().single();

        if (!errorPrestamo && prestamo) {
            const pagosGenerados = [];

            if (tipoPrestamo === 'cuota_fija') {
                let fechaIterativa = fechaInicio;
                for (let i = 1; i <= cuotasFinales; i++) {
                    fechaIterativa = sumarDias(fechaIterativa, 1);
                    pagosGenerados.push({
                        prestamo_id: prestamo.id,
                        fecha_cobro: fechaIterativa,
                        estado_cobro: 'pendiente',
                        monto_recibido: 0
                    });
                }
            } else {
                let fechaCobroStr = '';

                if (frecuencia === 'dias') {
                    const diasInt = parseInt(diasPersonalizados, 10) || 30;
                    fechaCobroStr = sumarDias(fechaInicio, diasInt);
                } else if (frecuencia === 'semanal') {
                    fechaCobroStr = sumarDias(fechaInicio, 7);
                } else if (frecuencia === 'quincenal') {
                    fechaCobroStr = sumarDias(fechaInicio, 15);
                } else {
                    fechaCobroStr = sumarMesesPreservandoDia(fechaInicio, 1);
                }

                pagosGenerados.push({
                    prestamo_id: prestamo.id,
                    fecha_cobro: fechaCobroStr,
                    estado_cobro: 'pendiente',
                    monto_recibido: 0
                });

                await supabase.from('movimientos_mensuales').insert([{
                    prestamo_id: prestamo.id,
                    fecha: fechaInicio,
                    tipo: 'corte_mes',
                    monto: capital,
                    notas: prestamoARenovar
                        ? `Renovación de préstamo. Descontado saldo anterior: $${(infoRenovacion?.saldoDescontado || 0).toFixed(2)}. Primer corte: ${fechaCobroStr}`
                        : `Inicio del préstamo. Vencimiento del primer corte: ${fechaCobroStr}`
                }]);
            }

            if (pagosGenerados.length > 0) await supabase.from('historial_pagos').insert(pagosGenerados);

            if (prestamoARenovar) {
                await supabase
                    .from('prestamos')
                    .update({ saldo_pendiente: 0, estado: 'renovado', fecha_cierre: fechaSalidaCaja })
                    .eq('id', prestamoARenovar);

                const { data: prestamoViejo } = await supabase
                    .from('prestamos')
                    .select('valor_cuota, tipo_prestamo')
                    .eq('id', prestamoARenovar)
                    .single();

                if (prestamoViejo && prestamoViejo.tipo_prestamo !== 'mensual_interes') {
                    await supabase.from('historial_pagos')
                        .update({
                            estado_cobro: 'renovado',
                            monto_recibido: prestamoViejo.valor_cuota,
                            fecha_cobro: fechaSalidaCaja,
                            fecha_pago_real: fechaSalidaCaja
                        })
                        .eq('prestamo_id', prestamoARenovar)
                        .in('estado_cobro', ['pendiente', 'no_pago']);
                } else if (prestamoViejo && prestamoViejo.tipo_prestamo === 'mensual_interes') {
                    await supabase.from('historial_pagos')
                        .update({
                            estado_cobro: 'renovado',
                            monto_recibido: infoRenovacion?.saldoDescontado || 0,
                            fecha_cobro: fechaSalidaCaja,
                            fecha_pago_real: fechaSalidaCaja
                        })
                        .eq('prestamo_id', prestamoARenovar)
                        .in('estado_cobro', ['pendiente', 'no_pago']);
                }

                const previos = JSON.parse(localStorage.getItem('anubis_cierres_post_cuadre') || '[]');
                if (!previos.includes(prestamoARenovar)) {
                    localStorage.setItem('anubis_cierres_post_cuadre', JSON.stringify([...previos, prestamoARenovar]));
                }
            }

            limpiarCachesCuadre();
            navigate('/dashboard');
        } else {
            alert("Error al crear préstamo: " + (errorPrestamo ? errorPrestamo.message : "Error desconocido"));
        }
        setGuardando(false);
    };

    const calcularSiguienteCorte = () => {
        if (!fechaInicio) return '';
        if (tipoPrestamo === 'mensual_interes') {
            if (frecuencia === 'dias') {
                const d = parseInt(diasPersonalizados, 10) || 0;
                if (d === 0) return '...';
                return sumarDias(fechaInicio, d);
            } else if (frecuencia === 'semanal') {
                return sumarDias(fechaInicio, 7);
            } else if (frecuencia === 'quincenal') {
                return sumarDias(fechaInicio, 15);
            }
            return sumarMesesPreservandoDia(fechaInicio, 1);
        }
        return '';
    };

    return (
        <div className="min-h-screen bg-gray-50 p-3 pb-20 overflow-x-hidden w-full font-sans">
            <div className="max-w-md mx-auto space-y-3">
                {/* Cabecera */}
                <div className="flex items-center justify-between">
                    <Link to="/dashboard" className="text-neutral-400 hover:text-amber-600 transition flex items-center gap-1 font-bold text-xs uppercase tracking-widest">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                        Volver
                    </Link>
                    <h1 className="text-lg font-black text-neutral-900 tracking-widest uppercase">
                        {prestamoARenovar ? 'Renovar Préstamo' : 'Nuevo Préstamo'}
                    </h1>
                </div>

                {/* Resumen renovación */}
                {infoRenovacion && (
                    <div className="bg-neutral-900 text-white p-3.5 rounded-2xl shadow-md border border-amber-500/40 space-y-2">
                        <div className="flex justify-between items-center border-b border-neutral-800 pb-1.5 gap-2">
                            <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                                Liquidación por Renovación
                            </span>
                            <span className="text-[9px] font-bold text-neutral-400 text-right tabular-nums">
                                {infoRenovacion.esPeriodico
                                    ? `Cap. $${infoRenovacion.capitalOriginalViejo.toFixed(2)} • Abono $${infoRenovacion.abonosCapital.toFixed(2)}`
                                    : `${infoRenovacion.cuotasPagadasCount} pagadas / ${infoRenovacion.cuotasPendientesCount} pend.`}
                            </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="bg-neutral-800/80 p-2 rounded-xl">
                                <span className="block text-[9px] uppercase font-bold text-neutral-400 leading-tight">
                                    {infoRenovacion.esPeriodico ? 'Cap. Pendiente Desc.' : 'Saldo Descontado'}
                                </span>
                                <span className="font-black text-amber-400 text-sm tabular-nums">-${infoRenovacion.saldoDescontado.toFixed(2)}</span>
                            </div>
                            <div className="bg-emerald-950/80 border border-emerald-700/40 p-2 rounded-xl">
                                <span className="block text-[9px] uppercase font-bold text-emerald-300 leading-tight">
                                    {infoRenovacion.esPeriodico ? 'Interés Pagado' : 'Ganancia Liberada'}
                                </span>
                                <span className="font-black text-emerald-400 text-sm tabular-nums">+${infoRenovacion.gananciaLiberada.toFixed(2)}</span>
                            </div>
                        </div>
                        {efectivoNetoEntregar !== null && (
                            <div className="bg-amber-500/15 border border-amber-500/30 rounded-xl px-2.5 py-2 flex justify-between items-center gap-2">
                                <span className="text-[9px] font-black uppercase tracking-wider text-amber-200 leading-tight">
                                    Efectivo a Entregar (Sale de Caja):
                                </span>
                                <span className={`font-black text-sm tabular-nums shrink-0 ${efectivoNetoEntregar >= 0 ? 'text-amber-400' : 'text-red-400'}`}>
                                    ${efectivoNetoEntregar.toFixed(2)}
                                </span>
                            </div>
                        )}
                    </div>
                )}

                {/* Formulario compacto */}
                <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-full h-1 bg-amber-500"></div>

                    <form onSubmit={handleCrearPrestamo} className="space-y-3.5">
                        <div className="bg-gray-50 p-2.5 rounded-xl border border-gray-200">
                            <label className="block text-[9px] font-black uppercase tracking-widest text-neutral-800 mb-1.5">Modelo de Préstamo</label>
                            <div className="grid grid-cols-2 gap-2">
                                <label className={`border px-2.5 py-2 rounded-xl text-center text-xs font-black uppercase tracking-wider cursor-pointer transition flex flex-col items-center justify-center leading-tight ${tipoPrestamo === 'cuota_fija' ? 'bg-amber-100 border-amber-400 text-amber-800 shadow-sm' : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
                                    <input type="radio" name="tipoPrestamo" value="cuota_fija" checked={tipoPrestamo === 'cuota_fija'} onChange={() => handleCambiarTipoPrestamo('cuota_fija')} className="hidden" />
                                    Cuota Fija
                                    <span className="text-[8px] font-medium normal-case tracking-normal">Sólo Diario (Rígido)</span>
                                </label>
                                <label className={`border px-2.5 py-2 rounded-xl text-center text-xs font-black uppercase tracking-wider cursor-pointer transition flex flex-col items-center justify-center leading-tight ${tipoPrestamo === 'mensual_interes' ? 'bg-amber-100 border-amber-400 text-amber-800 shadow-sm' : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
                                    <input type="radio" name="tipoPrestamo" value="mensual_interes" checked={tipoPrestamo === 'mensual_interes'} onChange={() => handleCambiarTipoPrestamo('mensual_interes')} className="hidden" />
                                    Interés Abierto
                                    <span className="text-[8px] font-medium normal-case tracking-normal">Capital flexible</span>
                                </label>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                                <label className="block text-[9px] font-black uppercase tracking-widest text-gray-500 mb-0.5">
                                    Fecha de Inicio (Contrato)
                                </label>
                                <input
                                    type="date"
                                    value={fechaInicio}
                                    onChange={(e) => handleCambiarFechaInicio(e.target.value)}
                                    required
                                    className="w-full border border-gray-200 rounded-xl px-2.5 py-2 bg-gray-50 outline-none focus:border-amber-500 font-bold text-xs text-gray-800 transition"
                                />
                            </div>
                            <div>
                                <label className="block text-[9px] font-black uppercase tracking-widest text-rose-700 mb-0.5">
                                    Salida de Caja (Entrega)
                                </label>
                                <input
                                    type="date"
                                    value={fechaDesembolso}
                                    onChange={(e) => {
                                        setFechaDesembolso(e.target.value);
                                        setDesembolsoEditadoManual(true);
                                    }}
                                    required
                                    className="w-full border border-rose-200 rounded-xl px-2.5 py-2 bg-rose-50/40 outline-none focus:border-rose-500 font-bold text-xs text-gray-800 transition"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-[9px] font-black uppercase tracking-widest text-gray-500 mb-0.5">Cliente</label>
                            <select value={clienteId} onChange={(e) => setClienteId(e.target.value)} required className="w-full border border-gray-200 rounded-xl px-3 py-2.5 bg-gray-50 outline-none focus:border-amber-500 font-bold text-xs sm:text-sm text-gray-800 transition">
                                <option value="">Seleccione un cliente...</option>
                                {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                            </select>
                        </div>

                        <div className={`grid ${tipoPrestamo === 'cuota_fija' ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5`}>
                            <div>
                                <label className="block text-[9px] font-black uppercase tracking-widest text-gray-500 mb-0.5">Capital ($)</label>
                                <input type="number" step="0.01" min="0.01" value={montoCapital} onChange={(e) => setMontoCapital(e.target.value)} className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-gray-50 outline-none focus:border-amber-500 font-bold text-sm text-gray-800 transition text-center tabular-nums" required placeholder="Ej. 100" />
                            </div>
                            {tipoPrestamo === 'cuota_fija' && (
                                <div>
                                    <label className="block text-[9px] font-black uppercase tracking-widest text-gray-500 mb-0.5">Interés Total ($)</label>
                                    <input type="number" step="0.01" min="0" value={interes} onChange={(e) => setInteres(e.target.value)} className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-gray-50 outline-none focus:border-amber-500 font-bold text-sm text-gray-800 transition text-center tabular-nums" required placeholder="Ej. 20" />
                                </div>
                            )}
                        </div>

                        <div className="bg-purple-50/50 border border-purple-100 px-3 py-2 rounded-xl flex items-center justify-between gap-4">
                            <h3 className="text-[10px] font-black text-purple-900 uppercase tracking-widest">Terceros</h3>
                            <label className="relative inline-flex items-center cursor-pointer shrink-0">
                                <input
                                    type="checkbox"
                                    className="sr-only peer"
                                    checked={esCapitalAjeno}
                                    onChange={(e) => setEsCapitalAjeno(e.target.checked)}
                                />
                                <div className="w-10 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-5 peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600"></div>
                            </label>
                        </div>

                        <div className="bg-gray-50/50 border border-gray-100 p-2.5 rounded-xl space-y-2">
                            <label className="block text-[9px] font-black uppercase tracking-widest text-gray-500">Frecuencia de Cobro</label>

                            {tipoPrestamo === 'cuota_fija' ? (
                                <>
                                    <div className="border p-2 rounded-xl text-center text-[10px] font-black uppercase tracking-wider bg-amber-50 border-amber-400 text-amber-700 shadow-sm cursor-not-allowed">
                                        DIARIO (Única opción)
                                    </div>
                                    <div className="pt-2 border-t border-gray-200">
                                        <label className="block text-[9px] font-black uppercase tracking-widest text-amber-600 mb-0.5">Nº de Cuotas (Cantidad de Pagos)</label>
                                        <input
                                            type="number"
                                            value={numeroCuotas}
                                            readOnly
                                            className="w-full border border-gray-200 rounded-xl p-2 bg-gray-100 font-black text-xs text-gray-500 text-center shadow-inner cursor-not-allowed outline-none select-none tabular-nums"
                                        />
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5">
                                        {['semanal', 'quincenal', 'mensual', 'dias'].map(f => (
                                            <label key={f} className={`border p-2 rounded-xl text-center text-[10px] font-black uppercase tracking-wider cursor-pointer transition ${frecuencia === f ? 'bg-amber-50 border-amber-400 text-amber-700 shadow-sm' : 'bg-white border-gray-200 text-gray-400 hover:bg-gray-50'}`}>
                                                <input type="radio" name="frecuencia" value={f} checked={frecuencia === f} onChange={() => setFrecuencia(f)} className="hidden" />
                                                {f === 'mensual' ? 'Mes a mes' : f === 'dias' ? 'Especial' : f}
                                            </label>
                                        ))}
                                    </div>
                                    {frecuencia === 'dias' && (
                                        <div className="pt-2 border-t border-gray-200">
                                            <label className="block text-[9px] font-black uppercase tracking-widest text-amber-600 mb-0.5">El interés se generará cada (Días)</label>
                                            <input type="number" min="1" value={diasPersonalizados} onChange={(e) => setDiasPersonalizados(e.target.value)} className="w-full border border-amber-200 rounded-xl p-2 bg-white outline-none focus:border-amber-500 font-black text-xs text-amber-900 transition text-center shadow-inner tabular-nums" required placeholder="Ej. 40" autoFocus />
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        <div>
                            <label className="block text-[9px] font-black uppercase tracking-widest text-gray-500 mb-1">¿Quién cobra este crédito?</label>
                            <div className="grid grid-cols-2 gap-2">
                                {[{ id: 'principal', label: 'Yo' }, { id: 'ayudante', label: 'Ayudante' }].map(c => (
                                    <label key={c.id} className={`border p-2 rounded-xl text-center text-xs font-black uppercase tracking-wider cursor-pointer transition ${cobrador === c.id ? 'bg-neutral-900 border-neutral-900 text-amber-500 shadow-sm' : 'bg-white border-gray-200 text-gray-400 hover:bg-gray-50'}`}>
                                        <input type="radio" name="cobrador" value={c.id} checked={cobrador === c.id} onChange={() => setCobrador(c.id)} className="hidden" />
                                        {c.label}
                                    </label>
                                ))}
                            </div>
                        </div>

                        {montoCapital && (
                            <div className="bg-amber-50/50 p-3 rounded-xl border border-amber-200 text-center">
                                {tipoPrestamo === 'cuota_fija' && interes !== '' ? (
                                    <>
                                        <p className="text-[10px] text-amber-600 font-black uppercase tracking-widest mb-0.5 tabular-nums">
                                            Total a cobrar: ${(parseFloat(montoCapital) + parseFloat(interes || 0)).toFixed(2)}
                                        </p>
                                        <p className="text-lg sm:text-xl text-amber-600 font-black tabular-nums leading-tight">
                                            {numeroCuotas || 0} Pagos de: ${((parseFloat(montoCapital) + parseFloat(interes || 0)) / (parseInt(numeroCuotas, 10) || 1)).toFixed(2)}
                                        </p>
                                    </>
                                ) : tipoPrestamo === 'mensual_interes' ? (
                                    <>
                                        <p className="text-[9px] text-amber-600 font-black uppercase tracking-widest mb-0.5">Capital en Préstamo</p>
                                        <p className="text-xl text-amber-600 font-black tabular-nums leading-tight">${parseFloat(montoCapital).toFixed(2)}</p>
                                        <p className="text-[11px] text-amber-700 font-bold mt-1.5 bg-amber-100 inline-block px-2.5 py-0.5 rounded-full">
                                            Próximo corte: {calcularSiguienteCorte()}
                                        </p>
                                    </>
                                ) : null}
                            </div>
                        )}

                        <button type="submit" disabled={guardando} className="w-full bg-amber-500 text-white py-3 rounded-xl font-black text-xs sm:text-sm uppercase tracking-widest hover:bg-amber-600 transition shadow-sm flex justify-center items-center gap-2">
                            {guardando ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div> : <>Confirmar Préstamo</>}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
}