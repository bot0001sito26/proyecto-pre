import { useState } from 'react';

const formatearFrecuencia = (freq) => {
    if (!freq) return '';
    const f = freq.trim().toLowerCase();
    if (f === 'diario') return 'Diario';
    if (f === 'mensual') return 'Mensual';
    if (f === 'dias_7') return 'Semanal (7d)';
    if (f === 'dias_15') return 'Quincenal (15d)';
    if (f.startsWith('dias_')) return `Cada ${f.split('_')[1]} días`;
    return freq;
};

const obtenerDatosResumen = (p) => {
    if (p.resumenCartera) return p.resumenCartera;

    const esInteresAbierto = p.tipo_prestamo === 'mensual_interes';
    const capitalOriginal = Number(esInteresAbierto ? (p.monto_total || p.monto_capital || 0) : (p.monto_capital || 0));
    const capitalPorRecuperar = p.estado === 'activo' ? Math.max(0, Number(p.monto_capital || 0)) : 0;
    const montoACobrar = Number(p.monto_total || 0);
    const dineroRecaudado = esInteresAbierto
        ? Math.max(0, capitalOriginal - capitalPorRecuperar)
        : Math.max(0, montoACobrar - Number(p.saldo_pendiente ?? montoACobrar));
    const baseProgreso = esInteresAbierto ? capitalOriginal : montoACobrar;
    const porcentajeProgreso = baseProgreso > 0
        ? Math.min(100, Math.round((dineroRecaudado / baseProgreso) * 100))
        : 0;

    return {
        esInteresAbierto,
        capitalOriginal,
        capitalPorRecuperar,
        capitalRecuperado: Math.max(0, capitalOriginal - capitalPorRecuperar),
        montoACobrar,
        dineroRecaudado,
        gananciaRealizada: 0,
        capitalCubierto: capitalPorRecuperar <= 0,
        porcentajeProgreso
    };
};

