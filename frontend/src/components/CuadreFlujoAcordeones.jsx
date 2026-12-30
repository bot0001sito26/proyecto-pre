import { Link } from 'react-router-dom';

const renderBadgeCategoria = (categoria) => (
    <span
        className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded shrink-0 ${categoria === 'diario'
            ? 'bg-amber-100 text-amber-800'
            : 'bg-neutral-900 text-white'
            }`}
    >
        {categoria === 'diario' ? 'Diario' : 'Periódico'}
    </span>
);

export default function CuadreFlujoAcordeones({
    cargando,
    resumen,
    cobrosDelDia,
    salidasDelDia,
    renovacionesDelDia,
    verCobros,
    setVerCobros,
    verSalidas,
    setVerSalidas,
    verRenovaciones,
    setVerRenovaciones,
    limiteCobros,
    setLimiteCobros,
    limiteSalidas,
    setLimiteSalidas,
    limiteRenovaciones,
    setLimiteRenovaciones,
    manejarScrollInfinito
}) {
    return (
        <div className="relative pl-5 space-y-2">
            <div aria-hidden="true" className="absolute left-2 top-4 bottom-4 w-0.5 bg-gray-200 rounded-full" />

            {/* Paso 1: Cobros */}
            <div className="relative">
                <span className="absolute -left-5 top-3 w-4 h-4 rounded-full bg-blue-600 text-white text-[9px] font-black flex items-center justify-center shadow-sm ring-4 ring-gray-50">
                    1
                </span>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                    <button
                        type="button"
                        onClick={() => setVerCobros(prev => !prev)}
                        aria-expanded={verCobros}
                        className="w-full px-3.5 py-2.5 hover:bg-gray-50 flex items-center justify-between gap-2 transition text-left"
                    >
                        <div>
                            <h2 className="text-xs font-black text-neutral-800 uppercase tracking-wider leading-tight">
                                Cobros ({cargando ? '...' : cobrosDelDia.length})
                            </h2>
                            <span className="block text-[10px] font-medium text-gray-400 leading-tight">
                                Entradas a caja en efectivo
                            </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            {!cargando && cobrosDelDia.length > 0 && (
                                <span className="text-xs font-black text-blue-700 tabular-nums">
                                    +${resumen.caja.toFixed(2)}
                                </span>
                            )}
                            <svg className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${verCobros ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                            </svg>
                        </div>
                    </button>

                    {verCobros && (
                        <div className="border-t border-gray-100">
                            {cargando ? (
                                <div className="flex justify-center py-6">
                                    <div className="w-6 h-6 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
                                </div>
                            ) : cobrosDelDia.length === 0 ? (
                                <p className="text-center text-xs text-gray-400 py-6 font-medium">
                                    Sin cobros en efectivo en esta fecha.
                                </p>
                            ) : (
                                <div onScroll={(e) => manejarScrollInfinito(e, cobrosDelDia.length, setLimiteCobros)} className="divide-y divide-gray-100 max-h-72 overflow-y-auto">
                                    {cobrosDelDia.slice(0, limiteCobros).map(mov => (
                                        <div key={mov.id} className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-gray-50/80 transition">
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5">
                                                    {renderBadgeCategoria(mov.categoria)}
                                                    <p className="font-bold text-xs sm:text-sm text-neutral-800 truncate">{mov.clienteNombre}</p>
                                                    {mov.esAjeno && <span className="text-[8px] font-black uppercase bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded shrink-0">A</span>}
                                                    {mov.cobrador === 'ayudante' && <span className="text-[8px] font-black uppercase bg-neutral-200 text-neutral-600 px-1.5 py-0.5 rounded shrink-0">Ayud.</span>}
                                                </div>
                                                <p className="text-[10px] font-semibold text-gray-500 leading-tight mt-0.5">
                                                    {mov.subtipo && <>{mov.subtipo} • </>}
                                                    Caja: <span className="text-blue-700 font-bold">${mov.caja.toFixed(2)}</span>
                                                    {mov.gananciaCobros > 0 && (
                                                        <> • Ganancia: <span className="text-emerald-600 font-bold">+${mov.gananciaCobros.toFixed(2)}</span></>
                                                    )}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <span className="font-black text-xs sm:text-sm text-neutral-900 tabular-nums">${mov.cobrado.toFixed(2)}</span>
                                                <Link to="/prestamos" state={{ abrirPrestamoId: mov.prestamoId }} className="text-gray-400 hover:text-amber-600 p-1 rounded-lg transition" title="Ver préstamo">
                                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" /></svg>
                                                </Link>
                                            </div>
                                        </div>
                                    ))}
                                    {limiteCobros < cobrosDelDia.length && (
                                        <div className="py-2 text-center text-[10px] font-bold uppercase tracking-widest text-gray-400 bg-gray-50/70">
                                            Mostrando {limiteCobros} de {cobrosDelDia.length} • Desliza para ver más
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Paso 2: Salidas */}
            {!cargando && salidasDelDia.length > 0 && (
                <div className="relative">
                    <span className="absolute -left-5 top-3 w-4 h-4 rounded-full bg-rose-600 text-white text-[9px] font-black flex items-center justify-center shadow-sm ring-4 ring-gray-50">
                        2
                    </span>

                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <button
                            type="button"
                            onClick={() => setVerSalidas(prev => !prev)}
                            aria-expanded={verSalidas}
                            className="w-full px-3.5 py-2.5 hover:bg-gray-50 flex items-center justify-between gap-2 transition text-left"
                        >
                            <div>
                                <h2 className="text-xs font-black text-neutral-800 uppercase tracking-wider leading-tight">
                                    Salidas ({salidasDelDia.length})
                                </h2>
                                <span className="block text-[10px] font-medium text-gray-400 leading-tight">
                                    Préstamos entregados en efectivo
                                </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs font-black text-rose-600 tabular-nums">
                                    -${resumen.salidaCaja.toFixed(2)}
                                </span>
                                <svg className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${verSalidas ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                                </svg>
                            </div>
                        </button>

                        {verSalidas && (
                            <div onScroll={(e) => manejarScrollInfinito(e, salidasDelDia.length, setLimiteSalidas)} className="divide-y divide-gray-100 border-t border-gray-100 max-h-72 overflow-y-auto">
                                {salidasDelDia.slice(0, limiteSalidas).map(mov => (
                                    <div key={mov.id} className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-gray-50/80 transition">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5">
                                                {renderBadgeCategoria(mov.categoria)}
                                                <p className="font-bold text-xs sm:text-sm text-neutral-800 truncate">{mov.clienteNombre}</p>
                                                {mov.esAjeno && <span className="text-[8px] font-black uppercase bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded shrink-0">A</span>}
                                                {mov.cobrador === 'ayudante' && <span className="text-[8px] font-black uppercase bg-neutral-200 text-neutral-600 px-1.5 py-0.5 rounded shrink-0">Ayud.</span>}
                                            </div>
                                            <p className="text-[10px] font-semibold text-gray-500 leading-tight mt-0.5">
                                                {mov.subtipo}
                                                {mov.descuentoRenovacionSalida > 0 && mov.capitalNominalSalida > 0 && !String(mov.subtipo || '').includes('-') && (
                                                    <> (${Number(mov.capitalNominalSalida).toFixed(2)} - ${Number(mov.descuentoRenovacionSalida).toFixed(2)} pend.)</>
                                                )}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <span className="font-black text-xs sm:text-sm text-rose-700 tabular-nums">-${mov.salidaCaja.toFixed(2)}</span>
                                            <Link to="/prestamos" state={{ abrirPrestamoId: mov.prestamoId }} className="text-gray-400 hover:text-amber-600 p-1 rounded-lg transition" title="Ver préstamo">
                                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" /></svg>
                                            </Link>
                                        </div>
                                    </div>
                                ))}
                                {limiteSalidas < salidasDelDia.length && (
                                    <div className="py-2 text-center text-[10px] font-bold uppercase tracking-widest text-gray-400 bg-gray-50/70">
                                        Mostrando {limiteSalidas} de {salidasDelDia.length} • Desliza para ver más
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Paso 3: Renovaciones */}
            {!cargando && renovacionesDelDia.length > 0 && (
                <div className="relative">
                    <span className="absolute -left-5 top-3 w-4 h-4 rounded-full bg-amber-500 text-neutral-950 text-[9px] font-black flex items-center justify-center shadow-sm ring-4 ring-gray-50">
                        {salidasDelDia.length > 0 ? '3' : '2'}
                    </span>

                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <button
                            type="button"
                            onClick={() => setVerRenovaciones(prev => !prev)}
                            aria-expanded={verRenovaciones}
                            className="w-full px-3.5 py-2.5 hover:bg-gray-50 flex items-center justify-between gap-2 transition text-left"
                        >
                            <div>
                                <h2 className="text-xs font-black text-neutral-800 uppercase tracking-wider leading-tight">
                                    Renovaciones ({renovacionesDelDia.length})
                                </h2>
                                <span className="block text-[10px] font-medium text-gray-400 leading-tight">
                                    Cruces y retiro de ganancia
                                </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                {resumen.gananciaRenovacion > 0 && (
                                    <span className="text-xs font-black text-amber-700 tabular-nums">
                                        -${resumen.gananciaRenovacion.toFixed(2)}
                                    </span>
                                )}
                                <svg className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${verRenovaciones ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                                </svg>
                            </div>
                        </button>

                        {verRenovaciones && (
                            <div onScroll={(e) => manejarScrollInfinito(e, renovacionesDelDia.length, setLimiteRenovaciones)} className="divide-y divide-gray-100 border-t border-gray-100 max-h-72 overflow-y-auto">
                                {renovacionesDelDia.slice(0, limiteRenovaciones).map(mov => (
                                    <div key={mov.id} className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-gray-50/80 transition">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5">
                                                {renderBadgeCategoria(mov.categoria)}
                                                <p className="font-bold text-xs sm:text-sm text-neutral-800 truncate">{mov.clienteNombre}</p>
                                                {mov.esAjeno && <span className="text-[8px] font-black uppercase bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded shrink-0">A</span>}
                                            </div>
                                            {mov.subtipo && (
                                                <p className="text-[10px] font-semibold text-gray-500 leading-tight mt-0.5">
                                                    {mov.subtipo}
                                                </p>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <span className="font-black text-xs sm:text-sm text-amber-700 tabular-nums">
                                                {mov.gananciaRenovacion > 0
                                                    ? `+$${mov.gananciaRenovacion.toFixed(2)}`
                                                    : `-$${Number(mov.montoDescontadoCruce || 0).toFixed(2)} cruce`}
                                            </span>
                                            <Link to="/prestamos" state={{ abrirPrestamoId: mov.prestamoId }} className="text-gray-400 hover:text-amber-600 p-1 rounded-lg transition" title="Ver préstamo">
                                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" /></svg>
                                            </Link>
                                        </div>
                                    </div>
                                ))}
                                {limiteRenovaciones < renovacionesDelDia.length && (
                                    <div className="py-2 text-center text-[10px] font-bold uppercase tracking-widest text-gray-400 bg-gray-50/70">
                                        Mostrando {limiteRenovaciones} de {renovacionesDelDia.length} • Desliza para ver más
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}