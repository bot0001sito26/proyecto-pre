import { useState } from 'react';
import supabase from '../supabaseClient';
import { formatearFechaLatam } from '../utils/calculos/finanzasCalculos';

export default function InyeccionCapitalModal({ onClose, prestamistaId, inyecciones, onUpdate, hoyStr, mostrarValores }) {
    const [monto, setMonto] = useState('');
    const [fecha, setFecha] = useState(hoyStr);
    const [nota, setNota] = useState('');
    const [guardando, setGuardando] = useState(false);

    const guardar = async (e) => {
        e.preventDefault();
        const valor = parseFloat(monto);
        if (isNaN(valor) || valor <= 0 || !prestamistaId) return;

        setGuardando(true);
        const { error } = await supabase.from('inyecciones_caja').insert({
            prestamista_id: prestamistaId,
            monto: valor,
            fecha: fecha || hoyStr,
            nota: nota.trim() || 'Inyección de capital'
        });

        if (!error) {
            await onUpdate();
            onClose();
        }
        setGuardando(false);
    };

    const eliminar = async (id) => {
        const { error } = await supabase
            .from('inyecciones_caja')
            .delete()
            .eq('id', id)
            .eq('prestamista_id', prestamistaId);

        if (!error) await onUpdate();
    };

    return (
        <div className="fixed inset-0 bg-neutral-950/70 flex items-center justify-center p-3 z-50 backdrop-blur-sm">
            <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden border border-gray-100">
                <div className="px-4 py-3 bg-neutral-900 text-white flex justify-between items-center border-b border-amber-500/30">
                    <span className="text-xs font-black uppercase tracking-widest text-amber-500">Inyección de Capital</span>
                    <button type="button" onClick={onClose} className="text-neutral-400 hover:text-white font-bold p-0.5">✕</button>
                </div>

                <form onSubmit={guardar} className="p-4 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <label className="text-[9px] font-black text-gray-500 uppercase tracking-widest mb-0.5 block">Monto ($)</label>
                            <input type="number" step="0.01" min="0.01" required autoFocus value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0.00" className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm font-black outline-none focus:border-blue-500 tabular-nums" />
                        </div>
                        <div>
                            <label className="text-[9px] font-black text-gray-500 uppercase tracking-widest mb-0.5 block">Fecha</label>
                            <input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 text-xs sm:text-sm font-bold outline-none focus:border-blue-500" />
                        </div>
                    </div>
                    <input type="text" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota opcional (Ej: Capital inicial)" className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs sm:text-sm outline-none focus:border-blue-500" />
                    <button type="submit" disabled={guardando} className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black uppercase tracking-widest text-xs py-2.5 rounded-xl transition">
                        {guardando ? 'Guardando...' : 'Agregar a Caja'}
                    </button>
                </form>

                {inyecciones.length > 0 && (
                    <div className="px-4 pb-4 border-t border-gray-100 pt-2.5 max-h-40 overflow-y-auto space-y-1.5">
                        {inyecciones.map(item => (
                            <div key={item.id} className="flex items-center justify-between bg-gray-50 px-3 py-2 rounded-xl text-xs gap-2">
                                <div className="min-w-0">
                                    <p className="font-bold text-gray-800 truncate leading-tight">{item.nota}</p>
                                    <span className="text-[9px] text-gray-400">{formatearFechaLatam(item.fecha)}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <span className="font-black text-blue-700 tabular-nums">{mostrarValores ? `+$${Number(item.monto).toFixed(2)}` : '+$ ***.**'}</span>
                                    <button type="button" onClick={() => eliminar(item.id)} className="text-gray-400 hover:text-red-600 font-bold">✕</button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}