import { useState, useEffect, useMemo, useCallback } from 'react';
import supabase from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import CartulinaModal from '../../components/CartulinaModal';
import LibretaInteresAbiertoModal from '../../components/LibretaInteresAbiertoModal';
import ClienteAcordeon from '../../components/ClienteAcordeon';
import InyeccionCapitalModal from '../../components/InyeccionCapitalModal';
import { generarReporteCarteraPDF } from '../../utils/pdf/generarReporteCarteraPDF';
import { generarReporteCajaPDF } from '../../utils/pdf/generarReporteCajaPDF';
import { generarReporteGananciasPDF } from '../../utils/pdf/generarReporteGananciasPDF';
import { formatearFechaLatam } from '../../utils/calculos/finanzasCalculos';
import { enriquecerPrestamosCartera } from '../../utils/calculos/carteraCalculos';

const ACORDEONES_POR_PAGINA = 15;

const RESUMEN_VACIO = {
    capitalTotalActivoPropio: 0,
    cajaDisponible: 0,
    totalInyectado: 0,
    gananciaRango: 0
};

async function fetchAllRows(buildQuery) {
    const pageSize = 1000;
    let from = 0;
    let allData = [];

    while (true) {
        const { data, error } = await buildQuery().range(from, from + pageSize - 1);
        if (error || !data) break;
        allData = allData.concat(data);
        if (data.length < pageSize) break;
        from += pageSize;
    }

    return allData;
}

