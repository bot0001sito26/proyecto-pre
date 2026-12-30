import { useState, useEffect, useMemo } from 'react';
import supabase from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { Link, useNavigate } from 'react-router-dom';
import CartulinaModal from '../../components/CartulinaModal';
import LibretaInteresAbiertoModal from '../../components/LibretaInteresAbiertoModal';
import { formatearFechaLatam } from '../../utils/calculos/finanzasCalculos';

const esFrecuenciaPeriodica = (freq) => {
    if (!freq || typeof freq !== 'string') return false;
    const f = freq.trim().toLowerCase();
    if (f === 'mensual') return true;
    if (f.startsWith('dias_')) {
        const dias = parseInt(f.split('_')[1], 10);
        return !Number.isNaN(dias) && dias > 1;
    }
    return false;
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

function PrestamoGrupoAcordeon({ grupo, abrirModal }) {
    const [expandido, setExpandido] = useState(false);
    const mult = grupo.prestamosAgrupados.length > 1;
    const pPrincipal = grupo.prestamosAgrupados[0];

    return (
        <div className={`bg-white rounded-2xl shadow-sm border-l-4 overflow-hidden transition-all hover:shadow-md ${grupo.atrasado ? 'border-l-red-500 bg-red-50/20' : 'border-l-amber-400'}`}>
            <div onClick={() => mult ? setExpandido(!expandido) : undefined} className={`px-3.5 py-2.5 flex justify-between items-center gap-2 ${mult ? 'cursor-pointer hover:bg-gray-50' : ''}`}>
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <h2 className={`font-bold text-sm sm:text-base leading-tight truncate ${grupo.tieneCapitalAjeno ? 'text-purple-800' : 'text-gray-800'}`}>
                            {grupo.clientes.nombre}
                        </h2>
                        {mult && (
                            <span className="bg-amber-100 text-amber-800 text-[9px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-wider border border-amber-200 shrink-0">
                                {grupo.prestamosAgrupados.length} Créditos
                            </span>
                        )}
                    </div>
                    <p className="text-[10px] font-bold text-gray-400 mt-0.5 flex items-center gap-1 leading-tight">
                        <svg className="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>
                        {grupo.clientes.telefono || 'Sin número'}
                    </p>

                    <div className={`text-[10px] font-black mt-1 flex flex-col leading-tight ${grupo.atrasado ? 'text-red-600' : 'text-neutral-600'}`}>
                        {grupo.atrasado ? (
                            <>
                                <span>{grupo.mensajeAtraso}</span>
                                <span className="text-[9px] text-red-400">Vencimiento más próximo: {formatearFechaLatam(grupo.fechaVencimiento)}</span>
                            </>
                        ) : (
                            `🗓️ Próximo Pago: ${formatearFechaLatam(grupo.fechaVencimiento)}`
                        )}
                    </div>

                    {!mult && (
                        <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                            {pPrincipal.tipo_prestamo === 'mensual_interes' && (
                                <>
                                    <span className={`text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded border ${pPrincipal.frecuencia.startsWith('dias_') ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-purple-100 text-purple-800 border-purple-200'}`}>
                                        {pPrincipal.frecuencia.startsWith('dias_') ? `Interés (${pPrincipal.frecuencia.split('_')[1]} Días)` : 'Interés Abierto'}
                                    </span>
                                    <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 border border-gray-200 tabular-nums">
                                        Cap. Actual: ${pPrincipal.capitalActivo.toFixed(2)}
                                    </span>
                                </>
                            )}
                            {pPrincipal.cobrador === 'ayudante' && (
                                <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-500 border border-neutral-200">Ayudante</span>
                            )}
                            {pPrincipal.es_capital_ajeno && (
                                <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 border border-purple-200">
                                    A
                                </span>
                            )}
                        </div>
                    )}
                </div>

                <div className="text-right flex flex-col items-end justify-center gap-1.5 shrink-0">
                    <p className="font-black text-gray-800 text-lg leading-none tabular-nums">${grupo.montoTotalSuma.toFixed(2)}</p>
                    {!mult ? (
                        <button onClick={(e) => { e.stopPropagation(); abrirModal(pPrincipal); }} className="bg-amber-50 text-amber-700 hover:bg-amber-100 font-black tracking-widest uppercase text-[9px] px-3 py-1.5 rounded-lg transition-colors border border-amber-200 shadow-sm">
                            {pPrincipal.tipo_prestamo === 'mensual_interes' ? 'Abrir Libreta' : 'Abrir Cartulina'}
                        </button>
                    ) : (
                        <svg className={`w-5 h-5 text-gray-400 transition-transform ${expandido ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" /></svg>
                    )}
                </div>
            </div>

            {mult && expandido && (
                <div className="px-3 py-2 bg-gray-50/80 border-t border-gray-100 divide-y divide-gray-200">
                    {grupo.prestamosAgrupados.map((subP) => (
                        <div key={subP.id} className="py-2 flex justify-between items-center gap-2 first:pt-1 last:pb-1">
                            <div className="min-w-0">
                                <p className="font-black text-gray-800 text-xs sm:text-sm flex items-center gap-1.5 leading-tight tabular-nums">
                                    Capital: ${subP.tipo_prestamo === 'mensual_interes' ? subP.capitalActivo.toFixed(2) : subP.monto_capital}
                                    {subP.es_capital_ajeno && (
                                        <span className="text-[8px] font-black uppercase bg-purple-100 text-purple-700 border border-purple-200 px-1.5 py-0.5 rounded">
                                            A
                                        </span>
                                    )}
                                </p>
                                <p className="text-[10px] font-bold text-amber-600 mt-0.5 leading-tight tabular-nums">
                                    {subP.tipo_prestamo === 'mensual_interes'
                                        ? `Int. Ciclo: $${subP.interesCicloActual.toFixed(2)}`
                                        : `Cuota: $${subP.valor_cuota}`}
                                </p>
                                <p className={`text-[9px] font-bold uppercase tracking-wider mt-0.5 ${subP.atrasado ? 'text-red-500' : 'text-gray-500'}`}>
                                    {subP.tipo_prestamo === 'mensual_interes' ? (subP.frecuencia.startsWith('dias_') ? `Int. (${subP.frecuencia.split('_')[1]} Días)` : 'Interés Abierto') : 'Cuota Fija'} • Corte: {formatearFechaLatam(subP.fechaVencimiento)}
                                </p>
                            </div>
                            <button onClick={(e) => { e.stopPropagation(); abrirModal(subP); }} className="bg-white text-amber-600 text-[9px] font-black px-2.5 py-1.5 rounded-lg hover:bg-amber-50 transition uppercase tracking-widest border border-amber-200 shadow-sm shrink-0">
                                {subP.tipo_prestamo === 'mensual_interes' ? 'Libreta' : 'Cartulina'}
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export default function CobrosPeriodicos() {
    const { user } = useAuth();
    const navigate = useNavigate();

    const hoyStr = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];

    const [modalidadActiva, setModalidadActiva] = useState('mensual');
    const [cobradorActivo, setCobradorActivo] = useState('todos');
    const [busqueda, setBusqueda] = useState('');

    const cacheKey = user?.id ? `anubis_periodicos_v1_${user.id}` : null;

    const [prestamos, setPrestamos] = useState(() => {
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
            const guardado = sessionStorage.getItem(cacheKey);
            return !guardado || JSON.parse(guardado).length === 0;
        } catch {
            return true;
        }
    });

    const [prestamoSeleccionado, setPrestamoSeleccionado] = useState(null);

    useEffect(() => {
        if (user?.id) fetchPrestamosPeriodicos();
    }, [user]);

    const fetchPrestamosPeriodicos = async () => {
        if (prestamos.length === 0) setCargando(true);

        const { data, error } = await supabase
            .from('prestamos')
            .select(`
                id, monto_total, monto_capital, frecuencia, fecha_inicio, estado, valor_cuota, cobrador, tipo_prestamo, es_capital_ajeno,
                clientes ( id, nombre, telefono ),
                historial_pagos ( id, fecha_cobro, estado_cobro, monto_recibido ),
                movimientos_mensuales ( tipo, monto, fecha )
            `)
            .eq('prestamista_id', user.id)
            .eq('estado', 'activo')
            .neq('frecuencia', 'diario')
            .neq('frecuencia', 'dias_1');

        if (!error && data) {
            const procesados = data
                .filter(p => esFrecuenciaPeriodica(p.frecuencia))
                .map(p => {
                    let fechaVencimiento = 'Sin fecha';
                    let atrasado = false;
                    let mensajeAtraso = '';
                    let capitalActivo = parseFloat(p.monto_total);
                    let interesCicloActual = capitalActivo * 0.20;

                    if (p.tipo_prestamo === 'mensual_interes') {
                        const isFrecuenciaPorDias = p.frecuencia?.startsWith('dias_');
                        const diasFrecuencia = isFrecuenciaPorDias ? parseInt(p.frecuencia.split('_')[1], 10) : 30;
                        const isPersonalizado = isFrecuenciaPorDias && p.frecuencia !== 'dias_7' && p.frecuencia !== 'dias_15';

                        let cortesPorMes = 1;
                        if (p.frecuencia === 'dias_7') cortesPorMes = 4;
                        else if (p.frecuencia === 'dias_15') cortesPorMes = 2;
                        else if (isPersonalizado) cortesPorMes = 1;

                        const cortesParaRecalcular = Math.max(1, Math.round(cortesPorMes));
                        const capitalOriginal = parseFloat(p.monto_total);
                        const movimientos = p.movimientos_mensuales || [];

                        const obtenerCapitalEnFecha = (fechaInicioBloque) => {
                            const abonosHastaEsaFecha = movimientos
                                .filter(m => m.tipo === 'abono_capital' && m.fecha <= fechaInicioBloque)
                                .reduce((sum, m) => sum + parseFloat(m.monto), 0);
                            return Math.max(0, capitalOriginal - abonosHastaEsaFecha);
                        };

                        const abonosTotales = movimientos
                            .filter(m => m.tipo === 'abono_capital')
                            .reduce((sum, m) => sum + parseFloat(m.monto), 0);

                        capitalActivo = Math.max(0, capitalOriginal - abonosTotales);
                        interesCicloActual = (capitalActivo * 0.20) / cortesPorMes;

                        const pagado = movimientos.filter(m => m.tipo === 'pago_interes').reduce((sum, m) => sum + parseFloat(m.monto), 0);
                        const ajustes = movimientos.filter(m => m.tipo === 'ajuste_interes').reduce((sum, m) => sum + parseFloat(m.monto), 0);

                        let generado = 0;
                        let fechaInicioMesLogico = p.fecha_inicio;
                        let capitalDelBloqueActual = capitalOriginal;
                        let interesEsteCorte = (capitalDelBloqueActual * 0.20) / cortesPorMes;

                        if (isFrecuenciaPorDias) {
                            let iteracionCorte = 1;
                            let fechaCorteEfectiva = sumarDias(p.fecha_inicio, diasFrecuencia);

                            while (fechaCorteEfectiva < hoyStr) {
                                if ((iteracionCorte - 1) % cortesParaRecalcular === 0) {
                                    capitalDelBloqueActual = obtenerCapitalEnFecha(fechaInicioMesLogico);
                                    interesEsteCorte = (capitalDelBloqueActual * 0.20) / cortesPorMes;
                                }

                                generado += interesEsteCorte;

                                if (iteracionCorte % cortesParaRecalcular === 0) {
                                    fechaInicioMesLogico = fechaCorteEfectiva;
                                }

                                iteracionCorte++;
                                fechaCorteEfectiva = sumarDias(p.fecha_inicio, diasFrecuencia * iteracionCorte);
                            }

                            fechaVencimiento = fechaCorteEfectiva;
                        } else {
                            let iteracionCorte = 1;
                            let fechaCorteEfectiva = sumarMesesPreservandoDia(p.fecha_inicio, iteracionCorte);

                            while (fechaCorteEfectiva < hoyStr) {
                                capitalDelBloqueActual = obtenerCapitalEnFecha(fechaInicioMesLogico);
                                interesEsteCorte = (capitalDelBloqueActual * 0.20) / cortesPorMes;

                                generado += interesEsteCorte;

                                fechaInicioMesLogico = fechaCorteEfectiva;
                                iteracionCorte++;
                                fechaCorteEfectiva = sumarMesesPreservandoDia(p.fecha_inicio, iteracionCorte);
                            }

                            fechaVencimiento = fechaCorteEfectiva;
                        }

                        const pendiente = Math.max(0, generado - pagado - ajustes);
                        if (pendiente > 0.01) {
                            atrasado = true;
                            mensajeAtraso = `Deuda: $${pendiente.toFixed(2)}`;
                        }

                    } else {
                        const pendientes = (p.historial_pagos || [])
                            .filter(pago => pago.estado_cobro === 'pendiente' || pago.estado_cobro === 'no_pago')
                            .sort((a, b) => a.fecha_cobro.localeCompare(b.fecha_cobro));

                        if (pendientes.length > 0) {
                            fechaVencimiento = pendientes[0].fecha_cobro;
                            const cuotasVencidas = pendientes.filter(pago => pago.fecha_cobro < hoyStr).length;

                            if (cuotasVencidas > 0) {
                                atrasado = true;
                                mensajeAtraso = `${cuotasVencidas} cuota(s) vencida(s)`;
                            }
                        } else {
                            fechaVencimiento = p.fecha_inicio;
                        }
                    }

                    return {
                        ...p,
                        fechaVencimiento,
                        atrasado,
                        mensajeAtraso,
                        capitalActivo,
                        interesCicloActual
                    };
                });

            setPrestamos(procesados);
            if (cacheKey) {
                try {
                    sessionStorage.setItem(cacheKey, JSON.stringify(procesados));
                } catch {
                    // Ignorar error de cuota
                }
            }
        }
        setCargando(false);
    };

    const prestamosFiltrados = useMemo(() => {
        const filtrados = prestamos.filter(p => {
            const f = (p.frecuencia || '').trim().toLowerCase();
            let coincideModalidad = true;
            if (modalidadActiva === 'semanal') coincideModalidad = f === 'dias_7';
            else if (modalidadActiva === 'quincenal') coincideModalidad = f === 'dias_15';
            else if (modalidadActiva === 'mensual') coincideModalidad = f === 'mensual';
            else if (modalidadActiva === 'especial') {
                coincideModalidad = f.startsWith('dias_') && f !== 'dias_1' && f !== 'dias_7' && f !== 'dias_15';
            }

            if (!coincideModalidad) return false;

            const cobradorReal = p.cobrador || 'principal';
            const coincideCobrador = cobradorActivo === 'todos' || cobradorReal === cobradorActivo;
            const termino = busqueda.toLowerCase().trim();
            const coincideTexto = p.clientes?.nombre.toLowerCase().includes(termino);
            return coincideCobrador && coincideTexto;
        });

        const agrupadosPorCliente = {};
        filtrados.forEach(p => {
            const clienteId = p.clientes.id;
            const montoMostrar = parseFloat(p.tipo_prestamo === 'mensual_interes' ? p.interesCicloActual : p.valor_cuota);

            if (!agrupadosPorCliente[clienteId]) {
                agrupadosPorCliente[clienteId] = {
                    ...p,
                    prestamosAgrupados: [p],
                    montoTotalSuma: montoMostrar,
                    atrasadoAlguna: p.atrasado,
                    mensajesAtraso: p.mensajeAtraso ? [p.mensajeAtraso] : [],
                    tieneCapitalAjeno: p.es_capital_ajeno
                };
            } else {
                const item = agrupadosPorCliente[clienteId];
                item.prestamosAgrupados.push(p);
                item.montoTotalSuma += montoMostrar;

                if (p.atrasado) {
                    item.atrasadoAlguna = true;
                    if (p.mensajeAtraso && !item.mensajesAtraso.includes(p.mensajeAtraso)) {
                        item.mensajesAtraso.push(p.mensajeAtraso);
                    }
                }

                if (p.es_capital_ajeno) {
                    item.tieneCapitalAjeno = true;
                }

                if (p.fechaVencimiento.localeCompare(item.fechaVencimiento) < 0) {
                    item.fechaVencimiento = p.fechaVencimiento;
                }
            }
        });

        const resultadoFinal = Object.values(agrupadosPorCliente).map(item => ({
            ...item,
            atrasado: item.atrasadoAlguna,
            mensajeAtraso: item.mensajesAtraso.join(' | ')
        }));

        return resultadoFinal.sort((a, b) => {
            if (a.atrasado && !b.atrasado) return -1;
            if (!a.atrasado && b.atrasado) return 1;
            return a.fechaVencimiento.localeCompare(b.fechaVencimiento);
        });
    }, [prestamos, modalidadActiva, cobradorActivo, busqueda]);

    const registrarCierrePostCuadre = (prestamoId) => {
        const previos = JSON.parse(localStorage.getItem('anubis_cierres_post_cuadre') || '[]');
        if (!previos.includes(prestamoId)) {
            localStorage.setItem('anubis_cierres_post_cuadre', JSON.stringify([...previos, prestamoId]));
        }
    };

    const abrirModal = (prestamo) => setPrestamoSeleccionado(prestamo);
    const renovarPrestamo = (clienteId, prestamoId) => {
        registrarCierrePostCuadre(prestamoId);
        navigate('/nuevo-prestamo', { state: { preselectClienteId: clienteId, prestamoARenovar: prestamoId } });
    };

    const finalizarPrestamo = async () => {
        await supabase.from('prestamos').update({ estado: 'completado', saldo_pendiente: 0, fecha_cierre: hoyStr }).eq('id', prestamoSeleccionado.id);
        if (prestamoSeleccionado.tipo_prestamo !== 'mensual_interes') {
            await supabase.from('historial_pagos').update({ estado_cobro: 'pagado', monto_recibido: prestamoSeleccionado.valor_cuota, fecha_pago_real: hoyStr })
                .eq('prestamo_id', prestamoSeleccionado.id).in('estado_cobro', ['pendiente', 'no_pago']);
        }
        registrarCierrePostCuadre(prestamoSeleccionado.id);
        setPrestamoSeleccionado(null);
        fetchPrestamosPeriodicos();
    };

    return (
        <div className="min-h-screen bg-gray-50 p-3 pb-20 overflow-x-hidden w-full font-sans">
            <div className="max-w-2xl mx-auto space-y-3">
                {/* Cabecera */}
                <div className="flex items-center justify-between">
                    <Link to="/dashboard" className="text-neutral-400 hover:text-amber-600 transition flex items-center gap-1 font-bold text-xs uppercase tracking-widest">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                        Volver
                    </Link>
                    <h1 className="text-lg font-black text-neutral-900 tracking-widest uppercase">Periódicos</h1>
                </div>

                {/* Tabs de modalidad */}
                <div className="grid grid-cols-4 gap-1 bg-gray-200 p-1 rounded-xl">
                    {[
                        { id: 'semanal', label: 'Sem.' },
                        { id: 'quincenal', label: 'Quin.' },
                        { id: 'mensual', label: 'Mens.' },
                        { id: 'especial', label: 'Especial' }
                    ].map(tab => (
                        <button
                            key={tab.id}
                            onClick={() => { setModalidadActiva(tab.id); setBusqueda(''); }}
                            className={`py-2 text-[11px] font-black uppercase tracking-wider rounded-lg transition-all ${modalidadActiva === tab.id ? 'bg-neutral-900 text-amber-500 shadow-sm' : 'text-gray-600 hover:text-neutral-900'}`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                {/* Buscador y filtro */}
                <div className="bg-white p-2.5 rounded-2xl shadow-sm border border-gray-100 relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-1 h-full bg-amber-500"></div>

                    <div className="flex flex-col md:flex-row gap-2">
                        <div className="flex-1 relative">
                            <svg className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                            <input
                                type="text" placeholder="Buscar cliente..." value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
                                className="w-full bg-gray-50 border border-gray-200 text-gray-800 rounded-xl pl-9 pr-3 py-2 outline-none font-bold text-xs sm:text-sm focus:border-amber-500 transition"
                            />
                        </div>
                        <select value={cobradorActivo} onChange={(e) => setCobradorActivo(e.target.value)} className="w-full md:w-1/3 bg-gray-50 border border-gray-200 text-gray-800 rounded-xl px-3 py-2 outline-none font-bold text-xs sm:text-sm focus:border-amber-500 transition">
                            <option value="todos">Todos (Cobradores)</option>
                            <option value="principal">Solo Míos</option>
                            <option value="ayudante">Ayudante</option>
                        </select>
                    </div>
                </div>

                {/* Listado */}
                <div className="space-y-2">
                    {cargando ? (
                        <div className="flex justify-center py-6"><div className="w-7 h-7 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div></div>
                    ) : prestamosFiltrados.length === 0 ? (
                        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 text-center">
                            <p className="text-gray-400 font-medium text-xs sm:text-sm">{busqueda ? 'No se encontraron clientes con ese nombre.' : 'No hay créditos activos en esta modalidad.'}</p>
                        </div>
                    ) : (
                        prestamosFiltrados.map((grupo) => (
                            <PrestamoGrupoAcordeon key={grupo.id} grupo={grupo} abrirModal={abrirModal} />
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
                        onUpdate={fetchPrestamosPeriodicos}
                    />
                ) : (
                    <CartulinaModal
                        prestamo={prestamoSeleccionado}
                        onClose={() => setPrestamoSeleccionado(null)}
                        onRenovar={renovarPrestamo}
                        onFinalizar={finalizarPrestamo}
                        onUpdate={fetchPrestamosPeriodicos}
                    />
                )
            )}
        </div>
    );
}