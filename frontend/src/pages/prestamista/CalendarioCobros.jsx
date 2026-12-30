import { useState, useEffect, useMemo } from 'react';
import supabase from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { Link, useNavigate } from 'react-router-dom';
import { generarReporteRutaPDF } from '../../utils/pdf/generarReporteRutaPDF';
import CartulinaModal from '../../components/CartulinaModal';
import LibretaInteresAbiertoModal from '../../components/LibretaInteresAbiertoModal';
import { desglosarPagosCuotaFija } from '../../utils/calculos/finanzasCalculos';

const limpiarCachesRelacionados = () => {
    try {
        sessionStorage.removeItem('anubis_morosos');
        Object.keys(sessionStorage).forEach(k => {
            if (k.startsWith('anubis_cuadre_v1_') || k.startsWith('anubis_cuadre_v2_') || k.startsWith('anubis_periodicos_v1_')) {
                sessionStorage.removeItem(k);
            }
        });
    } catch { /* ignorar */ }
};

const registrarCierrePostCuadre = (prestamoId) => {
    try {
        const previos = JSON.parse(localStorage.getItem('anubis_cierres_post_cuadre') || '[]');
        if (!previos.includes(prestamoId)) {
            localStorage.setItem('anubis_cierres_post_cuadre', JSON.stringify([...previos, prestamoId]));
        }
    } catch { /* ignorar */ }
};