export default function ListaPrestamos() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const hoy = new Date();
    const getFechaLocal = (f = new Date()) =>
        new Date(f.getTime() - f.getTimezoneOffset() * 60000).toISOString().split('T')[0];

    const primerDiaMes = getFechaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
    const hoyStr = getFechaLocal(hoy);

    const [fechaDesde, setFechaDesde] = useState(primerDiaMes);
    const [fechaHasta, setFechaHasta] = useState(hoyStr);
    const [busqueda, setBusqueda] = useState('');
    const [soloCapitalAjeno, setSoloCapitalAjeno] = useState(false);
    const [pagina, setPagina] = useState(1);
    const [mostrarValores, setMostrarValores] = useState(false);
    const [modalInyeccionOpen, setModalInyeccionOpen] = useState(false);
    const [mostrarInyecciones, setMostrarInyecciones] = useState(false);
    const [mostrarCapitalAjeno, setMostrarCapitalAjeno] = useState(false);
    const [resumenServidor, setResumenServidor] = useState(() => {
        try {
            return JSON.parse(sessionStorage.getItem('anubis_resumen_cartera_v1')) || null;
        } catch {
            return null;
        }
    });

    const [prestamos, setPrestamos] = useState(() => {
        try { return JSON.parse(sessionStorage.getItem('anubis_prestamos_v9')) || []; } catch { return []; }
    });
    const [pagosLiquidados, setPagosLiquidados] = useState(() => {
        try { return JSON.parse(sessionStorage.getItem('anubis_pagos_liquidados_v9')) || []; } catch { return []; }
    });
    const [movimientosLibreta, setMovimientosLibreta] = useState(() => {
        try { return JSON.parse(sessionStorage.getItem('anubis_movimientos_v9')) || []; } catch { return []; }
    });
    const [inyeccionesCapital, setInyeccionesCapital] = useState(() => {
        try { return JSON.parse(sessionStorage.getItem('anubis_inyecciones_v9')) || []; } catch { return []; }
    });

    const [cargando, setCargando] = useState(() => prestamos.length === 0);
    const [prestamoSeleccionado, setPrestamoSeleccionado] = useState(null);

    const fetchResumenCartera = useCallback(async (desde = fechaDesde, hasta = fechaHasta) => {
        if (!user?.id) return;

        let cierresManualesHoy = [];
        try {
            cierresManualesHoy = JSON.parse(localStorage.getItem('anubis_cierres_post_cuadre') || '[]');
        } catch {
            cierresManualesHoy = [];
        }

        const { data, error } = await supabase.rpc('obtener_resumen_cartera', {
            p_prestamista_id: user.id,
            p_fecha_desde: desde,
            p_fecha_hasta: hasta,
            p_cierres_manuales: cierresManualesHoy
        });

        if (!error && data) {
            setResumenServidor(data);
            try {
                sessionStorage.setItem('anubis_resumen_cartera_v1', JSON.stringify(data));
            } catch {
                // Ignorar si sessionStorage está lleno
            }
        }
    }, [user?.id, fechaDesde, fechaHasta]);

    useEffect(() => {
        if (!cargando && location.state?.abrirPrestamoId && prestamos.length > 0) {
            const prestamoParaAbrir = prestamos.find(p => p.id === location.state.abrirPrestamoId);
            if (prestamoParaAbrir) {
                setPrestamoSeleccionado(prestamoParaAbrir);
                navigate(location.pathname, { replace: true, state: {} });
            }
        }
    }, [cargando, prestamos, location.state, navigate, location.pathname]);

    useEffect(() => {
        setPagina(1);
    }, [busqueda, fechaDesde, fechaHasta, soloCapitalAjeno]);

    useEffect(() => {
        if (user?.id) fetchResumenCartera(fechaDesde, fechaHasta);
    }, [user?.id, fechaDesde, fechaHasta, fetchResumenCartera]);

    useEffect(() => {
        if (user?.id) fetchDatosDashboard();
    }, [user?.id]);

    const fetchDatosDashboard = async () => {
        if (prestamos.length === 0) setCargando(true);

        const [dataPrestamos, dataPagos, dataMovimientos, dataInyecciones] = await Promise.all([
            fetchAllRows(() =>
                supabase
                    .from('prestamos')
                    .select(`
                        id, monto_capital, interes_total, monto_total, saldo_pendiente, 
                        frecuencia, valor_cuota, fecha_inicio, fecha_cierre, fecha_registro, estado, cliente_id, tipo_prestamo, cobrador, es_capital_ajeno,
                        clientes ( id, nombre, telefono )
                    `)
                    .eq('prestamista_id', user.id)
                    .order('fecha_registro', { ascending: false })
            ),
            fetchAllRows(() =>
                supabase
                    .from('historial_pagos')
                    .select(`
                        id, prestamo_id, fecha_cobro, fecha_pago_real, monto_recibido, estado_cobro,
                        prestamos!inner ( prestamista_id )
                    `)
                    .eq('prestamos.prestamista_id', user.id)
                    .in('estado_cobro', ['pagado', 'renovado'])
            ),
            fetchAllRows(() =>
                supabase
                    .from('movimientos_mensuales')
                    .select(`
                        id, prestamo_id, fecha, tipo, monto,
                        prestamos!inner ( prestamista_id, es_capital_ajeno, clientes ( nombre ) )
                    `)
                    .eq('prestamos.prestamista_id', user.id)
                    .in('tipo', ['pago_interes', 'abono_capital'])
            ),
            fetchAllRows(() =>
                supabase
                    .from('inyecciones_caja')
                    .select('id, monto, fecha, nota, created_at')
                    .eq('prestamista_id', user.id)
                    .order('created_at', { ascending: false })
            ),
            fetchResumenCartera(fechaDesde, fechaHasta)
        ]);

        setPrestamos(dataPrestamos);
        sessionStorage.setItem('anubis_prestamos_v9', JSON.stringify(dataPrestamos));

        setPagosLiquidados(dataPagos);
        sessionStorage.setItem('anubis_pagos_liquidados_v9', JSON.stringify(dataPagos));

        setMovimientosLibreta(dataMovimientos);
        sessionStorage.setItem('anubis_movimientos_v9', JSON.stringify(dataMovimientos));

        setInyeccionesCapital(dataInyecciones);
        sessionStorage.setItem('anubis_inyecciones_v9', JSON.stringify(dataInyecciones));

        setCargando(false);
    };

    const pagosPorPrestamo = useMemo(() => {
        const mapa = {};
        pagosLiquidados.forEach(pago => {
            if (!mapa[pago.prestamo_id]) mapa[pago.prestamo_id] = [];
            mapa[pago.prestamo_id].push(pago);
        });
        return mapa;
    }, [pagosLiquidados]);

    const prestamosEnriquecidos = useMemo(
        () => enriquecerPrestamosCartera(prestamos, pagosPorPrestamo),
        [prestamos, pagosPorPrestamo]
    );

    const todosLosActivos = useMemo(
        () => prestamosEnriquecidos.filter(p => p.estado === 'activo'),
        [prestamosEnriquecidos]
    );

    const contadoresClientes = useMemo(() => {
        const clientesTotalesSet = new Set();
        const clientesActivosSet = new Set();

        prestamosEnriquecidos.forEach(p => {
            if (!p.clientes?.id) return;
            clientesTotalesSet.add(p.clientes.id);
            if (p.estado === 'activo') {
                clientesActivosSet.add(p.clientes.id);
            }
        });

        return {
            total: clientesTotalesSet.size,
            activos: clientesActivosSet.size
        };
    }, [prestamosEnriquecidos]);

    const resumenCapitalAjeno = useMemo(() => {
        const activosAjenos = todosLosActivos.filter(p => Boolean(p.es_capital_ajeno));

        const prestamosConCobro = activosAjenos.map(p => {
            const pagos = pagosPorPrestamo[p.id] || [];
            const totalCobrado = pagos.reduce(
                (sum, pago) => sum + Number(pago.monto_recibido || p.valor_cuota || 0),
                0
            );
            return {
                ...p,
                totalCobrado: Number(totalCobrado.toFixed(2))
            };
        });

        const capitalPorRecuperar = prestamosConCobro.reduce(
            (sum, p) => sum + Number(p.resumenCartera?.capitalPorRecuperar || 0),
            0
        );
        const totalCobradoAjeno = prestamosConCobro.reduce(
            (sum, p) => sum + p.totalCobrado,
            0
        );

        return {
            cantidad: prestamosConCobro.length,
            capitalPorRecuperar: Number(capitalPorRecuperar.toFixed(2)),
            totalCobradoAjeno: Number(totalCobradoAjeno.toFixed(2)),
            prestamos: prestamosConCobro
        };
    }, [todosLosActivos, pagosPorPrestamo]);

    const resumenFinanciero = resumenServidor || RESUMEN_VACIO;

    const clientesAgrupados = useMemo(() => {
        const mapa = {};
        prestamosEnriquecidos.forEach(p => {
            if (!p.clientes) return;
            const clienteId = p.clientes.id;
            if (!mapa[clienteId]) mapa[clienteId] = { ...p.clientes, prestamos: [] };
            mapa[clienteId].prestamos.push(p);
        });
        const termino = busqueda.toLowerCase();
        return Object.values(mapa).filter(c => {
            const coincideNombre = c.nombre.toLowerCase().includes(termino);
            if (!coincideNombre) return false;
            if (soloCapitalAjeno) {
                return c.prestamos.some(p => Boolean(p.es_capital_ajeno) && p.estado === 'activo');
            }
            return true;
        });
    }, [prestamosEnriquecidos, busqueda, soloCapitalAjeno]);

    const totalPaginas = Math.ceil(clientesAgrupados.length / ACORDEONES_POR_PAGINA);
    const clientesPaginados = clientesAgrupados.slice((pagina - 1) * ACORDEONES_POR_PAGINA, pagina * ACORDEONES_POR_PAGINA);

    const registrarCierrePostCuadre = (prestamoId) => {
        const previos = JSON.parse(localStorage.getItem('anubis_cierres_post_cuadre') || '[]');
        if (!previos.includes(prestamoId)) {
            localStorage.setItem('anubis_cierres_post_cuadre', JSON.stringify([...previos, prestamoId]));
        }
    };

    const renovarPrestamo = (clienteId, prestamoId) => {
        registrarCierrePostCuadre(prestamoId);
        navigate('/nuevo-prestamo', { state: { preselectClienteId: clienteId, prestamoARenovar: prestamoId } });
    };

    const finalizarPrestamo = async () => {
        await supabase.from('prestamos').update({ estado: 'completado', saldo_pendiente: 0, fecha_cierre: hoyStr }).eq('id', prestamoSeleccionado.id);

        if (prestamoSeleccionado.tipo_prestamo !== 'mensual_interes') {
            await supabase.from('historial_pagos').update({
                estado_cobro: 'pagado',
                monto_recibido: prestamoSeleccionado.valor_cuota,
                fecha_pago_real: hoyStr
            })
                .eq('prestamo_id', prestamoSeleccionado.id)
                .in('estado_cobro', ['pendiente', 'no_pago']);
        }

        registrarCierrePostCuadre(prestamoSeleccionado.id);
        setPrestamoSeleccionado(null);
        fetchDatosDashboard();
    };

    return (
        <div className="min-h-screen bg-gray-50 p-3 pb-20 overflow-x-hidden w-full font-sans">
            <div className="max-w-3xl mx-auto space-y-3">

                {/* Cabecera */}
                <div className="flex items-center justify-between">
                    <Link to="/dashboard" className="text-neutral-400 hover:text-amber-600 transition flex items-center gap-1 font-bold text-xs uppercase tracking-widest">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                        Volver
                    </Link>
                    <h1 className="text-lg font-black text-neutral-900 tracking-widest uppercase">Cartera</h1>
                </div>

                {/* Panel de resumen compacto */}
                <div className="bg-white p-3.5 rounded-2xl shadow-sm border border-gray-100 relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-full h-1 bg-amber-500"></div>

                    <div className="flex justify-between items-center mb-2.5">
                        <h2 className="font-black text-neutral-800 text-[11px] uppercase tracking-widest flex items-center gap-1.5">
                            <svg className="w-3.5 h-3.5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" /></svg>
                            Filtro de Rendimiento
                        </h2>

                        <button
                            onClick={() => setMostrarValores(!mostrarValores)}
                            className="bg-gray-100 hover:bg-gray-200 text-gray-500 p-1.5 rounded-lg transition"
                            title={mostrarValores ? "Ocultar Valores" : "Mostrar Valores"}
                        >
                            {mostrarValores ? (
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.29 3.29m0 0a10.05 10.05 0 015.71-1.29c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0l-3.29-3.29" /></svg>
                            ) : (
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                            )}
                        </button>
                    </div>

                    <div className="flex flex-col md:flex-row items-end gap-2 mb-3">
                        <div className="w-full grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[9px] font-bold text-gray-500 uppercase tracking-widest mb-0.5 block">Desde</label>
                                <input type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 text-xs font-bold text-gray-800 outline-none focus:border-amber-500 transition" />
                            </div>
                            <div>
                                <label className="text-[9px] font-bold text-gray-500 uppercase tracking-widest mb-0.5 block">Hasta</label>
                                <input type="date" value={fechaHasta} onChange={(e) => setFechaHasta(e.target.value)} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 text-xs font-bold text-gray-800 outline-none focus:border-amber-500 transition" />
                            </div>
                        </div>

                        <div className="flex w-full md:w-auto gap-1.5 shrink-0">
                            <button onClick={() => generarReporteCajaPDF(fechaDesde, fechaHasta, user?.id)} className="flex-1 md:flex-none bg-blue-50 border border-blue-200 hover:bg-blue-100 text-blue-700 px-3 py-2 rounded-xl font-bold flex items-center justify-center transition-colors shadow-sm gap-1 text-[11px]" title="Cuadre diario de entradas y salidas">
                                <svg className="w-3.5 h-3.5 text-blue-500" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>
                                Caja
                            </button>

                            <button onClick={() => generarReporteGananciasPDF(fechaDesde, fechaHasta, user?.id)} className="flex-1 md:flex-none bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-700 px-3 py-2 rounded-xl font-bold flex items-center justify-center transition-colors shadow-sm gap-1 text-[11px]" title="Interés neto ganado en el periodo">
                                <svg className="w-3.5 h-3.5 text-emerald-500" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                Ganancia
                            </button>

                            <button onClick={() => generarReporteCarteraPDF(todosLosActivos.filter(p => !p.es_capital_ajeno), 'INICIO', 'ACTUALIDAD', pagosPorPrestamo)} className="flex-1 md:flex-none bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-700 px-3 py-2 rounded-xl font-bold flex items-center justify-center transition-colors shadow-sm gap-1 text-[11px]" title="Respaldo de préstamos activos actuales (Sin Ajeno)">
                                <svg className="w-3.5 h-3.5 text-amber-500" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" /></svg>
                                Activos
                            </button>
                        </div>
                    </div>

                    {/* KPIs compactos */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
                        <div className="bg-gray-50 px-3 py-2.5 rounded-xl border border-gray-200">
                            <p className="text-[9px] font-black text-gray-500 uppercase tracking-widest mb-0.5">Capital Total Activo</p>
                            <p className={`text-lg font-black tabular-nums leading-tight ${mostrarValores ? 'text-neutral-800' : 'text-gray-400'}`}>
                                {mostrarValores ? `$${Number(resumenFinanciero.capitalTotalActivoPropio || 0).toFixed(2)}` : '$ ***.**'}
                            </p>
                            <span className="block text-[9px] font-bold text-gray-400">Por recuperar</span>
                        </div>

                        <div className="bg-blue-50/70 px-3 py-2.5 rounded-xl border border-blue-200">
                            <div className="flex items-center justify-center gap-1.5 mb-0.5">
                                <p className="text-[9px] font-black text-blue-700 uppercase tracking-widest">Caja Disponible</p>
                                <button
                                    type="button"
                                    onClick={() => setModalInyeccionOpen(true)}
                                    className="bg-blue-600 hover:bg-blue-700 text-white text-[9px] font-black px-1.5 py-0.2 rounded transition leading-tight"
                                    title="Inyectar capital"
                                >
                                    +
                                </button>
                            </div>
                            <p className={`text-lg font-black tabular-nums leading-tight ${mostrarValores ? 'text-blue-900' : 'text-blue-300'}`}>
                                {mostrarValores
                                    ? `$${(Number(resumenFinanciero.cajaDisponible || 0) + resumenCapitalAjeno.totalCobradoAjeno).toFixed(2)}`
                                    : '$ ***.**'}
                            </p>
                            <span className="block text-[9px] font-bold text-blue-600 truncate">
                                {resumenCapitalAjeno.totalCobradoAjeno > 0
                                    ? (mostrarValores
                                        ? `Propio: $${Number(resumenFinanciero.cajaDisponible || 0).toFixed(2)} • Ajeno: $${resumenCapitalAjeno.totalCobradoAjeno.toFixed(2)}`
                                        : 'Propio + Ajeno')
                                    : 'Capital recuperado'}
                            </span>
                        </div>

                        <div className="bg-amber-50 px-3 py-2.5 rounded-xl border border-amber-200">
                            <p className="text-[9px] font-black text-amber-600 uppercase tracking-widest mb-0.5">Ganancia en Fechas</p>
                            <p className={`text-lg font-black tabular-nums leading-tight ${mostrarValores ? 'text-amber-600' : 'text-amber-300'}`}>
                                {mostrarValores ? `$${Number(resumenFinanciero.gananciaRango || 0).toFixed(2)}` : '$ ***.**'}
                            </p>
                            <span className="block text-[9px] font-bold text-amber-600/80">
                                {formatearFechaLatam(fechaDesde)} - {formatearFechaLatam(fechaHasta)}
                            </span>
                        </div>
                    </div>

                    {/* Desplegables compactos */}
                    <div className="mt-2.5 pt-2.5 border-t border-gray-100 space-y-1.5">
                        <button
                            type="button"
                            onClick={() => setMostrarInyecciones(prev => !prev)}
                            className="w-full flex items-center justify-between px-3 py-1.5 rounded-xl bg-gray-50 hover:bg-blue-50/50 border border-gray-200/80 transition text-left"
                        >
                            <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                                <span className="text-[10px] font-black text-neutral-700 uppercase tracking-widest">
                                    Inyecciones al Capital
                                </span>
                                <span className="bg-blue-100 text-blue-700 text-[9px] font-black px-1.5 py-0.5 rounded-full">
                                    {inyeccionesCapital.length}
                                </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                                <span className={`text-xs font-black tabular-nums ${mostrarValores ? 'text-blue-800' : 'text-gray-400'}`}>
                                    {mostrarValores ? `$${Number(resumenFinanciero.totalInyectado || 0).toFixed(2)}` : '$ ***.**'}
                                </span>
                                <svg
                                    className={`w-3.5 h-3.5 text-gray-400 transition-transform ${mostrarInyecciones ? 'rotate-180' : ''}`}
                                    fill="none"
                                    stroke="currentColor"
                                    viewBox="0 0 24 24"
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                                </svg>
                            </div>
                        </button>

                        {mostrarInyecciones && (
                            <div className="bg-gray-50/70 rounded-xl border border-gray-100 max-h-36 overflow-y-auto divide-y divide-gray-100">
                                {inyeccionesCapital.length === 0 ? (
                                    <p className="text-[11px] text-gray-400 text-center py-2.5 font-medium">
                                        Sin inyecciones registradas.
                                    </p>
                                ) : (
                                    inyeccionesCapital.map((iny) => (
                                        <div key={iny.id} className="flex items-center justify-between px-3 py-1.5 text-xs gap-2">
                                            <div className="min-w-0 flex-1">
                                                <p className="font-bold text-neutral-800 truncate text-[11px] leading-tight">
                                                    {iny.nota || 'Inyección de capital'}
                                                </p>
                                                <p className="text-[9px] font-bold text-gray-400 leading-tight">
                                                    {formatearFechaLatam(iny.fecha || iny.created_at)}
                                                </p>
                                            </div>
                                            <span className={`font-black text-xs tabular-nums shrink-0 ${mostrarValores ? 'text-blue-700' : 'text-gray-400'}`}>
                                                {mostrarValores ? `+$${Number(iny.monto || 0).toFixed(2)}` : '+$ ***.**'}
                                            </span>
                                        </div>
                                    ))
                                )}
                            </div>
                        )}

                        {resumenCapitalAjeno.cantidad > 0 && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setMostrarCapitalAjeno(prev => !prev)}
                                    className="w-full flex items-center justify-between px-3 py-1.5 rounded-xl bg-purple-50/60 hover:bg-purple-50 border border-purple-200/80 transition text-left"
                                >
                                    <div className="flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-purple-600"></span>
                                        <span className="text-[10px] font-black text-purple-900 uppercase tracking-widest">
                                            Capital Ajeno Activo
                                        </span>
                                        <span className="bg-purple-100 text-purple-700 text-[9px] font-black px-1.5 py-0.5 rounded-full">
                                            {resumenCapitalAjeno.cantidad}
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                        <span className={`text-xs font-black tabular-nums ${mostrarValores ? 'text-purple-800' : 'text-purple-300'}`}>
                                            {mostrarValores ? `$${resumenCapitalAjeno.capitalPorRecuperar.toFixed(2)}` : '$ ***.**'}
                                        </span>
                                        <svg
                                            className={`w-3.5 h-3.5 text-purple-400 transition-transform ${mostrarCapitalAjeno ? 'rotate-180' : ''}`}
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                        >
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                                        </svg>
                                    </div>
                                </button>

                                {mostrarCapitalAjeno && (
                                    <div className="bg-purple-50/40 rounded-xl border border-purple-100 max-h-36 overflow-y-auto divide-y divide-purple-100">
                                        {resumenCapitalAjeno.prestamos.map((p) => (
                                            <div key={p.id} className="flex items-center justify-between px-3 py-1.5 text-xs gap-2">
                                                <div className="min-w-0 flex-1">
                                                    <p className="font-bold text-purple-950 truncate text-[11px] leading-tight">
                                                        {p.clientes?.nombre || 'Cliente'}
                                                    </p>
                                                    <p className="text-[9px] font-bold text-purple-500 leading-tight">
                                                        Cobrado en mano: {mostrarValores ? `$${p.totalCobrado.toFixed(2)}` : '$ ***.**'}
                                                    </p>
                                                </div>
                                                <span className={`font-black text-xs tabular-nums shrink-0 ${mostrarValores ? 'text-purple-800' : 'text-purple-300'}`}>
                                                    {mostrarValores ? `$${Number(p.resumenCartera?.capitalPorRecuperar || 0).toFixed(2)}` : '$ ***.**'}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>

                {/* Buscador */}
                <div className="flex gap-2 items-center">
                    <div className="relative flex-1">
                        <svg className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                        <input type="text" placeholder="Buscar cliente..." value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className="w-full pl-9 pr-3 py-2 bg-white rounded-xl shadow-sm border border-gray-200 outline-none focus:border-amber-500 font-medium text-xs sm:text-sm text-gray-700 transition" />
                    </div>
                    {resumenCapitalAjeno.cantidad > 0 && (
                        <button
                            type="button"
                            onClick={() => setSoloCapitalAjeno(prev => !prev)}
                            className={`px-3 py-2 rounded-xl border text-[10px] font-black uppercase tracking-wider whitespace-nowrap shadow-sm transition flex items-center gap-1.5 ${soloCapitalAjeno
                                ? 'bg-purple-600 border-purple-700 text-white'
                                : 'bg-white border-purple-200 text-purple-700 hover:bg-purple-50'
                                }`}
                            title="Filtrar solo clientes con capital ajeno activo"
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${soloCapitalAjeno ? 'bg-white' : 'bg-purple-600'}`}></span>
                            Ajeno
                        </button>
                    )}
                </div>

                {/* Contadores */}
                <div className="flex items-center justify-between px-1 text-[11px] font-bold text-gray-500">
                    <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        Activos: <strong className="text-neutral-800">{contadoresClientes.activos}</strong>
                    </span>
                    <span>
                        Clientes totales: <strong className="text-neutral-800">{contadoresClientes.total}</strong>
                    </span>
                </div>

                {/* Lista de clientes */}
                <div className="space-y-2">
                    {cargando ? (
                        <div className="flex justify-center py-6"><div className="w-7 h-7 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div></div>
                    ) : clientesPaginados.length === 0 ? (
                        <div className="bg-white p-5 rounded-2xl shadow-sm text-center border border-gray-100">
                            <p className="text-gray-400 font-medium text-xs sm:text-sm">
                                {soloCapitalAjeno ? 'No se encontraron clientes con capital ajeno activo.' : 'No se encontraron clientes.'}
                            </p>
                        </div>
                    ) : (
                        clientesPaginados.map((cliente) => (
                            <ClienteAcordeon key={cliente.id} cliente={cliente} setPrestamoSeleccionado={setPrestamoSeleccionado} />
                        ))
                    )}
                </div>

                {totalPaginas > 1 && (
                    <div className="flex items-center justify-between bg-white px-3 py-2 rounded-2xl shadow-sm border border-gray-100">
                        <button onClick={() => setPagina(p => Math.max(1, p - 1))} disabled={pagina === 1} className="text-[10px] font-black uppercase tracking-widest px-3 py-1.5 bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed transition">
                            Anterior
                        </button>
                        <span className="text-xs font-bold text-gray-500">Página {pagina} de {totalPaginas}</span>
                        <button onClick={() => setPagina(p => Math.min(totalPaginas, p + 1))} disabled={pagina === totalPaginas} className="text-[10px] font-black uppercase tracking-widest px-3 py-1.5 bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed transition">
                            Siguiente
                        </button>
                    </div>
                )}
            </div>

            {modalInyeccionOpen && (
                <InyeccionCapitalModal
                    onClose={() => setModalInyeccionOpen(false)}
                    prestamistaId={user?.id}
                    inyecciones={inyeccionesCapital}
                    onUpdate={fetchDatosDashboard}
                    hoyStr={hoyStr}
                    mostrarValores={mostrarValores}
                />
            )}

            {prestamoSeleccionado && (
                prestamoSeleccionado.tipo_prestamo === 'mensual_interes' ? (
                    <LibretaInteresAbiertoModal
                        prestamo={prestamoSeleccionado}
                        onClose={() => setPrestamoSeleccionado(null)}
                        onFinalizar={finalizarPrestamo}
                        onUpdate={fetchDatosDashboard}
                    />
                ) : (
                    <CartulinaModal
                        prestamo={prestamoSeleccionado}
                        onClose={() => setPrestamoSeleccionado(null)}
                        onRenovar={renovarPrestamo}
                        onFinalizar={finalizarPrestamo}
                        onUpdate={fetchDatosDashboard}
                        fechaDesde={fechaDesde}
                        fechaHasta={fechaHasta}
                    />
                )
            )}
        </div>
    );
}