const getTipoBadge = (tipo) => {
    switch (tipo) {
        case 'corte_mes':
            return <span className="font-black uppercase text-[9px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">Inicio</span>;
        case 'pago_interes':
            return <span className="font-black uppercase text-[9px] px-1.5 py-0.5 rounded bg-green-100 text-green-800">Pago Int.</span>;
        case 'abono_capital':
            return <span className="font-black uppercase text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">Abono Cap.</span>;
        case 'ajuste_interes':
            return <span className="font-black uppercase text-[9px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-800">Ajuste</span>;
        default:
            return <span className="font-black uppercase text-[9px] px-1.5 py-0.5 rounded bg-gray-200 text-gray-700">{tipo}</span>;
    }
};

export default function HistorialTransaccionesLibreta({ cargando, movimientos }) {
    return (
        <div className="border-t border-gray-200 pt-2.5">
            <h3 className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                Historial de Transacciones
            </h3>
            {cargando ? (
                <div className="flex justify-center py-3">
                    <div className="w-5 h-5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
                </div>
            ) : movimientos.length === 0 ? (
                <p className="text-[11px] text-gray-400 text-center py-2.5">Sin movimientos registrados aún.</p>
            ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {movimientos.map(m => (
                        <div key={m.id} className="flex justify-between items-center bg-gray-50 px-2.5 py-2 rounded-lg border border-gray-100 text-xs gap-2">
                            <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                    {getTipoBadge(m.tipo)}
                                    <span className="text-[9px] font-bold text-gray-400 tabular-nums">{m.fecha}</span>
                                </div>
                                {m.notas && <p className="text-[10px] text-gray-600 mt-0.5 font-medium leading-snug">"{m.notas}"</p>}
                            </div>
                            <span className={`font-black text-xs sm:text-sm shrink-0 tabular-nums ${m.tipo === 'ajuste_interes' ? 'text-purple-600' : 'text-neutral-800'}`}>
                                ${parseFloat(m.monto).toFixed(2)}
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}