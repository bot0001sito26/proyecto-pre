import { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { formatearFechaLatam } from '../../utils/calculos/finanzasCalculos';
import { obtenerCuadreConsolidadoPorFecha, resumirMovimientosCuadre } from '../../utils/calculos/cuadreDiarioCalculos';
import { generarCuadreDiarioPDF } from '../../utils/pdf/generarCuadreDiarioPDF';

const getFechaLocal = (diasOffset = 0) => {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() + diasOffset);
    return new Date(fecha.getTime() - fecha.getTimezoneOffset() * 60000).toISOString().split('T')[0];
};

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
        try {
            return JSON.parse(sessionStorage.getItem(cacheKey)) || [];
        } catch {
            return [];
        }
    });

    const [cargando, setCargando] = useState(() => {
        if (!cacheKey) return true;
        try {
            return !sessionStorage.getItem(cacheKey);
        } catch {
            return true;
        }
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
            const data = await obtenerCuadreConsolidadoPorFecha(user.id, fechaSeleccionada);
            if (activo) {
                setMovimientos(data);
                setCargando(false);
                try {
                    sessionStorage.setItem(cacheKey, JSON.stringify(data));
                } catch {
                    // Ignorar si sessionStorage está lleno
                }
            }
        };

        cargar();
        return () => { activo = false; };
    }, [user, fechaSeleccionada, cacheKey]);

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

    const resumen = useMemo(
        () => resumirMovimientosCuadre(movimientosFiltrados),
        [movimientosFiltrados]
    );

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

        return {
            diarios: Number(diarios.toFixed(2)),
            periodicos: Number(periodicos.toFixed(2))
        };
    }, [movimientosFiltrados]);

    // Solo ganancias que sí entran a la caja física (Diarios: cobros + renovaciones)
    const gananciaTotalEnCaja = useMemo(() => {
        return Number((desgloseGananciaCobros.diarios + resumen.gananciaRenovacion).toFixed(2));
    }, [desgloseGananciaCobros.diarios, resumen.gananciaRenovacion]);

    // Flujo neto real de la caja física descontando también el retiro de ganancias por renovaciones
    const flujoNetoRealCaja = useMemo(() => {
        return Number((resumen.caja - resumen.salidaCaja - resumen.gananciaRenovacion).toFixed(2));
    }, [resumen.caja, resumen.salidaCaja, resumen.gananciaRenovacion]);

    // Proporciones para la barra visual del flujo de caja
    const proporcionesFlujo = useMemo(() => {
        const base = Math.max(resumen.caja, resumen.salidaCaja + resumen.gananciaRenovacion, 0.01);
        const pctSalidas = Math.min(100, (resumen.salidaCaja / base) * 100);
        const pctRetiro = Math.min(100 - pctSalidas, (resumen.gananciaRenovacion / base) * 100);
        const pctNeto = flujoNetoRealCaja > 0 ? Math.min(100 - pctSalidas - pctRetiro, (flujoNetoRealCaja / base) * 100) : 0;
        return { pctSalidas, pctRetiro, pctNeto };
    }, [resumen.caja, resumen.salidaCaja, resumen.gananciaRenovacion, flujoNetoRealCaja]);

    const cobrosDelDia = useMemo(
        () => movimientosFiltrados.filter(m => !m.esRenovacion && !m.esSalida),
        [movimientosFiltrados]
    );

    const salidasDelDia = useMemo(
        () => movimientosFiltrados.filter(m => m.esSalida),
        [movimientosFiltrados]
    );

    const renovacionesDelDia = useMemo(
        () => movimientosFiltrados.filter(m => m.esRenovacion),
        [movimientosFiltrados]
    );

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
                                    flujoNetoRealCaja,
                                    cobrosDelDia,
                                    salidasDelDia,
                                    renovacionesDelDia
                                })
                            }
                            className="bg-neutral-900 hover:bg-black text-amber-400 disabled:opacity-40 px-3 py-1.5 rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center gap-1.5 shadow-sm transition"
                            title="Descargar detalle completo en PDF"
                        >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                            PDF
                        </button>
                        <h1 className="text-xl font-black text-neutral-900 tracking-widest uppercase">Cuadre del Día</h1>
                    </div>
                </div>

                {/* Panel Superior: Filtros + Resumen + Flujo Visual */}
                <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 space-y-4">
                    <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-xl">
                        {[
                            { id: 'todos', label: 'Todos' },
                            { id: 'diario', label: 'Diarios' },
                            { id: 'periodico', label: 'Periódicos' }
                        ].map(tab => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setCategoriaFiltro(tab.id)}
                                className={`py-2 rounded-lg text-xs font-black uppercase tracking-wider transition ${categoriaFiltro === tab.id ? 'bg-neutral-900 text-amber-400 shadow-sm' : 'text-gray-500 hover:text-neutral-800'}`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                        <div className="flex-1 flex items-center gap-1.5">
                            <input
                                type="date"
                                value={fechaSeleccionada}
                                onChange={(e) => setFechaSeleccionada(e.target.value)}
                                className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm font-bold text-gray-800 outline-none focus:border-amber-500 transition"
                            />
                            <button
                                type="button"
                                onClick={() => setFechaSeleccionada(ayerStr)}
                                className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase border transition ${fechaSeleccionada === ayerStr ? 'bg-neutral-900 text-amber-400 border-neutral-900' : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'}`}
                            >
                                Ayer
                            </button>
                            <button
                                type="button"
                                onClick={() => setFechaSeleccionada(hoyStr)}
                                className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase border transition ${fechaSeleccionada === hoyStr ? 'bg-amber-500 text-neutral-950 border-amber-500' : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'}`}
                            >
                                Hoy
                            </button>
                        </div>

                        <select
                            value={cobradorFiltro}
                            onChange={(e) => setCobradorFiltro(e.target.value)}
                            className="sm:w-44 bg-gray-50 border border-gray-200 text-gray-800 rounded-xl px-3 py-2 outline-none font-bold text-sm focus:border-amber-500 transition"
                        >
                            <option value="todos">Todos los cobradores</option>
                            <option value="principal">Solo Míos</option>
                            <option value="ayudante">Ayudante</option>
                        </select>
                    </div>

                    <div className="pt-3 border-t border-gray-100 flex items-baseline justify-between">
                        <div>
                            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                                Recaudado ({formatearFechaLatam(fechaSeleccionada)})
                            </p>
                            <p className="text-xs font-semibold text-gray-500">
                                {resumen.cantidadCobros} {resumen.cantidadCobros === 1 ? 'cliente cobrado' : 'clientes cobrados'}
                            </p>
                        </div>
                        <p className="text-2xl font-black text-neutral-900">
                            {cargando ? '...' : `$${resumen.cobrado.toFixed(2)}`}
                        </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3">
                            <p className="text-[10px] font-black text-blue-700 uppercase tracking-widest">1. Meter a Caja</p>
                            <p className="text-xl font-black text-blue-950 mt-0.5">
                                {cargando ? '...' : `$${resumen.caja.toFixed(2)}`}
                            </p>
                            <p className="text-[10px] font-semibold text-blue-700 mt-1">
                                {resumen.ajeno > 0
                                    ? `Propio: $${resumen.cajaPropia.toFixed(2)} • Ajeno: $${resumen.ajeno.toFixed(2)}`
                                    : 'Capital recuperado'}
                            </p>
                        </div>

                        <div className="bg-rose-50/80 border border-rose-200 rounded-xl p-3">
                            <p className="text-[10px] font-black text-rose-700 uppercase tracking-widest">2. Salió de Caja</p>
                            <p className="text-xl font-black text-rose-900 mt-0.5">
                                {cargando ? '...' : `-$${resumen.salidaCaja.toFixed(2)}`}
                            </p>
                            <p className="text-[10px] font-semibold text-rose-700 mt-1">
                                {resumen.cantidadSalidas === 0
                                    ? 'Sin préstamos entregados'
                                    : resumen.salidaAjena > 0
                                        ? `Propio: $${resumen.salidaPropia.toFixed(2)} • Ajeno: $${resumen.salidaAjena.toFixed(2)}`
                                        : `${resumen.cantidadSalidas} ${resumen.cantidadSalidas === 1 ? 'préstamo entregado' : 'préstamos entregados'}`}
                            </p>
                        </div>

                        <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3">
                            <p className="text-[10px] font-black text-emerald-700 uppercase tracking-widest">Ganancia Cobros</p>
                            <p className="text-xl font-black text-emerald-700 mt-0.5">
                                {cargando ? '...' : `+$${resumen.gananciaCobros.toFixed(2)}`}
                            </p>
                            <p className="text-[10px] font-semibold text-emerald-700/80 mt-1">
                                {resumen.gananciaCobros === 0
                                    ? 'Sin ganancia en cobros'
                                    : categoriaFiltro === 'todos'
                                        ? `Diarios: $${desgloseGananciaCobros.diarios.toFixed(2)} • Periódicos: $${desgloseGananciaCobros.periodicos.toFixed(2)}`
                                        : categoriaFiltro === 'diario'
                                            ? 'En caja física'
                                            : 'Cobro directo de interés'}
                            </p>
                        </div>
                    </div>

                    {resumen.gananciaRenovacion > 0 && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                            <div>
                                <p className="text-[10px] font-black text-amber-900 uppercase tracking-widest">
                                    3. Sacar de Caja (Renovaciones)
                                </p>
                                <p className="text-[11px] font-semibold text-amber-800/90">
                                    Ganancia diarios del día: +${gananciaTotalEnCaja.toFixed(2)}
                                </p>
                            </div>
                            <span className="text-base font-black text-amber-900 shrink-0">
                                -${resumen.gananciaRenovacion.toFixed(2)}
                            </span>
                        </div>
                    )}

                    {/* Barra y Resumen del Flujo Neto Real */}
                    {(resumen.caja > 0 || resumen.salidaCaja > 0 || resumen.gananciaRenovacion > 0) && (
                        <div className="bg-gray-50 border border-gray-200/80 rounded-xl p-3 space-y-2">
                            <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-gray-600 uppercase tracking-wider text-[10px]">
                                    {resumen.gananciaRenovacion > 0
                                        ? 'Flujo Neto de Caja (Entró - Salió - Retiro Renov.)'
                                        : 'Flujo Neto de Caja (Entró - Salió)'}
                                </span>
                                <span className={`font-black text-sm ${flujoNetoRealCaja >= 0 ? 'text-blue-900' : 'text-rose-700'}`}>
                                    {flujoNetoRealCaja >= 0
                                        ? `+$${flujoNetoRealCaja.toFixed(2)}`
                                        : `-$${Math.abs(flujoNetoRealCaja).toFixed(2)}`}
                                </span>
                            </div>

                            {/* Barra segmentada proporcional */}
                            <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden flex">
                                {proporcionesFlujo.pctNeto > 0 && (
                                    <div
                                        style={{ width: `${proporcionesFlujo.pctNeto}%` }}
                                        className="bg-blue-600 h-full transition-all duration-300"
                                        title={`Queda en caja: +$${flujoNetoRealCaja.toFixed(2)}`}
                                    />
                                )}
                                {proporcionesFlujo.pctSalidas > 0 && (
                                    <div
                                        style={{ width: `${proporcionesFlujo.pctSalidas}%` }}
                                        className="bg-rose-500 h-full transition-all duration-300"
                                        title={`Salió en préstamos: -$${resumen.salidaCaja.toFixed(2)}`}
                                    />
                                )}
                                {proporcionesFlujo.pctRetiro > 0 && (
                                    <div
                                        style={{ width: `${proporcionesFlujo.pctRetiro}%` }}
                                        className="bg-amber-500 h-full transition-all duration-300"
                                        title={`Retiro por renovaciones: -$${resumen.gananciaRenovacion.toFixed(2)}`}
                                    />
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-bold text-gray-500">
                                {flujoNetoRealCaja > 0 && (
                                    <span className="flex items-center gap-1">
                                        <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />
                                        Queda en caja
                                    </span>
                                )}
                                {resumen.salidaCaja > 0 && (
                                    <span className="flex items-center gap-1">
                                        <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
                                        Prestado
                                    </span>
                                )}
                                {resumen.gananciaRenovacion > 0 && (
                                    <span className="flex items-center gap-1">
                                        <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                                        Retiro renov.
                                    </span>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Flujo Vertical de Movimientos del Día (Paso 1 -> Paso 2 -> Paso 3) */}
                <div className="relative pl-6 space-y-3">
                    {/* Línea conectora vertical */}
                    <div
                        aria-hidden="true"
                        className="absolute left-2.5 top-5 bottom-5 w-0.5 bg-gray-200 rounded-full"
                    />

                    {/* Paso 1: Cobros del Día (Entradas) */}
                    <div className="relative">
                        <span className="absolute -left-6 top-3.5 w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shadow-sm ring-4 ring-gray-50">
                            1
                        </span>

                        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                            <button
                                type="button"
                                onClick={() => setVerCobros(prev => !prev)}
                                aria-expanded={verCobros}
                                className="w-full px-4 py-3.5 hover:bg-gray-50 flex items-center justify-between gap-2 transition text-left"
                            >
                                <div>
                                    <span className="block text-[9px] font-black text-blue-700 uppercase tracking-widest">
                                        Entradas a Caja ({formatearFechaLatam(fechaSeleccionada)})
                                    </span>
                                    <h2 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
                                        Cobros del Día ({cargando ? '...' : cobrosDelDia.length})
                                    </h2>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    {!cargando && cobrosDelDia.length > 0 && (
                                        <div className="flex items-center gap-1.5">
                                            {resumen.cobrado !== resumen.caja && (
                                                <span className="text-[10px] font-bold text-gray-400">
                                                    Recaudado: ${resumen.cobrado.toFixed(2)}
                                                </span>
                                            )}
                                            <span className="text-xs font-black text-blue-900 bg-blue-50 border border-blue-200/70 px-2.5 py-0.5 rounded-full">
                                                +${resumen.caja.toFixed(2)} caja
                                            </span>
                                        </div>
                                    )}
                                    <svg
                                        className={`w-4 h-4 text-neutral-500 transition-transform duration-200 ${verCobros ? 'rotate-180' : ''}`}
                                        fill="none"
                                        stroke="currentColor"
                                        viewBox="0 0 24 24"
                                    >
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                                    </svg>
                                </div>
                            </button>

                            {verCobros && (
                                <div className="border-t border-gray-100">
                                    {cargando ? (
                                        <div className="flex justify-center py-10">
                                            <div className="w-7 h-7 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
                                        </div>
                                    ) : cobrosDelDia.length === 0 ? (
                                        <p className="text-center text-sm text-gray-400 py-8 font-medium">
                                            Sin cobros en efectivo en esta fecha.
                                        </p>
                                    ) : (
                                        <div
                                            onScroll={(e) => manejarScrollInfinito(e, cobrosDelDia.length, setLimiteCobros)}
                                            className="divide-y divide-gray-100 max-h-80 overflow-y-auto"
                                        >
                                            {cobrosDelDia.slice(0, limiteCobros).map(mov => (
                                                <div key={mov.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-gray-50/80 transition">
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5">
                                                            {categoriaFiltro === 'todos' && (
                                                                <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${mov.categoria === 'diario' ? 'bg-amber-100 text-amber-800' : 'bg-neutral-900 text-white'}`}>
                                                                    {mov.categoria === 'diario' ? 'Diario' : 'Periódico'}
                                                                </span>
                                                            )}
                                                            <p className="font-bold text-sm text-neutral-800 truncate">{mov.clienteNombre}</p>
                                                            {mov.esAjeno && (
                                                                <span className="text-[9px] font-black uppercase bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded">
                                                                    A
                                                                </span>
                                                            )}
                                                            {mov.cobrador === 'ayudante' && (
                                                                <span className="text-[9px] font-black uppercase bg-neutral-200 text-neutral-600 px-1.5 py-0.5 rounded">
                                                                    Ayud.
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="text-[11px] font-semibold text-gray-500 mt-0.5">
                                                            Caja: <span className="text-blue-700 font-bold">${mov.caja.toFixed(2)}</span>
                                                            {mov.gananciaCobros > 0 && (
                                                                <> • Ganancia: <span className="text-emerald-600 font-bold">+${mov.gananciaCobros.toFixed(2)}</span></>
                                                            )}
                                                        </p>
                                                    </div>

                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className="font-black text-sm text-neutral-900">
                                                            ${mov.cobrado.toFixed(2)}
                                                        </span>
                                                        <Link
                                                            to="/prestamos"
                                                            state={{ abrirPrestamoId: mov.prestamoId }}
                                                            className="text-gray-400 hover:text-amber-600 p-1.5 rounded-lg transition"
                                                            title="Ver préstamo"
                                                        >
                                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                                                            </svg>
                                                        </Link>
                                                    </div>
                                                </div>
                                            ))}
                                            {limiteCobros < cobrosDelDia.length && (
                                                <div className="py-2.5 text-center text-[10px] font-bold uppercase tracking-widest text-gray-400 bg-gray-50/70">
                                                    Mostrando {limiteCobros} de {cobrosDelDia.length} • Desliza para ver más
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Paso 2: Salidas de Caja */}
                    {!cargando && salidasDelDia.length > 0 && (
                        <div className="relative">
                            <span className="absolute -left-6 top-3.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center shadow-sm ring-4 ring-gray-50">
                                2
                            </span>

                            <div className="bg-white rounded-2xl shadow-sm border border-rose-200/80 overflow-hidden">
                                <button
                                    type="button"
                                    onClick={() => setVerSalidas(prev => !prev)}
                                    aria-expanded={verSalidas}
                                    className="w-full px-4 py-3.5 bg-rose-50/70 hover:bg-rose-50 flex items-center justify-between gap-2 transition text-left"
                                >
                                    <div>
                                        <span className="block text-[9px] font-black text-rose-700 uppercase tracking-widest">
                                            Desembolsos en Efectivo
                                        </span>
                                        <h2 className="text-xs font-black text-rose-900 uppercase tracking-wider">
                                            Salidas de Caja — Entregados ({salidasDelDia.length})
                                        </h2>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className="text-xs font-black text-rose-800 bg-rose-100 px-2.5 py-0.5 rounded-full">
                                            -${resumen.salidaCaja.toFixed(2)}
                                        </span>
                                        <svg
                                            className={`w-4 h-4 text-rose-700 transition-transform duration-200 ${verSalidas ? 'rotate-180' : ''}`}
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                        >
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                                        </svg>
                                    </div>
                                </button>

                                {verSalidas && (
                                    <div
                                        onScroll={(e) => manejarScrollInfinito(e, salidasDelDia.length, setLimiteSalidas)}
                                        className="divide-y divide-gray-100 border-t border-rose-100 max-h-80 overflow-y-auto"
                                    >
                                        {salidasDelDia.slice(0, limiteSalidas).map(mov => (
                                            <div key={mov.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-gray-50/80 transition">
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5">
                                                        {categoriaFiltro === 'todos' && (
                                                            <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${mov.categoria === 'diario' ? 'bg-amber-100 text-amber-800' : 'bg-neutral-900 text-white'}`}>
                                                                {mov.categoria === 'diario' ? 'Diario' : 'Periódico'}
                                                            </span>
                                                        )}
                                                        <p className="font-bold text-sm text-neutral-800 truncate">{mov.clienteNombre}</p>
                                                        {mov.esAjeno && (
                                                            <span className="text-[9px] font-black uppercase bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded">
                                                                A
                                                            </span>
                                                        )}
                                                        {mov.cobrador === 'ayudante' && (
                                                            <span className="text-[9px] font-black uppercase bg-neutral-200 text-neutral-600 px-1.5 py-0.5 rounded">
                                                                Ayud.
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-[11px] font-semibold text-gray-500 mt-0.5">
                                                        {mov.subtipo}
                                                    </p>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    <span className="font-black text-sm text-rose-700">
                                                        -${mov.salidaCaja.toFixed(2)}
                                                    </span>
                                                    <Link
                                                        to="/prestamos"
                                                        state={{ abrirPrestamoId: mov.prestamoId }}
                                                        className="text-gray-400 hover:text-amber-600 p-1.5 rounded-lg transition"
                                                        title="Ver préstamo"
                                                    >
                                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                                                        </svg>
                                                    </Link>
                                                </div>
                                            </div>
                                        ))}
                                        {limiteSalidas < salidasDelDia.length && (
                                            <div className="py-2.5 text-center text-[10px] font-bold uppercase tracking-widest text-gray-400 bg-gray-50/70">
                                                Mostrando {limiteSalidas} de {salidasDelDia.length} • Desliza para ver más
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Paso 3: Renovaciones y Retiros */}
                    {!cargando && renovacionesDelDia.length > 0 && (
                        <div className="relative">
                            <span className="absolute -left-6 top-3.5 w-5 h-5 rounded-full bg-amber-500 text-neutral-950 text-[10px] font-black flex items-center justify-center shadow-sm ring-4 ring-gray-50">
                                {salidasDelDia.length > 0 ? '3' : '2'}
                            </span>

                            <div className="bg-white rounded-2xl shadow-sm border border-amber-200/80 overflow-hidden">
                                <button
                                    type="button"
                                    onClick={() => setVerRenovaciones(prev => !prev)}
                                    aria-expanded={verRenovaciones}
                                    className="w-full px-4 py-3.5 bg-amber-50/70 hover:bg-amber-50 flex items-center justify-between gap-2 transition text-left"
                                >
                                    <div>
                                        <span className="block text-[9px] font-black text-amber-800 uppercase tracking-widest">
                                            Cruces y Retiro de Ganancia
                                        </span>
                                        <h2 className="text-xs font-black text-amber-900 uppercase tracking-wider">
                                            Renovaciones del Día ({renovacionesDelDia.length})
                                        </h2>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        {resumen.gananciaRenovacion > 0 && (
                                            <span className="text-xs font-black text-amber-900 bg-amber-100 px-2.5 py-0.5 rounded-full">
                                                -${resumen.gananciaRenovacion.toFixed(2)} caja
                                            </span>
                                        )}
                                        <svg
                                            className={`w-4 h-4 text-amber-800 transition-transform duration-200 ${verRenovaciones ? 'rotate-180' : ''}`}
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                        >
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                                        </svg>
                                    </div>
                                </button>

                                {verRenovaciones && (
                                    <div
                                        onScroll={(e) => manejarScrollInfinito(e, renovacionesDelDia.length, setLimiteRenovaciones)}
                                        className="divide-y divide-gray-100 border-t border-amber-100 max-h-80 overflow-y-auto"
                                    >
                                        {renovacionesDelDia.slice(0, limiteRenovaciones).map(mov => (
                                            <div key={mov.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-gray-50/80 transition">
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5">
                                                        {categoriaFiltro === 'todos' && (
                                                            <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${mov.categoria === 'diario' ? 'bg-amber-100 text-amber-800' : 'bg-neutral-900 text-white'}`}>
                                                                {mov.categoria === 'diario' ? 'Diario' : 'Periódico'}
                                                            </span>
                                                        )}
                                                        <p className="font-bold text-sm text-neutral-800 truncate">{mov.clienteNombre}</p>
                                                    </div>
                                                    {mov.subtipo && (
                                                        <p className="text-[11px] font-semibold text-gray-500 mt-0.5">
                                                            {mov.subtipo}
                                                        </p>
                                                    )}
                                                </div>
                                                <span className="font-black text-sm text-amber-800 shrink-0">
                                                    {mov.gananciaRenovacion > 0
                                                        ? `+$${mov.gananciaRenovacion.toFixed(2)}`
                                                        : `-$${Number(mov.montoDescontadoCruce || 0).toFixed(2)} cruce`}
                                                </span>
                                            </div>
                                        ))}
                                        {limiteRenovaciones < renovacionesDelDia.length && (
                                            <div className="py-2.5 text-center text-[10px] font-bold uppercase tracking-widest text-gray-400 bg-gray-50/70">
                                                Mostrando {limiteRenovaciones} de {renovacionesDelDia.length} • Desliza para ver más
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}