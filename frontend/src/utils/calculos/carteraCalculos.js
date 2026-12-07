import {
    calcularEstadoCapitalCuotaFija,
    calcularGananciasEnRango,
    normalizarFechaISO
} from '../calculos/finanzasCalculos';

export const FECHA_CORTE_HISTORICO = '2026-11-28';

export const obtenerFechaCierreEfectiva = (prestamo, cuotas = [], movimientos = []) => {
    const cierreDirecto = normalizarFechaISO(prestamo.fecha_cierre);
    if (cierreDirecto) return cierreDirecto;

    if (prestamo.tipo_prestamo === 'mensual_interes') {
        let maxFechaMov = '';
        movimientos.forEach(m => {
            if (m.prestamo_id === prestamo.id) {
                const f = normalizarFechaISO(m.fecha);
                if (f && f > maxFechaMov) maxFechaMov = f;
            }
        });
        return maxFechaMov;
    }

    let maxFechaPago = '';
    cuotas.forEach(c => {
        const f = normalizarFechaISO(c.fecha_pago_real || c.fecha_cobro);
        if (f && f > maxFechaPago) maxFechaPago = f;
    });
    return maxFechaPago;
};

export const enriquecerPrestamosCartera = (prestamos = [], pagosPorPrestamo = {}) => {
    return prestamos.map(p => {
        if (p.tipo_prestamo === 'mensual_interes') {
            const capitalOriginal = Math.max(0, Number(p.monto_total || p.monto_capital || 0));
            const capitalPorRecuperar = p.estado === 'activo'
                ? Math.max(0, Number(p.monto_capital || 0))
                : 0;
            const capitalRecuperado = Math.max(0, capitalOriginal - capitalPorRecuperar);
            const porcentajeProgreso = capitalOriginal > 0
                ? Math.min(100, Math.round((capitalRecuperado / capitalOriginal) * 100))
                : 0;

            return {
                ...p,
                resumenCartera: {
                    esInteresAbierto: true,
                    capitalOriginal,
                    capitalPorRecuperar,
                    capitalRecuperado,
                    montoACobrar: capitalOriginal,
                    dineroRecaudado: capitalRecuperado,
                    gananciaRealizada: 0,
                    capitalCubierto: capitalPorRecuperar <= 0,
                    porcentajeProgreso
                }
            };
        }

        const cuotasPrestamo = pagosPorPrestamo[p.id] || [];
        const estadoCap = calcularEstadoCapitalCuotaFija(p, cuotasPrestamo);
        const montoACobrar = Number(p.monto_total || 0);
        const capitalPorRecuperar = p.estado === 'activo' ? estadoCap.capitalEnCalle : 0;
        const porcentajeProgreso = montoACobrar > 0
            ? Math.min(100, Math.round((estadoCap.dineroRecaudado / montoACobrar) * 100))
            : 0;

        return {
            ...p,
            resumenCartera: {
                esInteresAbierto: false,
                capitalOriginal: estadoCap.capitalOriginal,
                capitalPorRecuperar,
                capitalRecuperado: estadoCap.capitalRecuperado,
                montoACobrar,
                dineroRecaudado: estadoCap.dineroRecaudado,
                gananciaRealizada: estadoCap.gananciaRealizada,
                capitalCubierto: estadoCap.capitalEnCalle <= 0,
                porcentajeProgreso
            }
        };
    });
};

export const calcularResumenCartera = ({
    prestamos = [],
    pagosPorPrestamo = {},
    movimientosLibreta = [],
    inyeccionesCapital = [],
    cierresManualesHoy = [],
    fechaDesde,
    fechaHasta
}) => {
    let capitalTotalActivoPropio = 0;
    let cajaDisponible = 0;

    const inicioControlCaja = inyeccionesCapital.length > 0
        ? inyeccionesCapital.reduce(
            (min, item) => (item.created_at && item.created_at < min ? item.created_at : min),
            inyeccionesCapital[0].created_at
        )
        : null;
    const inicioControlISO = normalizarFechaISO(inicioControlCaja);

    const prestamosNuevosDesdeControl = new Set();
    const clientesConNuevoPrestamoHoy = new Set();

    prestamos.forEach(p => {
        if (Boolean(p.es_capital_ajeno)) return;
        const fechaRegISO = normalizarFechaISO(p.fecha_registro);

        if (inicioControlISO && fechaRegISO && fechaRegISO >= inicioControlISO) {
            prestamosNuevosDesdeControl.add(p.id);
        }
        if (fechaRegISO === FECHA_CORTE_HISTORICO) {
            clientesConNuevoPrestamoHoy.add(p.cliente_id);
        }
    });

    prestamos.forEach(p => {
        if (Boolean(p.es_capital_ajeno)) return;

        const creadoDesdeControl = prestamosNuevosDesdeControl.has(p.id);

        if (p.tipo_prestamo === 'mensual_interes') {
            const capActual = Math.max(0, Number(p.monto_capital || 0));

            if (p.estado === 'activo') {
                capitalTotalActivoPropio += capActual;
                if (creadoDesdeControl) {
                    cajaDisponible -= capActual;
                }
            } else if (!creadoDesdeControl) {
                const fechaCierre = obtenerFechaCierreEfectiva(p, [], movimientosLibreta);
                if (
                    (fechaCierre && fechaCierre > FECHA_CORTE_HISTORICO) ||
                    cierresManualesHoy.includes(p.id)
                ) {
                    cajaDisponible += capActual;
                }
            }
        } else {
            const cuotasPrestamo = pagosPorPrestamo[p.id] || [];
            const estadoCap = calcularEstadoCapitalCuotaFija(p, cuotasPrestamo);

            if (p.estado === 'activo') {
                capitalTotalActivoPropio += estadoCap.capitalEnCalle;
            }

            if (creadoDesdeControl) {
                cajaDisponible += estadoCap.capitalRecuperado - estadoCap.capitalOriginal;
            } else if (p.estado === 'activo') {
                cajaDisponible += estadoCap.capitalRecuperado;
            } else {
                const fechaCierre = obtenerFechaCierreEfectiva(p, cuotasPrestamo);
                const esCierreConNuevoPrestamoHoy =
                    fechaCierre === FECHA_CORTE_HISTORICO &&
                    clientesConNuevoPrestamoHoy.has(p.cliente_id);

                if (
                    (fechaCierre && fechaCierre > FECHA_CORTE_HISTORICO) ||
                    esCierreConNuevoPrestamoHoy ||
                    cierresManualesHoy.includes(p.id)
                ) {
                    cajaDisponible += estadoCap.capitalRecuperado;
                }
            }
        }
    });

    movimientosLibreta.forEach(mov => {
        if (Boolean(mov.prestamos?.es_capital_ajeno)) return;
        if (mov.tipo !== 'abono_capital') return;
        if (prestamosNuevosDesdeControl.has(mov.prestamo_id)) return;

        const fechaMov = normalizarFechaISO(mov.fecha);
        if (fechaMov && fechaMov > FECHA_CORTE_HISTORICO) {
            cajaDisponible += Number(mov.monto || 0);
        }
    });

    const totalInyectado = inyeccionesCapital.reduce((sum, i) => sum + Number(i.monto || 0), 0);
    cajaDisponible += totalInyectado;

    const { totalGanancia } = calcularGananciasEnRango(
        prestamos,
        pagosPorPrestamo,
        movimientosLibreta,
        fechaDesde,
        fechaHasta
    );

    return {
        capitalTotalActivoPropio,
        cajaDisponible,
        totalInyectado,
        gananciaRango: totalGanancia
    };
};