export default function ClienteAcordeon({ cliente, setPrestamoSeleccionado }) {
    const [expandido, setExpandido] = useState(false);

    const prestamosActivos = cliente.prestamos.filter(p => p.estado === 'activo');
    const prestamosCerrados = cliente.prestamos.filter(p => p.estado !== 'activo');

    const capitalActivoCliente = prestamosActivos.reduce(
        (sum, p) => sum + obtenerDatosResumen(p).capitalPorRecuperar,
        0
    );

    return (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <div
                onClick={() => setExpandido(!expandido)}
                className="px-3.5 py-2.5 bg-white flex justify-between items-center cursor-pointer hover:bg-gray-50 transition gap-2"
            >
                <div className="min-w-0">
                    <h2 className="font-bold text-gray-800 text-sm truncate leading-tight">{cliente.nombre}</h2>
                    {cliente.telefono && (
                        <p className="text-[10px] font-bold text-gray-400 flex items-center gap-1 mt-0.5 leading-tight">
                            <svg className="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>
                            {cliente.telefono}
                        </p>
                    )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {prestamosActivos.length > 0 && (
                        <span className="hidden sm:inline-block bg-gray-100 text-gray-700 border border-gray-200 text-[9px] font-black px-2 py-0.5 rounded-md uppercase tracking-wider tabular-nums">
                            Cap. Pend: ${capitalActivoCliente.toFixed(2)}
                        </span>
                    )}
                    <span className="bg-amber-100 text-amber-700 border border-amber-200 text-[9px] font-black px-2 py-0.5 rounded-md uppercase tracking-wider">
                        {prestamosActivos.length} Activos
                    </span>
                    <svg className={`w-4 h-4 text-gray-400 transition-transform ${expandido ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                </div>
            </div>

            {expandido && (
                <div className="px-3 py-2.5 bg-gray-50/50 border-t border-gray-100">
                    {prestamosActivos.length > 0 && (
                        <div className="divide-y divide-gray-100">
                            {prestamosActivos.map(p => {
                                const resumen = obtenerDatosResumen(p);
                                const tieneAbonoParcial = resumen.capitalPorRecuperar > 0 && resumen.capitalPorRecuperar < resumen.capitalOriginal;

                                return (
                                    <div key={p.id} className="py-2 first:pt-0 last:pb-0">
                                        <div className="flex justify-between items-start gap-2">
                                            <div className="min-w-0">
                                                <p className="font-black text-gray-800 text-xs sm:text-sm flex items-center flex-wrap gap-1.5 leading-tight">
                                                    <span className="tabular-nums">Cap. por recuperar: ${resumen.capitalPorRecuperar.toFixed(2)}</span>
                                                    {tieneAbonoParcial && (
                                                        <span className="text-[10px] font-bold text-gray-400 tabular-nums">
                                                            (de ${resumen.capitalOriginal.toFixed(2)})
                                                        </span>
                                                    )}
                                                    {resumen.capitalCubierto && (
                                                        <span className="bg-emerald-100 text-emerald-700 text-[8px] px-1.5 py-0.5 rounded border border-emerald-200 uppercase tracking-widest">
                                                            Capital Cubierto
                                                        </span>
                                                    )}
                                                    {p.es_capital_ajeno && (
                                                        <span className="bg-purple-100 text-purple-700 text-[8px] px-1.5 py-0.5 rounded border border-purple-200 uppercase tracking-widest">
                                                            Capital A
                                                        </span>
                                                    )}
                                                </p>

                                                <p className="text-[10px] sm:text-[11px] font-bold text-amber-600 mt-0.5 leading-tight tabular-nums">
                                                    {resumen.esInteresAbierto ? (
                                                        <>
                                                            Original: ${resumen.capitalOriginal.toFixed(2)}
                                                            {resumen.capitalRecuperado > 0 && (
                                                                <span className="text-gray-500 font-semibold"> • Abonado: ${resumen.capitalRecuperado.toFixed(2)}</span>
                                                            )}
                                                        </>
                                                    ) : (
                                                        <>
                                                            A cobrar: ${resumen.montoACobrar.toFixed(2)}
                                                            {resumen.dineroRecaudado > 0 && (
                                                                <span className="text-gray-500 font-semibold"> • Cobrado: ${resumen.dineroRecaudado.toFixed(2)}</span>
                                                            )}
                                                        </>
                                                    )}
                                                </p>

                                                <p className="text-[9px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5 mt-0.5">
                                                    <span>{formatearFrecuencia(p.frecuencia)}</span>
                                                    <span className="text-gray-300">•</span>
                                                    <span>Inició: {p.fecha_inicio}</span>
                                                </p>
                                            </div>

                                            <button
                                                onClick={() => setPrestamoSeleccionado(p)}
                                                className="bg-white text-amber-600 text-[9px] font-black px-2.5 py-1.5 rounded-lg hover:bg-amber-50 transition uppercase tracking-widest border border-amber-200 shadow-sm shrink-0"
                                            >
                                                {resumen.esInteresAbierto ? 'Libreta' : 'Cartulina'}
                                            </button>
                                        </div>

                                        <div className="mt-1.5 space-y-0.5">
                                            <div className="flex justify-between items-center text-[9px] font-black uppercase tracking-wider text-gray-400">
                                                <span>{resumen.esInteresAbierto ? 'Capital recuperado' : 'Progreso de cobro'}</span>
                                                <span className={`tabular-nums ${resumen.capitalCubierto ? 'text-emerald-600' : 'text-amber-600'}`}>
                                                    {resumen.porcentajeProgreso}%
                                                </span>
                                            </div>
                                            <div className="w-full bg-gray-200 rounded-full h-1.5 overflow-hidden">
                                                <div
                                                    className={`h-1.5 rounded-full transition-all duration-500 ${resumen.capitalCubierto ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                                    style={{ width: `${resumen.porcentajeProgreso}%` }}
                                                ></div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {prestamosCerrados.length > 0 && (
                        <div className="mt-3 border-t border-gray-200 pt-2">
                            <h3 className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Historial Cerrado</h3>
                            <div className="divide-y divide-gray-100">
                                {prestamosCerrados.map(p => {
                                    const resumen = obtenerDatosResumen(p);

                                    return (
                                        <div key={p.id} className="py-1.5 opacity-75 grayscale hover:grayscale-0 transition">
                                            <div className="flex justify-between items-center gap-2">
                                                <div className="min-w-0">
                                                    <p className="font-bold text-gray-600 text-xs sm:text-sm flex items-center gap-1.5 leading-tight tabular-nums">
                                                        Capital prestado: ${resumen.capitalOriginal.toFixed(2)}
                                                        {p.es_capital_ajeno && (
                                                            <span className="bg-purple-100 text-purple-700 text-[8px] px-1.5 py-0.5 rounded border border-purple-200 uppercase tracking-widest">
                                                                Ajeno
                                                            </span>
                                                        )}
                                                    </p>
                                                    <p className="text-[9px] font-bold text-gray-400 uppercase tracking-widest flex items-center gap-1.5 mt-0.5">
                                                        <span>{formatearFrecuencia(p.frecuencia)}</span>
                                                        <span className="text-gray-300">•</span>
                                                        <span>Inició: {p.fecha_inicio}</span>
                                                        <span className="text-gray-300">•</span>
                                                        <span>{p.estado}</span>
                                                    </p>
                                                </div>
                                                <button
                                                    onClick={() => setPrestamoSeleccionado(p)}
                                                    className="bg-white text-gray-500 text-[9px] font-bold px-2.5 py-1 rounded-md uppercase tracking-wider hover:bg-gray-100 border border-gray-200 shrink-0"
                                                >
                                                    Ver
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}