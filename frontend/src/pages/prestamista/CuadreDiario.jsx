import { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import supabase from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { formatearFechaLatam } from '../../utils/calculos/finanzasCalculos';
import { obtenerCuadreConsolidadoPorFecha, resumirMovimientosCuadre } from '../../utils/calculos/cuadreDiarioCalculos';
import { generarCuadreDiarioPDF } from '../../utils/pdf/generarCuadreDiarioPDF';
import CuadreFlujoAcordeones from '../../components/CuadreFlujoAcordeones';

const getFechaLocal = (diasOffset = 0) => {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() + diasOffset);
    return new Date(fecha.getTime() - fecha.getTimezoneOffset() * 60000).toISOString().split('T')[0];
};

const getFechaAnterior = (fechaStr) => {
    const [y, m, d] = fechaStr.split('-').map(Number);
    const prev = new Date(y, m - 1, d - 1);
    return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}-${String(prev.getDate()).padStart(2, '0')}`;
};

const FECHA_CORTE_HISTORICO = '2026-11-28';
const LOTE_SCROLL = 20;

export default function CuadreDiario() {
    const { user } = useAuth();
    const hoyStr = getFechaLocal(0);
    const ayerStr = getFechaLocal(-1);

    const [fechaSeleccionada, setFechaSeleccionada] = useState(hoyStr);
    const [cobradorFiltro, setCobradorFiltro] = useState('todos');
    const [categoriaFiltro, setCategoriaFiltro] = useState('todos');

    const cacheKey = user?.id ? `anubis_cuadre_v1_${user.id}_${fechaSeleccionada}` : null;

    const [movimientos, setMovimientos] = useState(() => {
        if (!cacheKey) return [];
        try { return JSON.parse(sessionStorage.getItem(cacheKey)) || []; } catch { return []; }
    });
    const [inyeccionesDia, setInyeccionesDia] = useState(0);
    const [cajaDisponibleActual, setCajaDisponibleActual] = useState(null);
    const [cajaInicialSQL, setCajaInicialSQL] = useState(null);
    const [ajenoInicialAcumulado, setAjenoInicialAcumulado] = useState(0);
    const [ajenoAcumulado, setAjenoAcumulado] = useState(0);

    const [cargando, setCargando] = useState(() => {
        if (!cacheKey) return true;
        try { return !sessionStorage.getItem(cacheKey); } catch { return true; }
    });

    const [verCobros, setVerCobros] = useState(false);
    const [verSalidas, setVerSalidas] = useState(false);
    const [verRenovaciones, setVerRenovaciones] = useState(false);

    const [limiteCobros, setLimiteCobros] = useState(LOTE_SCROLL);
    const [limiteSalidas, setLimiteSalidas] = useState(LOTE_SCROLL);
    const [limiteRenovaciones, setLimiteRenovaciones] = useState(LOTE_SCROLL);

    useEffect(() => {
        if (!user?.id || !cacheKey) return;
        let activo = true;

        let tieneCache = false;
        try {
            const guardado = sessionStorage.getItem(cacheKey);
            if (guardado) {
                setMovimientos(JSON.parse(guardado));
                setCargando(false);
                tieneCache = true;
            }
        } catch {
            tieneCache = false;
        }
        if (!tieneCache) setCargando(true);

        const cargar = async () => {
            let cierresManualesHoy = [];
            try {
                cierresManualesHoy = JSON.parse(localStorage.getItem('anubis_cierres_post_cuadre') || '[]');
            } catch {
                cierresManualesHoy = [];
            }

            const fechaAnterior = getFechaAnterior(fechaSeleccionada);

            const [data, resIny, resCaja, resCajaPrev, resAjenos] = await Promise.all([
                obtenerCuadreConsolidadoPorFecha(user.id, fechaSeleccionada),
                supabase
                    .from('inyecciones_caja')
                    .select('monto')
                    .eq('prestamista_id', user.id)
                    .eq('fecha', fechaSeleccionada),
                fechaSeleccionada >= FECHA_CORTE_HISTORICO
                    ? supabase.rpc('obtener_caja_en_fecha', {
                        p_prestamista_id: user.id,
                        p_fecha: fechaSeleccionada,
                        p_cierres_manuales: cierresManualesHoy
                    })
                    : Promise.resolve({ data: null }),
                fechaAnterior >= FECHA_CORTE_HISTORICO
                    ? supabase.rpc('obtener_caja_en_fecha', {
                        p_prestamista_id: user.id,
                        p_fecha: fechaAnterior,
                        p_cierres_manuales: cierresManualesHoy
                    })
                    : Promise.resolve({ data: null }),
                // Mismo cálculo de capital ajeno cobrado que hace ListaPrestamos.jsx
                supabase
                    .from('historial_pagos')
                    .select(`
                        monto_recibido, fecha_cobro, fecha_pago_real, estado_cobro,
                        prestamos!inner ( id, prestamista_id, estado, es_capital_ajeno, valor_cuota )
                    `)
                    .eq('prestamos.prestamista_id', user.id)
                    .eq('prestamos.estado', 'activo')
                    .eq('prestamos.es_capital_ajeno', true)
                    .in('estado_cobro', ['pagado', 'renovado'])
                    .range(0, 4999)
            ]);

            if (!activo) return;

            setMovimientos(data);
            setCargando(false);
            try { sessionStorage.setItem(cacheKey, JSON.stringify(data)); } catch { /* noop */ }

            const sumaIny = (resIny.data || []).reduce((acc, row) => acc + Number(row.monto || 0), 0);
            setInyeccionesDia(Number(sumaIny.toFixed(2)));

            setCajaDisponibleActual(
                resCaja?.data !== null && resCaja?.data !== undefined
                    ? Number(resCaja.data || 0)
                    : null
            );

            setCajaInicialSQL(
                resCajaPrev?.data !== null && resCajaPrev?.data !== undefined
                    ? Number(resCajaPrev.data || 0)
                    : null
            );

            let totalCobradoAjenoPrev = 0;
            let totalCobradoAjeno = 0;

            (resAjenos?.data || []).forEach((pago) => {
                const fechaPago = pago.fecha_pago_real || pago.fecha_cobro;
                const monto = Number(pago.monto_recibido || pago.prestamos?.valor_cuota || 0);
                if (fechaPago && fechaPago <= fechaAnterior) {
                    totalCobradoAjenoPrev += monto;
                }
                if (fechaPago && fechaPago <= fechaSeleccionada) {
                    totalCobradoAjeno += monto;
                }
            });

            setAjenoInicialAcumulado(Number(totalCobradoAjenoPrev.toFixed(2)));
            setAjenoAcumulado(Number(totalCobradoAjeno.toFixed(2)));
        };

        cargar();
        return () => { activo = false; };
    }, [user?.id, fechaSeleccionada, cacheKey]);

    useEffect(() => {
        setLimiteCobros(LOTE_SCROLL);
        setLimiteSalidas(LOTE_SCROLL);
        setLimiteRenovaciones(LOTE_SCROLL);
    }, [fechaSeleccionada, cobradorFiltro, categoriaFiltro]);

    const movimientosFiltrados = useMemo(() => {
        return movimientos.filter(m => {
            const pasaCobrador = cobradorFiltro === 'todos' || m.cobrador === cobradorFiltro;
            const pasaCategoria = categoriaFiltro === 'todos' || m.categoria === categoriaFiltro;
            return pasaCobrador && pasaCategoria;
        });
    }, [movimientos, cobradorFiltro, categoriaFiltro]);

    const resumen = useMemo(() => resumirMovimientosCuadre(movimientosFiltrados), [movimientosFiltrados]);

    const desgloseGananciaCobros = useMemo(() => {
        let diarios = 0;
        let periodicos = 0;
        movimientosFiltrados.forEach(m => {
            if (!m.esRenovacion && !m.esSalida) {
                const g = Number(m.gananciaCobros || 0);
                if (m.categoria === 'diario') diarios += g;
                else if (m.categoria === 'periodico') periodicos += g;
            }
        });
        return { diarios: Number(diarios.toFixed(2)), periodicos: Number(periodicos.toFixed(2)) };
    }, [movimientosFiltrados]);

    const gananciaTotalEnCaja = useMemo(
        () => Number((desgloseGananciaCobros.diarios + resumen.gananciaRenovacion).toFixed(2)),
        [desgloseGananciaCobros.diarios, resumen.gananciaRenovacion]
    );

    const gananciaTotalDia = useMemo(
        () => Number((resumen.gananciaCobros + resumen.gananciaRenovacion).toFixed(2)),
        [resumen.gananciaCobros, resumen.gananciaRenovacion]
    );

    // Variación propia del día (coincide exacto con obtener_caja_en_fecha)
    const flujoNetoPropio = useMemo(
        () => Number((resumen.cajaPropia - resumen.salidaPropia - resumen.gananciaRenovacion).toFixed(2)),
        [resumen.cajaPropia, resumen.salidaPropia, resumen.gananciaRenovacion]
    );

    const flujoNetoAjeno = useMemo(
        () => Number((resumen.ajeno - resumen.salidaAjena).toFixed(2)),
        [resumen.ajeno, resumen.salidaAjena]
    );

    const mostrarInyecciones = inyeccionesDia > 0 && categoriaFiltro === 'todos' && cobradorFiltro === 'todos';
    const mostrarArqueoCaja = categoriaFiltro === 'todos' && cobradorFiltro === 'todos' && cajaDisponibleActual !== null;

    const variacionPropiaCaja = Number((flujoNetoPropio + (mostrarInyecciones ? inyeccionesDia : 0)).toFixed(2));
    const variacionTotalCaja = Number((variacionPropiaCaja + flujoNetoAjeno).toFixed(2));

    const cajaFinalDia = mostrarArqueoCaja ? cajaDisponibleActual : null; // SQL (solo propio)
    const cajaInicialDia = mostrarArqueoCaja
        ? (cajaInicialSQL !== null ? cajaInicialSQL : Number((cajaDisponibleActual - variacionPropiaCaja).toFixed(2)))
        : null;
    const cajaInicialTotal = mostrarArqueoCaja
        ? Number((cajaInicialDia + ajenoInicialAcumulado).toFixed(2))
        : null;

    const cajaFinalPropia = mostrarArqueoCaja
        ? Number((cajaInicialDia + variacionPropiaCaja).toFixed(2))
        : null;
    const cajaFinalTotal = mostrarArqueoCaja
        ? Number((cajaFinalPropia + ajenoAcumulado).toFixed(2))
        : null;

    // La diferencia con SQL se compara solo contra lo propio (evita falsas alertas por capital ajeno)
    const diferenciaArqueo = mostrarArqueoCaja
        ? Number((cajaFinalDia - cajaFinalPropia).toFixed(2))
        : 0;

    const cobrosDelDia = useMemo(() => movimientosFiltrados.filter(m => !m.esRenovacion && !m.esSalida), [movimientosFiltrados]);
    const salidasDelDia = useMemo(() => movimientosFiltrados.filter(m => m.esSalida), [movimientosFiltrados]);
    const renovacionesDelDia = useMemo(() => movimientosFiltrados.filter(m => m.esRenovacion), [movimientosFiltrados]);

    const manejarScrollInfinito = useCallback((e, totalItems, setLimite) => {
        const { scrollTop, clientHeight, scrollHeight } = e.currentTarget;
        if (scrollTop + clientHeight >= scrollHeight - 40) {
            setLimite(prev => (prev < totalItems ? Math.min(totalItems, prev + LOTE_SCROLL) : prev));
        }
    }, []);

    return (
        <div className="min-h-screen bg-gray-50 p-4 pb-20 overflow-x-hidden w-full font-sans">
            <div className="max-w-2xl mx-auto space-y-4">

                <div className="flex items-center justify-between">
                    <Link to="/dashboard" className="text-neutral-400 hover:text-amber-600 transition flex items-center gap-1 font-bold text-xs uppercase tracking-widest">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                        Volver
                    </Link>

                    <div className="flex items-center gap-2.5">
                        <button
                            type="button"
                            disabled={cargando}
                            onClick={() =>
                                generarCuadreDiarioPDF({
                                    fechaSeleccionada,
                                    categoriaFiltro,
                                    cobradorFiltro,
                                    resumen,
                                    desgloseGananciaCobros,
                                    gananciaTotalEnCaja,
                                    flujoNetoRealCaja: flujoNetoPropio,
                                    cajaInicialDia,
                                    cajaFinalDia,
                                    ajenoInicialAcumulado,
                                    ajenoAcumulado,
                                    inyeccionesDia,
                                    cobrosDelDia,
                                    salidasDelDia,
                                    renovacionesDelDia
                                })
                            }
                            className="bg-neutral-900 hover:bg-black text-amber-400 disabled:opacity-40 px-3 py-1.5 rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center gap-1.5 shadow-sm transition"
                        >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                            PDF
                        </button>
                        <h1 className="text-xl font-black text-neutral-900 tracking-widest uppercase">Cuadre del Día</h1>
                    </div>
                </div>

                {/* Filtros */}
                <div className="bg-white p-3.5 rounded-2xl shadow-sm border border-gray-100 space-y-2.5">
                    <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-xl">
                        {[{ id: 'todos', label: 'Todos' }, { id: 'diario', label: 'Diarios' }, { id: 'periodico', label: 'Periódicos' }].map(tab => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setCategoriaFiltro(tab.id)}
                                className={`py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition ${categoriaFiltro === tab.id ? 'bg-neutral-900 text-amber-400 shadow-sm' : 'text-gray-500 hover:text-neutral-800'}`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                        <div className="flex-1 flex items-center gap-1.5">
                            <input
                                type="date"
                                value={fechaSeleccionada}
                                onChange={(e) => setFechaSeleccionada(e.target.value)}
                                className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm font-bold text-gray-800 outline-none focus:border-amber-500 transition"
                            />
                            <button type="button" onClick={() => setFechaSeleccionada(ayerStr)} className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase border transition ${fechaSeleccionada === ayerStr ? 'bg-neutral-900 text-amber-400 border-neutral-900' : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'}`}>Ayer</button>
                            <button type="button" onClick={() => setFechaSeleccionada(hoyStr)} className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase border transition ${fechaSeleccionada === hoyStr ? 'bg-amber-500 text-neutral-950 border-amber-500' : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'}`}>Hoy</button>
                        </div>

                        <select value={cobradorFiltro} onChange={(e) => setCobradorFiltro(e.target.value)} className="sm:w-44 bg-gray-50 border border-gray-200 text-gray-800 rounded-xl px-3 py-2 outline-none font-bold text-sm focus:border-amber-500 transition">
                            <option value="todos">Todos los cobradores</option>
                            <option value="principal">Solo Míos</option>
                            <option value="ayudante">Ayudante</option>
                        </select>
                    </div>
                </div>

                {/* Estado de Cuenta Lineal (de arriba hacia abajo) */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                    {/* 1. Punto de partida: Caja Inicial */}
                    {mostrarArqueoCaja ? (
                        <div className="bg-neutral-900 text-white px-5 py-4 flex items-center justify-between gap-3">
                            <div>
                                <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">
                                    Caja Inicial (Propio + Ajeno) • {formatearFechaLatam(fechaSeleccionada)}
                                </p>
                                <p className="text-[11px] text-neutral-400">Saldo con el que abriste la jornada</p>
                                {!cargando && ajenoInicialAcumulado > 0 && (
                                    <p className="text-[11px] font-bold text-amber-400 mt-0.5">
                                        Propio: ${cajaInicialDia.toFixed(2)} • Ajeno: ${ajenoInicialAcumulado.toFixed(2)}
                                    </p>
                                )}
                            </div>
                            <p className="text-2xl font-black tracking-tight shrink-0">
                                {cargando ? '...' : `$${cajaInicialTotal.toFixed(2)}`}
                            </p>
                        </div>
                    ) : (
                        <div className="bg-neutral-900 text-white px-5 py-3 flex items-center justify-between">
                            <p className="text-[10px] font-black text-amber-400 uppercase tracking-widest">
                                Resumen del Flujo • {formatearFechaLatam(fechaSeleccionada)}
                            </p>
                            <span className="text-[10px] font-bold text-neutral-400 uppercase">Vista filtrada</span>
                        </div>
                    )}

                    {/* 2. Movimientos en orden de suma/resta */}
                    <div className="divide-y divide-gray-100 px-5 text-sm">
                        {mostrarInyecciones && (
                            <div className="py-3 flex items-center justify-between gap-3">
                                <div>
                                    <p className="font-bold text-neutral-800 flex items-center gap-2">
                                        <span className="text-indigo-600 font-black w-4 text-center">+</span>
                                        Inyecciones de capital
                                    </p>
                                    <p className="text-[11px] text-gray-500 pl-6">Aporte directo registrado a caja</p>
                                </div>
                                <span className="font-black text-indigo-700 shrink-0">
                                    {cargando ? '...' : `+$${inyeccionesDia.toFixed(2)}`}
                                </span>
                            </div>
                        )}

                        <div className="py-3 flex items-start justify-between gap-3">
                            <div>
                                <p className="font-bold text-neutral-800 flex items-center gap-2">
                                    <span className="text-blue-600 font-black w-4 text-center">+</span>
                                    Entró a caja (cobros)
                                </p>
                                <p className="text-[11px] text-gray-500 pl-6">
                                    Recaudado: <strong className="text-neutral-700">${resumen.cobrado.toFixed(2)}</strong> ({resumen.cantidadCobros} {resumen.cantidadCobros === 1 ? 'cliente' : 'clientes'})
                                    {resumen.ajeno > 0 && <> • Propio: ${resumen.cajaPropia.toFixed(2)} • Ajeno: ${resumen.ajeno.toFixed(2)}</>}
                                </p>
                            </div>
                            <span className="font-black text-blue-700 shrink-0">
                                {cargando ? '...' : `+$${resumen.caja.toFixed(2)}`}
                            </span>
                        </div>

                        <div className="py-3 flex items-start justify-between gap-3">
                            <div>
                                <p className="font-bold text-neutral-800 flex items-center gap-2">
                                    <span className="text-rose-500 font-black w-4 text-center">−</span>
                                    Salió en préstamos
                                </p>
                                <p className="text-[11px] text-gray-500 pl-6">
                                    {resumen.cantidadSalidas === 0
                                        ? 'Sin préstamos entregados'
                                        : resumen.salidaAjena > 0
                                            ? `Propio: $${resumen.salidaPropia.toFixed(2)} • Ajeno: $${resumen.salidaAjena.toFixed(2)}`
                                            : `${resumen.cantidadSalidas} ${resumen.cantidadSalidas === 1 ? 'préstamo entregado' : 'préstamos entregados'}`}
                                </p>
                            </div>
                            <span className={`font-black shrink-0 ${resumen.salidaCaja > 0 ? 'text-rose-600' : 'text-gray-400'}`}>
                                {cargando ? '...' : resumen.salidaCaja > 0 ? `-$${resumen.salidaCaja.toFixed(2)}` : '$0.00'}
                            </span>
                        </div>

                        {resumen.gananciaRenovacion > 0 && (
                            <div className="py-3 flex items-start justify-between gap-3">
                                <div>
                                    <p className="font-bold text-neutral-800 flex items-center gap-2">
                                        <span className="text-amber-500 font-black w-4 text-center">−</span>
                                        Retiro renovaciones
                                    </p>
                                    <p className="text-[11px] text-gray-500 pl-6">
                                        {resumen.cantidadRenovaciones} {resumen.cantidadRenovaciones === 1 ? 'renovación' : 'renovaciones'} • Ganancia diarios retenida
                                    </p>
                                </div>
                                <span className="font-black text-amber-700 shrink-0">
                                    -${resumen.gananciaRenovacion.toFixed(2)}
                                </span>
                            </div>
                        )}
                    </div>

                    {/* 3. Resultado final de la resta */}
                    <div className="bg-gray-50 border-t-2 border-gray-200 px-5 py-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">
                                    {mostrarArqueoCaja ? 'Caja Final del Día (Propio + Ajeno)' : 'Flujo Neto del Día'}
                                </p>
                                <p className="text-[11px] text-gray-500">
                                    Movimiento neto: <strong className={variacionTotalCaja >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                        {variacionTotalCaja >= 0 ? '+' : '-'}${Math.abs(variacionTotalCaja).toFixed(2)}
                                    </strong>
                                    {mostrarInyecciones && <> (incluye +${inyeccionesDia.toFixed(2)} iny.)</>}
                                </p>
                                {mostrarArqueoCaja && !cargando && ajenoAcumulado > 0 && (
                                    <p className="text-[11px] font-bold text-blue-700 mt-0.5">
                                        Propio: ${cajaFinalPropia.toFixed(2)} • Ajeno: ${ajenoAcumulado.toFixed(2)}
                                    </p>
                                )}
                                {!mostrarArqueoCaja && !cargando && (resumen.ajeno > 0 || resumen.salidaAjena > 0) && (
                                    <p className="text-[11px] font-bold text-blue-700 mt-0.5">
                                        Propio: {variacionPropiaCaja >= 0 ? '+' : '-'}${Math.abs(variacionPropiaCaja).toFixed(2)} • Ajeno: {flujoNetoAjeno >= 0 ? '+' : '-'}${Math.abs(flujoNetoAjeno).toFixed(2)}
                                    </p>
                                )}
                            </div>
                            <p className={`text-2xl font-black shrink-0 ${mostrarArqueoCaja ? 'text-neutral-900' : (variacionTotalCaja >= 0 ? 'text-emerald-700' : 'text-rose-700')}`}>
                                {cargando
                                    ? '...'
                                    : mostrarArqueoCaja
                                        ? `$${cajaFinalTotal.toFixed(2)}`
                                        : `${variacionTotalCaja >= 0 ? '+' : '-'}$${Math.abs(variacionTotalCaja).toFixed(2)}`}
                            </p>
                        </div>

                        {mostrarArqueoCaja && !cargando && Math.abs(diferenciaArqueo) >= 0.01 && (
                            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-amber-900">
                                    Sistema reporta (propio): <strong>${cajaFinalDia.toFixed(2)}</strong>
                                </span>
                                <span className="font-black text-amber-800 shrink-0">
                                    Dif.: {diferenciaArqueo > 0 ? '+' : '-'}${Math.abs(diferenciaArqueo).toFixed(2)}
                                </span>
                            </div>
                        )}
                    </div>

                    {/* 4. Ganancia del día (informativo, aparte de la caja) */}
                    <div className="border-t border-dashed border-gray-200 px-5 py-3 bg-emerald-50/40 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                            <span className="font-black text-emerald-800 uppercase tracking-wider text-[10px]">Ganancia del día (aparte de caja)</span>
                            {!cargando && gananciaTotalDia > 0 && (
                                <span className="block text-[11px] text-emerald-700/80">
                                    Cobros: ${resumen.gananciaCobros.toFixed(2)}
                                    {categoriaFiltro === 'todos' && resumen.gananciaCobros > 0 && (
                                        <> (Diarios $${desgloseGananciaCobros.diarios.toFixed(2)} • Periódicos $${desgloseGananciaCobros.periodicos.toFixed(2)})</>
                                    )}
                                    {resumen.gananciaRenovacion > 0 && <> • Renov.: $${resumen.gananciaRenovacion.toFixed(2)}</>}
                                </span>
                            )}
                        </div>
                        <span className="font-black text-emerald-700 text-base shrink-0">
                            {cargando ? '...' : `+$${gananciaTotalDia.toFixed(2)}`}
                        </span>
                    </div>
                </div>

                <CuadreFlujoAcordeones
                    cargando={cargando}
                    categoriaFiltro={categoriaFiltro}
                    resumen={resumen}
                    cobrosDelDia={cobrosDelDia}
                    salidasDelDia={salidasDelDia}
                    renovacionesDelDia={renovacionesDelDia}
                    verCobros={verCobros}
                    setVerCobros={setVerCobros}
                    verSalidas={verSalidas}
                    setVerSalidas={setVerSalidas}
                    verRenovaciones={verRenovaciones}
                    setVerRenovaciones={setVerRenovaciones}
                    limiteCobros={limiteCobros}
                    setLimiteCobros={setLimiteCobros}
                    limiteSalidas={limiteSalidas}
                    setLimiteSalidas={setLimiteSalidas}
                    limiteRenovaciones={limiteRenovaciones}
                    setLimiteRenovaciones={setLimiteRenovaciones}
                    manejarScrollInfinito={manejarScrollInfinito}
                />
            </div>
        </div>
    );
}