const evaluarPrestamoEnFecha = (pInfo, cuotasPrestamo, historialLiquidado, fechaObjetivo) => {
    let montoIngresadoFisicamenteHoy = 0;
    let cuotasPagadasHoy = 0;
    let tieneCuotaProgramadaHoy = false;
    let estadoDisplay = 'pendiente';
    let horaFormateada = null;
    let horaPagoMs = 0;
    const notasSet = new Set();

    cuotasPrestamo.forEach(c => {
        if (c.notas?.trim()) notasSet.add(c.notas.trim());
        if (c.fecha_cobro === fechaObjetivo) {
            tieneCuotaProgramadaHoy = true;
            estadoDisplay = c.estado_cobro;
        }
        const fechaPago = c.estado_cobro === 'pagado' ? (c.fecha_pago_real || c.fecha_cobro) : null;
        if (fechaPago === fechaObjetivo) {
            montoIngresadoFisicamenteHoy += Number(c.monto_recibido || pInfo.valor_cuota);
            cuotasPagadasHoy += 1;
            if (c.fecha_registro) {
                const fObj = new Date(c.fecha_registro);
                if (fObj.getTime() > horaPagoMs) {
                    horaPagoMs = fObj.getTime();
                    horaFormateada = fObj.toLocaleTimeString('es-EC', { timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit', hour12: true });
                }
            }
        }
    });

    let cajaHoy = 0;
    let capitalAjenoHoy = 0;
    let gananciaHoy = 0;
    let gananciaAjenaHoy = 0;

    if (montoIngresadoFisicamenteHoy > 0) {
        estadoDisplay = 'pagado';
        const movsHoy = desglosarPagosCuotaFija(pInfo, historialLiquidado)
            .filter(d => d.fecha === fechaObjetivo && !d.esRenovacion);

        if (pInfo.es_capital_ajeno) {
            cajaHoy = montoIngresadoFisicamenteHoy;
            capitalAjenoHoy = montoIngresadoFisicamenteHoy;
            gananciaAjenaHoy = Number(movsHoy.reduce((s, d) => s + Number(d.parteGanancia || 0), 0).toFixed(2));
        } else {
            cajaHoy = Number(movsHoy.reduce((s, d) => s + Number(d.parteCapital || 0), 0).toFixed(2));
            gananciaHoy = Number(movsHoy.reduce((s, d) => s + Number(d.parteGanancia || 0), 0).toFixed(2));
        }
    } else if (tieneCuotaProgramadaHoy && estadoDisplay === 'pagado') {
        estadoDisplay = 'al_dia';
    }

    return {
        prestamoInfo: pInfo,
        montoIngresadoFisicamenteHoy,
        cajaHoy,
        capitalAjenoHoy,
        gananciaHoy,
        gananciaAjenaHoy,
        cuotasPagadasHoy,
        tieneCuotaProgramadaHoy,
        estadoDisplay,
        horaFormateada,
        horaPagoMs,
        notas: Array.from(notasSet).join(' | ')
    };
};

const armarClienteAgrupado = (cliente, listaPrestamos) => {
    const estados = listaPrestamos.map(p => p.estadoDisplay);
    let estadoGlobal = 'pendiente';
    if (estados.includes('no_pago')) estadoGlobal = 'no_pago';
    else if (estados.includes('pendiente')) estadoGlobal = 'pendiente';
    else if (estados.every(e => e === 'pagado')) estadoGlobal = 'pagado';
    else if (estados.every(e => e === 'al_dia' || e === 'pagado')) estadoGlobal = 'al_dia';

    return {
        cliente,
        listaPrestamos,
        estadoGlobal,
        ultimaHoraPago: listaPrestamos.reduce((max, p) => (p.horaPagoMs > max ? p.horaPagoMs : max), 0) || null,
        tieneCapitalAjeno: listaPrestamos.some(p => p.prestamoInfo.es_capital_ajeno)
    };
};

export default function CalendarioCobros() {
    const { user } = useAuth();
    const navigate = useNavigate();

    const hoyStr = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];
    const [fecha, setFecha] = useState(hoyStr);
    const [cobradorActivo, setCobradorActivo] = useState('todos');
    const [busqueda, setBusqueda] = useState('');

    const cacheKey = user?.id ? `anubis_ruta_v18_${user.id}_${fecha}` : null;

    const [clientesAgrupados, setClientesAgrupados] = useState(() => {
        try { return JSON.parse(sessionStorage.getItem(cacheKey))?.datos || []; } catch { return []; }
    });
    const [renovacionesDelDia, setRenovacionesDelDia] = useState(() => {
        try { return JSON.parse(sessionStorage.getItem(cacheKey))?.renovaciones || []; } catch { return []; }
    });
    const [cargando, setCargando] = useState(() => {
        try { return !sessionStorage.getItem(cacheKey); } catch { return true; }
    });
    const [prestamoSeleccionado, setPrestamoSeleccionado] = useState(null);

    useEffect(() => {
        if (!user?.id || !cacheKey) return;
        let tieneCache = false;
        try {
            const cache = JSON.parse(sessionStorage.getItem(cacheKey));
            if (cache) {
                setClientesAgrupados(cache.datos || []);
                setRenovacionesDelDia(cache.renovaciones || []);
                setCargando(false);
                tieneCache = true;
            }
        } catch { /* ignorar */ }

        if (!tieneCache) {
            setCargando(true);
            setRenovacionesDelDia([]);
        }
        fetchPagos(tieneCache);
    }, [user, fecha, cacheKey]);

    const fetchPagos = async (silencioso = false) => {
        if (!silencioso) setCargando(true);

        const { data, error } = await supabase
            .from('historial_pagos')
            .select(`
                id, fecha_cobro, estado_cobro, monto_recibido, notas, fecha_pago_real, fecha_registro,
                prestamos!inner (
                    id, valor_cuota, prestamista_id, estado, monto_total, monto_capital, interes_total, frecuencia, fecha_inicio, fecha_cierre, cobrador, tipo_prestamo, es_capital_ajeno,
                    clientes ( id, nombre, telefono )
                )
            `)
            .eq('prestamos.prestamista_id', user.id)
            .eq('prestamos.frecuencia', 'diario')
            .or(`fecha_cobro.eq.${fecha},fecha_pago_real.eq.${fecha}`)
            .range(0, 4999);

        if (error || !data) {
            setCargando(false);
            return;
        }

        const cuotasRelevantes = data.filter(c => {
            const fechaPago = c.estado_cobro === 'pagado' ? (c.fecha_pago_real || c.fecha_cobro) : null;
            return c.prestamos.estado === 'activo' || fechaPago === fecha;
        });

        const renovadosMap = {};
        data.forEach(c => {
            if (c.estado_cobro === 'renovado' && c.prestamos.tipo_prestamo !== 'mensual_interes') {
                const fRenov = c.fecha_pago_real || c.prestamos.fecha_cierre || c.fecha_cobro;
                if (fRenov === fecha) renovadosMap[c.prestamos.id] = c.prestamos;
            }
        });

        const prestamoIds = [...new Set([...cuotasRelevantes.map(c => c.prestamos.id), ...Object.keys(renovadosMap)])];
        const historialPorPrestamo = {};

        if (prestamoIds.length > 0) {
            const { data: liquidadas } = await supabase
                .from('historial_pagos')
                .select('id, prestamo_id, fecha_cobro, fecha_pago_real, monto_recibido, estado_cobro')
                .in('prestamo_id', prestamoIds)
                .in('estado_cobro', ['pagado', 'renovado'])
                .range(0, 9999);

            liquidadas?.forEach(c => {
                (historialPorPrestamo[c.prestamo_id] ||= []).push(c);
            });
        }

        const listaRenovaciones = Object.values(renovadosMap).map(pInfo => {
            const ganancia = desglosarPagosCuotaFija(pInfo, historialPorPrestamo[pInfo.id] || [])
                .filter(d => d.fecha === fecha && d.esRenovacion)
                .reduce((s, d) => s + Number(d.parteGanancia || 0), 0);
            return {
                prestamoId: pInfo.id,
                clienteNombre: pInfo.clientes?.nombre || 'Cliente',
                cobrador: pInfo.cobrador || 'principal',
                esAjeno: Boolean(pInfo.es_capital_ajeno),
                ganancia: Number(ganancia.toFixed(2))
            };
        }).filter(r => r.ganancia > 0);

        const mapaClientes = {};
        cuotasRelevantes.forEach(cuota => {
            const cliente = cuota.prestamos.clientes;
            const entry = (mapaClientes[cliente.id] ||= { cliente, prestamosMap: {} });
            const pEntry = (entry.prestamosMap[cuota.prestamos.id] ||= { prestamoInfo: cuota.prestamos, cuotas: [] });
            pEntry.cuotas.push(cuota);
        });

        const arrayClientes = Object.values(mapaClientes).map(({ cliente, prestamosMap }) =>
            armarClienteAgrupado(
                cliente,
                Object.values(prestamosMap).map(({ prestamoInfo, cuotas }) =>
                    evaluarPrestamoEnFecha(prestamoInfo, cuotas, historialPorPrestamo[prestamoInfo.id] || [], fecha)
                )
            )
        );

        setClientesAgrupados(arrayClientes);
        setRenovacionesDelDia(listaRenovaciones);
        if (cacheKey) {
            try { sessionStorage.setItem(cacheKey, JSON.stringify({ datos: arrayClientes, renovaciones: listaRenovaciones })); } catch { /* ignorar */ }
        }
        setCargando(false);
    };

    const manejarActualizacionModal = (prestamoActualizado, cuotasActualizadas) => {
        limpiarCachesRelacionados();
        if (!prestamoActualizado?.id || !Array.isArray(cuotasActualizadas)) {
            fetchPagos(true);
            return;
        }

        const historialLiquidado = cuotasActualizadas.filter(c => c.estado_cobro === 'pagado' || c.estado_cobro === 'renovado');
        const nuevoItem = evaluarPrestamoEnFecha(prestamoActualizado, cuotasActualizadas, historialLiquidado, fecha);

        setClientesAgrupados(prev => {
            const cid = prestamoActualizado.clientes?.id || prestamoActualizado.cliente_id;
            const siguiente = prev.map(c => {
                if (c.cliente.id !== cid) return c;
                const listaActualizada = c.listaPrestamos
                    .map(p => (p.prestamoInfo.id === prestamoActualizado.id ? nuevoItem : p))
                    .filter(p => p.prestamoInfo.estado === 'activo' || p.montoIngresadoFisicamenteHoy > 0);
                return listaActualizada.length ? armarClienteAgrupado(c.cliente, listaActualizada) : null;
            }).filter(Boolean);

            if (cacheKey) {
                try { sessionStorage.setItem(cacheKey, JSON.stringify({ datos: siguiente, renovaciones: renovacionesDelDia })); } catch { /* ignorar */ }
            }
            return siguiente;
        });
    };

    const normalizarTexto = (txt = '') => txt.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

    const clientesPorCobrador = useMemo(() => (
        clientesAgrupados.filter(c => cobradorActivo === 'todos' || c.listaPrestamos.some(p => (p.prestamoInfo.cobrador || 'principal') === cobradorActivo))
    ), [clientesAgrupados, cobradorActivo]);

    const clientesFiltrados = useMemo(() => {
        const termino = normalizarTexto(busqueda);
        const filtrados = termino
            ? clientesPorCobrador.filter(c => normalizarTexto(c.cliente.nombre).includes(termino) || c.cliente.telefono?.includes(termino))
            : clientesPorCobrador;

        const orden = { no_pago: 1, pendiente: 2, al_dia: 3, pagado: 4 };
        return [...filtrados].sort((a, b) => {
            const pA = orden[a.estadoGlobal] || 2;
            const pB = orden[b.estadoGlobal] || 2;
            if (pA !== pB) return pA - pB;
            if (pA === 4 && a.ultimaHoraPago && b.ultimaHoraPago) return b.ultimaHoraPago - a.ultimaHoraPago;
            return a.cliente.nombre.localeCompare(b.cliente.nombre);
        });
    }, [clientesPorCobrador, busqueda]);

    const {
        totalEsperado,
        totalCobrado,
        totalCajaHoy,
        totalCapitalAjenoHoy,
        totalGananciaHoy,
        totalGananciaAjenaCobrosHoy,
        totalGananciaRenovacionesHoy,
        totalGananciaRenovacionesAjenasHoy
    } = useMemo(() => {
        let esperado = 0, cobrado = 0, caja = 0, ajeno = 0, ganancia = 0, gananciaAjenaCobros = 0;
        clientesPorCobrador.forEach(c => {
            c.listaPrestamos.forEach(p => {
                if (cobradorActivo !== 'todos' && (p.prestamoInfo.cobrador || 'principal') !== cobradorActivo) return;
                if (p.tieneCuotaProgramadaHoy) esperado += Number(p.prestamoInfo.valor_cuota);
                cobrado += p.montoIngresadoFisicamenteHoy;
                caja += p.cajaHoy;
                ajeno += p.capitalAjenoHoy;
                ganancia += p.gananciaHoy;
                gananciaAjenaCobros += Number(p.gananciaAjenaHoy || 0);
            });
        });
        const renovFiltradas = renovacionesDelDia.filter(r => cobradorActivo === 'todos' || r.cobrador === cobradorActivo);
        const gananciaRenov = renovFiltradas.filter(r => !r.esAjeno).reduce((s, r) => s + r.ganancia, 0);
        const gananciaRenovAjena = renovFiltradas.filter(r => r.esAjeno).reduce((s, r) => s + r.ganancia, 0);

        return {
            totalEsperado: esperado,
            totalCobrado: cobrado,
            totalCajaHoy: caja,
            totalCapitalAjenoHoy: ajeno,
            totalGananciaHoy: ganancia,
            totalGananciaAjenaCobrosHoy: Number(gananciaAjenaCobros.toFixed(2)),
            totalGananciaRenovacionesHoy: Number(gananciaRenov.toFixed(2)),
            totalGananciaRenovacionesAjenasHoy: Number(gananciaRenovAjena.toFixed(2))
        };
    }, [clientesPorCobrador, renovacionesDelDia, cobradorActivo]);

    const totalGananciaAjenaDia = Number((totalGananciaAjenaCobrosHoy + totalGananciaRenovacionesAjenasHoy).toFixed(2));
    const totalCajaPropiaHoy = Math.max(0, totalCajaHoy - totalCapitalAjenoHoy);

    const descargarPDF = () => {
        const titulo = cobradorActivo === 'todos' ? 'Global' : cobradorActivo === 'ayudante' ? 'Ayudante' : 'Mis Cobros';
        const datosParaPDF = [];
        clientesPorCobrador.forEach(c => {
            c.listaPrestamos.forEach(p => {
                if (cobradorActivo !== 'todos' && (p.prestamoInfo.cobrador || 'principal') !== cobradorActivo) return;
                datosParaPDF.push({
                    prestamos: p.prestamoInfo,
                    estado_cobro: p.estadoDisplay,
                    monto_recibido: p.montoIngresadoFisicamenteHoy || p.prestamoInfo.valor_cuota,
                    cuotasPagadasHoy: p.cuotasPagadasHoy,
                    notas: p.notas
                });
            });
        });
        generarReporteRutaPDF(datosParaPDF, `${fecha} (DIARIO - ${titulo})`, totalEsperado, totalCobrado, {
            totalAjenoCobrado: totalCapitalAjenoHoy,
            totalGananciaAjena: totalGananciaAjenaDia
        });
    };

    const abrirCartulina = (pInfo) => {
        setPrestamoSeleccionado({
            ...pInfo,
            monto_capital: pInfo.monto_capital || pInfo.monto_total,
            interes_total: pInfo.interes_total || 0,
            cliente_id: pInfo.clientes.id
        });
    };

    const renovarPrestamo = (clienteId, prestamoId) => {
        registrarCierrePostCuadre(prestamoId);
        limpiarCachesRelacionados();
        navigate('/nuevo-prestamo', { state: { preselectClienteId: clienteId, prestamoARenovar: prestamoId } });
    };

    const finalizarPrestamo = async () => {
        const idFinalizar = prestamoSeleccionado.id;
        await Promise.all([
            supabase.from('prestamos').update({ estado: 'completado', saldo_pendiente: 0, fecha_cierre: fecha }).eq('id', idFinalizar),
            supabase.from('historial_pagos').update({ estado_cobro: 'pagado', monto_recibido: prestamoSeleccionado.valor_cuota, fecha_pago_real: fecha })
                .eq('prestamo_id', idFinalizar).in('estado_cobro', ['pendiente', 'no_pago'])
        ]);
        registrarCierrePostCuadre(idFinalizar);
        limpiarCachesRelacionados();
        setPrestamoSeleccionado(null);
        fetchPagos(true);
    };

    return (
        <div className="min-h-screen bg-gray-50 p-3 pb-20 overflow-x-hidden w-full font-sans">
            <div className="max-w-2xl mx-auto space-y-3">

                <div className="flex items-center justify-between">
                    <Link to="/dashboard" className="text-neutral-400 hover:text-amber-600 transition flex items-center gap-1 font-bold text-xs uppercase tracking-widest">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                        Volver
                    </Link>
                    <h1 className="text-lg font-black text-neutral-900 tracking-widest uppercase">Ruta Diaria</h1>
                </div>

                {/* Panel de filtros y resumen compacto */}
                <div className="bg-white p-3.5 rounded-2xl shadow-sm border border-gray-100 relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-1 h-full bg-amber-500"></div>

                    <div className="flex flex-col gap-2 mb-2.5">
                        <select value={cobradorActivo} onChange={(e) => setCobradorActivo(e.target.value)} className="w-full bg-gray-50 border border-gray-200 text-gray-800 rounded-xl px-3 py-2 outline-none font-bold text-xs sm:text-sm focus:border-amber-500 transition">
                            <option value="todos">Ver Ruta Completa (Yo + Ayudante)</option>
                            <option value="principal">Solo Mis Cobros</option>
                            <option value="ayudante">Solo Cobros del Ayudante</option>
                        </select>

                        <div className="flex gap-2">
                            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="w-full bg-gray-50 border border-gray-200 text-gray-800 rounded-xl px-3 py-2 outline-none font-bold text-xs sm:text-sm focus:border-amber-500 transition" />
                            <button onClick={descargarPDF} className="bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 px-3.5 rounded-xl font-bold text-xs flex items-center justify-center transition-colors shadow-sm gap-1.5 shrink-0">
                                <svg className="w-4 h-4 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                                PDF
                            </button>
                        </div>

                        <div className="relative">
                            <svg className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11A6 6 0 115 11a6 6 0 0112 0z" />
                            </svg>
                            <input
                                type="text"
                                value={busqueda}
                                onChange={(e) => setBusqueda(e.target.value)}
                                placeholder="Buscar cliente en la ruta..."
                                className="w-full bg-gray-50/80 border border-gray-200/80 text-gray-800 placeholder-gray-400 rounded-xl pl-8 pr-8 py-1.5 text-xs font-semibold outline-none focus:bg-white focus:border-amber-500 transition"
                            />
                            {busqueda && (
                                <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-xs font-black p-1">✕</button>
                            )}
                        </div>
                    </div>

                    <div className="flex justify-between items-end border-t border-gray-100 pt-2">
                        <div>
                            <p className="text-gray-400 font-bold uppercase text-[9px] tracking-widest">Esperado Hoy</p>
                            <p className="font-black text-lg text-neutral-800 tabular-nums leading-tight">${totalEsperado.toFixed(2)}</p>
                        </div>
                        <div className="text-right">
                            <p className="text-amber-500 font-bold uppercase text-[9px] tracking-widest">Cobrado Hoy</p>
                            <p className="font-black text-lg text-amber-500 tabular-nums leading-tight">${totalCobrado.toFixed(2)}</p>
                        </div>
                    </div>

                    {/* Resumen limpio y compacto */}
                    <div className="mt-2 border-t border-gray-100 divide-y divide-gray-100 text-xs">
                        <div className="py-1.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <p className="font-bold text-neutral-800 flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                                    Meter a Caja
                                </p>
                                <p className="text-[10px] text-gray-500 pl-3.5 truncate">
                                    {totalCapitalAjenoHoy > 0
                                        ? `Propio: $${totalCajaPropiaHoy.toFixed(2)} • Ajeno: $${totalCapitalAjenoHoy.toFixed(2)}`
                                        : 'De lo cobrado hoy'}
                                </p>
                            </div>
                            <span className="font-black text-sm text-blue-800 tabular-nums shrink-0">
                                ${totalCajaHoy.toFixed(2)}
                            </span>
                        </div>

                        <div className="py-1.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <p className="font-bold text-neutral-800 flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                                    Ganancia Cobros
                                </p>
                                <p className="text-[10px] text-gray-500 pl-3.5">Propia de lo cobrado hoy</p>
                            </div>
                            <span className="font-black text-sm text-emerald-700 tabular-nums shrink-0">
                                +${totalGananciaHoy.toFixed(2)}
                            </span>
                        </div>

                        {totalGananciaRenovacionesHoy > 0 && (
                            <div className="py-1.5 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="font-bold text-neutral-800 flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                        Sacar de Caja (Renovaciones)
                                    </p>
                                    <p className="text-[10px] text-gray-500 pl-3.5">
                                        Utilidad retenida • Total propia día: <strong className="text-neutral-700">+${(totalGananciaHoy + totalGananciaRenovacionesHoy).toFixed(2)}</strong>
                                    </p>
                                </div>
                                <span className="font-black text-sm text-amber-700 tabular-nums shrink-0">
                                    +${totalGananciaRenovacionesHoy.toFixed(2)}
                                </span>
                            </div>
                        )}

                        {totalGananciaAjenaDia > 0 && (
                            <div className="py-1.5 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="font-bold text-neutral-800 flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-purple-500 shrink-0" />
                                        Ganancia Ajena (Dueño)
                                    </p>
                                    <p className="text-[10px] text-gray-500 pl-3.5">
                                        {[
                                            totalGananciaAjenaCobrosHoy > 0 ? `Cobros: +$${totalGananciaAjenaCobrosHoy.toFixed(2)}` : null,
                                            totalGananciaRenovacionesAjenasHoy > 0 ? `Renov.: +$${totalGananciaRenovacionesAjenasHoy.toFixed(2)}` : null
                                        ].filter(Boolean).join(' • ')}
                                    </p>
                                </div>
                                <span className="font-black text-sm text-purple-700 tabular-nums shrink-0">
                                    +${totalGananciaAjenaDia.toFixed(2)}
                                </span>
                            </div>
                        )}
                    </div>
                </div>

                {/* Lista de clientes compacta con todos sus colores */}
                <div className="space-y-2.5">
                    {cargando ? (
                        <div className="flex justify-center py-8"><div className="w-7 h-7 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div></div>
                    ) : clientesFiltrados.length === 0 ? (
                        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 text-center">
                            <p className="text-gray-400 text-sm font-medium">{busqueda ? `No se encontró ningún cliente para "${busqueda}".` : 'No hay cobros diarios para esta fecha.'}</p>
                        </div>
                    ) : (
                        clientesFiltrados.map((item) => (
                            <div key={item.cliente.id} className={`bg-white p-3 rounded-2xl shadow-sm border-l-4 transition-all hover:shadow-md ${item.estadoGlobal === 'pagado' ? 'border-l-green-500 opacity-85' :
                                    item.estadoGlobal === 'no_pago' ? 'border-l-red-500' :
                                        item.estadoGlobal === 'al_dia' ? 'border-l-blue-400 opacity-90' :
                                            'border-l-amber-400'
                                }`}>
                                <div className="flex justify-between items-start gap-2 mb-2">
                                    <div className="min-w-0">
                                        <h2 className={`font-bold text-base leading-tight truncate ${item.tieneCapitalAjeno ? 'text-purple-800' : 'text-gray-800'}`}>{item.cliente.nombre}</h2>
                                        <p className="text-[11px] font-bold text-gray-400 flex items-center gap-1 mt-0.5">
                                            <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>
                                            {item.cliente.telefono || 'Sin número'}
                                        </p>
                                    </div>
                                    <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md shrink-0 ${item.estadoGlobal === 'pagado' ? 'bg-green-50 text-green-600 border border-green-200' :
                                            item.estadoGlobal === 'no_pago' ? 'bg-red-50 text-red-600 border border-red-200' :
                                                item.estadoGlobal === 'al_dia' ? 'bg-blue-50 text-blue-600 border border-blue-200' :
                                                    'bg-amber-50 text-amber-600 border border-amber-200'
                                        }`}>
                                        {item.estadoGlobal === 'pagado' ? '✓ Cobrado' : item.estadoGlobal === 'no_pago' ? '✗ Atrasado' : item.estadoGlobal === 'al_dia' ? 'Al Día' : 'Pendiente'}
                                    </span>
                                </div>

                                <div className="space-y-1.5 border-t border-gray-100 pt-2">
                                    {item.listaPrestamos.map(p => (
                                        <div key={p.prestamoInfo.id} className="flex justify-between items-center gap-2 bg-gray-50/70 px-2.5 py-2 rounded-lg border border-gray-100">
                                            <div className="flex flex-col min-w-0">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-xs font-black text-gray-700">Crédito ${p.prestamoInfo.monto_total}</span>
                                                    <span className="text-[10px] font-bold text-gray-500">• Cuota: ${p.prestamoInfo.valor_cuota}</span>
                                                    {p.prestamoInfo.estado !== 'activo' && (
                                                        <span className="text-[8px] font-black uppercase bg-neutral-200 text-neutral-700 px-1.5 py-0.5 rounded">
                                                            {p.prestamoInfo.estado === 'renovado' ? 'Renovado' : 'Finalizado'}
                                                        </span>
                                                    )}
                                                    {p.prestamoInfo.cobrador === 'ayudante' && (
                                                        <span className="text-[8px] font-black uppercase bg-neutral-200 text-neutral-600 px-1.5 py-0.5 rounded">Ayud.</span>
                                                    )}
                                                    {p.prestamoInfo.es_capital_ajeno && (
                                                        <span className="text-[8px] font-black uppercase bg-purple-100 text-purple-700 border border-purple-200 px-1.5 py-0.5 rounded">A</span>
                                                    )}
                                                </div>

                                                {p.montoIngresadoFisicamenteHoy > 0 && (
                                                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                                        {p.cajaHoy > 0 && (
                                                            <span className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded ${p.prestamoInfo.es_capital_ajeno ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}`}>
                                                                {p.prestamoInfo.es_capital_ajeno ? `Cap. Ajeno: $${p.cajaHoy.toFixed(2)}` : `Caja: $${p.cajaHoy.toFixed(2)}`}
                                                            </span>
                                                        )}
                                                        {!p.prestamoInfo.es_capital_ajeno && p.gananciaHoy > 0 && (
                                                            <span className="text-[8px] font-black uppercase bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">
                                                                Ganancia: +${p.gananciaHoy.toFixed(2)}
                                                            </span>
                                                        )}
                                                        {p.prestamoInfo.es_capital_ajeno && p.gananciaAjenaHoy > 0 && (
                                                            <span className="text-[8px] font-black uppercase bg-purple-200 text-purple-900 px-1.5 py-0.5 rounded">
                                                                Gan. Ajena: +${p.gananciaAjenaHoy.toFixed(2)}
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-2.5 shrink-0">
                                                {p.estadoDisplay === 'pagado' && (
                                                    <div className="text-right flex flex-col items-end">
                                                        <span className="font-black text-green-600 text-sm tabular-nums leading-tight">
                                                            ${p.montoIngresadoFisicamenteHoy > 0 ? p.montoIngresadoFisicamenteHoy.toFixed(2) : Number(p.prestamoInfo.valor_cuota).toFixed(2)}
                                                        </span>
                                                        {p.horaFormateada && (
                                                            <span className="text-[8px] font-bold text-gray-400 flex items-center gap-0.5">
                                                                <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                                                {p.horaFormateada}
                                                            </span>
                                                        )}
                                                        {p.cuotasPagadasHoy > 1 && <span className="block text-[8px] font-black text-green-700 uppercase">{p.cuotasPagadasHoy} cuotas</span>}
                                                    </div>
                                                )}
                                                <button onClick={() => abrirCartulina(p.prestamoInfo)} className="bg-white text-amber-700 hover:bg-amber-50 font-black tracking-widest uppercase text-[9px] px-2.5 py-1.5 rounded transition-colors border border-amber-200 shadow-sm">
                                                    Abrir
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {prestamoSeleccionado && (
                prestamoSeleccionado.tipo_prestamo === 'mensual_interes' ? (
                    <LibretaInteresAbiertoModal
                        prestamo={prestamoSeleccionado}
                        onClose={() => setPrestamoSeleccionado(null)}
                        onRenovar={renovarPrestamo}
                        onFinalizar={finalizarPrestamo}
                        onUpdate={() => fetchPagos(true)}
                    />
                ) : (
                    <CartulinaModal
                        prestamo={prestamoSeleccionado}
                        onClose={() => setPrestamoSeleccionado(null)}
                        onRenovar={renovarPrestamo}
                        onFinalizar={finalizarPrestamo}
                        onUpdate={manejarActualizacionModal}
                        fechaRuta={fecha}
                    />
                )
            )}
        </div>
    );
}