export const normalizarFechaISO = (fecha) => {
    if (!fecha) return '';
    const str = String(fecha).trim();
    if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
        const [d, m, y] = str.slice(0, 10).split('/');
        return `${y}-${m}-${d}`;
    }
    if (str.includes('T')) {
        const dt = new Date(str);
        if (!isNaN(dt.getTime())) {
            const y = dt.getFullYear();
            const m = String(dt.getMonth() + 1).padStart(2, '0');
            const d = String(dt.getDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        }
    }
    return str.slice(0, 10);
};

export const formatearFechaLatam = (fecha) => {
    const iso = normalizarFechaISO(fecha);
    if (!iso || iso.length < 10) return fecha || '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
};

export const obtenerCapitalOriginal = (prestamo) => {
    if (prestamo?.tipo_prestamo === 'mensual_interes') {
        return Math.max(0, Number(prestamo?.monto_total || prestamo?.monto_capital || 0));
    }
    const montoTotal = Number(prestamo?.monto_total || 0);
    const interesOriginal = Math.max(0, Number(prestamo?.interes_total || 0));
    const capDb = Number(prestamo?.monto_capital || 0);
    return capDb > 0 ? capDb : Math.max(0, montoTotal - interesOriginal);
};

export function calcularEstadoCapitalCuotaFija(prestamo, cuotas = []) {
    const interesOriginal = Math.max(0, Number(prestamo?.interes_total || 0));
    const capitalOriginal = obtenerCapitalOriginal(prestamo);

    const cuotasPagadas = cuotas.filter(c => c.estado_cobro === 'pagado');
    const cuotasRenovadas = cuotas.filter(c => c.estado_cobro === 'renovado');

    const dineroRecaudadoEfectivo = cuotasPagadas.reduce(
        (sum, c) => sum + Number(c.monto_recibido || prestamo?.valor_cuota || 0),
        0
    );
    const montoCruceRenovacion = cuotasRenovadas.reduce(
        (sum, c) => sum + Number(c.monto_recibido || prestamo?.valor_cuota || 0),
        0
    );

    const totalLiquidado = dineroRecaudadoEfectivo + montoCruceRenovacion;
    const capitalRecuperado = Math.min(capitalOriginal, totalLiquidado);
    const capitalEnCalle = prestamo?.estado === 'activo'
        ? Math.max(0, capitalOriginal - totalLiquidado)
        : 0;
    const gananciaRealizada = Math.max(0, totalLiquidado - capitalOriginal);
    const gananciaPendiente = prestamo?.estado === 'activo'
        ? Math.max(0, interesOriginal - gananciaRealizada)
        : 0;

    return {
        capitalOriginal,
        interesOriginal,
        dineroRecaudado: dineroRecaudadoEfectivo,
        montoCruceRenovacion,
        totalLiquidado,
        capitalRecuperado,
        capitalEnCalle,
        gananciaRealizada,
        gananciaPendiente
    };
}

export function desglosarPagosCuotaFija(prestamo, cuotas = []) {
    const capitalOriginal = obtenerCapitalOriginal(prestamo);

    const fechaCuota = (c) => normalizarFechaISO(
        c.fecha_pago_real || (c.estado_cobro === 'renovado' ? prestamo?.fecha_cierre : '') || c.fecha_cobro
    );

    const liquidadasOrdenadas = cuotas
        .filter(c => c.estado_cobro === 'pagado' || c.estado_cobro === 'renovado')
        .sort((a, b) => {
            const fA = fechaCuota(a);
            const fB = fechaCuota(b);
            if (fA !== fB) return fA.localeCompare(fB);
            if (a.estado_cobro !== b.estado_cobro) return a.estado_cobro === 'pagado' ? -1 : 1;
            return normalizarFechaISO(a.fecha_cobro).localeCompare(normalizarFechaISO(b.fecha_cobro));
        });

    let acumulado = 0;

    return liquidadasOrdenadas.map(c => {
        const monto = Number(c.monto_recibido || prestamo?.valor_cuota || 0);
        const esRenovacion = c.estado_cobro === 'renovado';
        const fechaEfectiva = fechaCuota(c);
        const prevAcum = acumulado;
        acumulado += monto;

        const parteGanancia = Math.max(0, acumulado - Math.max(capitalOriginal, prevAcum));
        const parteCapital = Math.max(0, monto - parteGanancia);

        return {
            id: c.id,
            prestamoId: prestamo.id,
            fecha: fechaEfectiva,
            monto,
            parteCapital,
            parteGanancia,
            esRenovacion
        };
    });
}

export function calcularGananciasEnRango(prestamos = [], pagosPorPrestamo = {}, movimientosLibreta = [], fechaDesde, fechaHasta) {
    const desdeISO = normalizarFechaISO(fechaDesde);
    const hastaISO = normalizarFechaISO(fechaHasta);
    const transacciones = [];
    let totalGanancia = 0;

    prestamos.forEach(p => {
        if (Boolean(p.es_capital_ajeno)) return;
        if (p.tipo_prestamo === 'mensual_interes') return;

        const desglose = desglosarPagosCuotaFija(p, pagosPorPrestamo[p.id] || []);
        desglose.forEach(item => {
            if (item.parteGanancia > 0 && item.fecha && item.fecha >= desdeISO && item.fecha <= hastaISO) {
                totalGanancia += item.parteGanancia;
                transacciones.push({
                    fecha: item.fecha,
                    cliente: p.clientes?.nombre || 'Desconocido',
                    concepto: item.esRenovacion
                        ? 'Crédito Fijo (Ganancia liberada en renovación)'
                        : 'Cuota Fija (Excedente tras cubrir capital)',
                    monto: item.parteGanancia
                });
            }
        });
    });

    movimientosLibreta.forEach(mov => {
        if (Boolean(mov.prestamos?.es_capital_ajeno)) return;
        const fechaMov = normalizarFechaISO(mov.fecha);
        if (mov.tipo === 'pago_interes' && fechaMov && fechaMov >= desdeISO && fechaMov <= hastaISO) {
            const interes = Number(mov.monto || 0);
            totalGanancia += interes;
            transacciones.push({
                fecha: fechaMov,
                cliente: mov.prestamos?.clientes?.nombre || 'Desconocido',
                concepto: 'Pago de Interés (Libreta)',
                monto: interes
            });
        }
    });

    transacciones.sort((a, b) => a.fecha.localeCompare(b.fecha));
    return { totalGanancia, transacciones };
}