import supabase from '../../supabaseClient';
import { normalizarFechaISO, obtenerCapitalOriginal } from '../calculos/finanzasCalculos';

export const esPrestamoDiario = (prestamo) => {
    const f = (prestamo?.frecuencia || '').trim().toLowerCase();
    if (f === 'diario' || f === 'dias_1') return true;
    if (!f && prestamo?.tipo_prestamo === 'diario') return true;
    return false;
};

const convertirTimestampAFechaEcuador = (timestamp) => {
    if (!timestamp) return null;
    const str = String(timestamp).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

    const tieneZona = /(Z|[+-]\d{2}:?\d{2})$/i.test(str);
    if (!tieneZona) {
        return normalizarFechaISO(str);
    }

    const fechaObj = new Date(str);
    if (Number.isNaN(fechaObj.getTime())) {
        return normalizarFechaISO(str);
    }

    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Guayaquil',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(fechaObj);
};

const obtenerFechaDesembolsoPrestamo = (prestamo) => {
    const fechaInicio = normalizarFechaISO(prestamo?.fecha_inicio);
    const fechaRegistro = convertirTimestampAFechaEcuador(prestamo?.fecha_registro);

    if (fechaInicio && fechaRegistro) {
        return fechaInicio > fechaRegistro ? fechaRegistro : fechaInicio;
    }
    return fechaInicio || fechaRegistro || null;
};

const desglosarCuotaFijaCapitalPrimero = (prestamo, listaPagos = [], fechaRenovacionReal = null) => {
    const capitalOriginal = Math.max(0, Number(obtenerCapitalOriginal(prestamo) || 0));
    const fechaCierre = normalizarFechaISO(prestamo?.fecha_cierre);

    const ordenados = [...listaPagos].sort((a, b) => {
        if (a.estado_cobro !== b.estado_cobro) {
            return a.estado_cobro === 'pagado' ? -1 : 1;
        }
        const fa = normalizarFechaISO(a.fecha_pago_real || a.fecha_cobro) || '';
        const fb = normalizarFechaISO(b.fecha_pago_real || b.fecha_cobro) || '';
        if (fa !== fb) return fa.localeCompare(fb);
        return (a.fecha_cobro || '').localeCompare(b.fecha_cobro || '');
    });

    let capitalPorRecuperar = capitalOriginal;

    return ordenados.map(pago => {
        const esRenovacion = pago.estado_cobro === 'renovado';
        const monto = Math.max(0, Number(pago.monto_recibido ?? prestamo?.valor_cuota ?? 0));

        const fechaEfectiva = esRenovacion
            ? (fechaRenovacionReal || normalizarFechaISO(pago.fecha_pago_real) || fechaCierre || normalizarFechaISO(pago.fecha_cobro))
            : normalizarFechaISO(pago.fecha_pago_real || pago.fecha_cobro);

        const parteCapital = Number(Math.min(monto, capitalPorRecuperar).toFixed(2));
        const parteGanancia = Number(Math.max(0, monto - parteCapital).toFixed(2));
        capitalPorRecuperar = Number(Math.max(0, capitalPorRecuperar - parteCapital).toFixed(2));

        return {
            ...pago,
            fecha: fechaEfectiva,
            esRenovacion,
            monto,
            parteCapital,
            parteGanancia
        };
    });
};

async function fetchAllRows(buildQuery) {
    const pageSize = 1000;
    let from = 0;
    let allData = [];

    while (true) {
        const { data, error } = await buildQuery()
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);
        if (error || !data) break;
        allData = allData.concat(data);
        if (data.length < pageSize) break;
        from += pageSize;
    }

    return allData;
}

export async function obtenerCuadreConsolidadoPorFecha(prestamistaId, fechaSeleccionada) {
    const [prestamos, pagosLiquidados, todosMovimientosLibreta] = await Promise.all([
        fetchAllRows(() =>
            supabase
                .from('prestamos')
                .select(`
                    id, monto_capital, monto_total, interes_total, valor_cuota,
                    frecuencia, tipo_prestamo, estado, fecha_inicio, fecha_cierre, fecha_registro,
                    cobrador, es_capital_ajeno,
                    clientes ( id, nombre )
                `)
                .eq('prestamista_id', prestamistaId)
        ),
        fetchAllRows(() =>
            supabase
                .from('historial_pagos')
                .select(`
                    id, prestamo_id, fecha_cobro, fecha_pago_real, monto_recibido, estado_cobro,
                    prestamos!inner ( prestamista_id )
                `)
                .eq('prestamos.prestamista_id', prestamistaId)
                .in('estado_cobro', ['pagado', 'renovado'])
        ),
        fetchAllRows(() =>
            supabase
                .from('movimientos_mensuales')
                .select(`
                    id, prestamo_id, fecha, tipo, monto, notas,
                    prestamos!inner ( prestamista_id, frecuencia, cobrador, es_capital_ajeno, clientes ( id, nombre ) )
                `)
                .eq('prestamos.prestamista_id', prestamistaId)
                .in('tipo', ['pago_interes', 'abono_capital'])
        )
    ]);

    const movimientosDia = todosMovimientosLibreta.filter(
        m => normalizarFechaISO(m.fecha) === fechaSeleccionada
    );
    const abonosLibreta = todosMovimientosLibreta.filter(
        m => m.tipo === 'abono_capital'
    );

    const mapaPrestamos = {};
    const prestamosPorCliente = {};

    prestamos.forEach(p => {
        mapaPrestamos[p.id] = p;
        const cid = p.clientes?.id;
        if (cid) {
            if (!prestamosPorCliente[cid]) prestamosPorCliente[cid] = [];
            prestamosPorCliente[cid].push(p);
        }
    });

    const resolverFechaRealRenovacion = (prestamoRenovado) => {
        const cid = prestamoRenovado.clientes?.id;
        const fechaCierre = normalizarFechaISO(prestamoRenovado.fecha_cierre);
        const otrosPrestamosCliente = (cid ? prestamosPorCliente[cid] : []) || [];

        if (fechaCierre) {
            const nuevoVinculado = otrosPrestamosCliente.find(
                otro => otro.id !== prestamoRenovado.id && normalizarFechaISO(otro.fecha_inicio) === fechaCierre
            );
            if (nuevoVinculado) {
                return obtenerFechaDesembolsoPrestamo(nuevoVinculado) || fechaCierre;
            }
            return fechaCierre;
        }

        const desembolsoHoy = otrosPrestamosCliente.find(
            otro => otro.id !== prestamoRenovado.id && obtenerFechaDesembolsoPrestamo(otro) === fechaSeleccionada
        );
        if (desembolsoHoy) return fechaSeleccionada;

        return null;
    };

    const pagosPorPrestamo = {};
    pagosLiquidados.forEach(pago => {
        if (!pagosPorPrestamo[pago.prestamo_id]) pagosPorPrestamo[pago.prestamo_id] = [];
        pagosPorPrestamo[pago.prestamo_id].push(pago);
    });

    const abonosPorPrestamo = {};
    abonosLibreta.forEach(ab => {
        if (!abonosPorPrestamo[ab.prestamo_id]) abonosPorPrestamo[ab.prestamo_id] = [];
        abonosPorPrestamo[ab.prestamo_id].push(ab);
    });

    const movimientos = [];
    const descuentoRenovacionPorCliente = {};

    // 1. Préstamos de cuota fija (Diarios y Periódicos de cuota fija)
    Object.entries(pagosPorPrestamo).forEach(([prestamoId, listaPagos]) => {
        const prestamo = mapaPrestamos[prestamoId];
        if (!prestamo || prestamo.tipo_prestamo === 'mensual_interes') return;

        const esAjeno = Boolean(prestamo.es_capital_ajeno);
        const diario = esPrestamoDiario(prestamo);
        const clienteId = prestamo.clientes?.id;
        const fechaRenovacionReal = prestamo.estado === 'renovado'
            ? resolverFechaRealRenovacion(prestamo)
            : null;

        const desglose = desglosarCuotaFijaCapitalPrimero(
            prestamo,
            listaPagos,
            fechaRenovacionReal
        );

        const cobrosHoy = desglose.filter(
            d => !d.esRenovacion && d.fecha === fechaSeleccionada
        );

        if (cobrosHoy.length > 0) {
            const montoCobrado = Number(
                cobrosHoy.reduce((sum, d) => sum + Number(d.monto || 0), 0).toFixed(2)
            );

            const cajaHoy = esAjeno
                ? montoCobrado
                : Number(cobrosHoy.reduce((sum, d) => sum + Number(d.parteCapital || 0), 0).toFixed(2));

            const gananciaHoy = esAjeno
                ? 0
                : Number(cobrosHoy.reduce((sum, d) => sum + Number(d.parteGanancia || 0), 0).toFixed(2));

            if (montoCobrado > 0) {
                movimientos.push({
                    id: `cobro_${prestamo.id}_${fechaSeleccionada}`,
                    prestamoId: prestamo.id,
                    clienteNombre: prestamo.clientes?.nombre || 'Cliente',
                    categoria: diario ? 'diario' : 'periodico',
                    subtipo: cobrosHoy.length > 1 ? `${cobrosHoy.length} cuotas cobradas` : 'Cuota cobrada',
                    esRenovacion: false,
                    esSalida: false,
                    cobrador: prestamo.cobrador || 'principal',
                    esAjeno,
                    cobrado: montoCobrado,
                    caja: cajaHoy,
                    salidaCaja: 0,
                    ajeno: esAjeno ? montoCobrado : 0,
                    gananciaCobros: gananciaHoy,
                    gananciaRenovacion: 0,
                    ganancia: gananciaHoy
                });
            }
        }

        if (prestamo.estado === 'renovado' && fechaRenovacionReal === fechaSeleccionada) {
            const renovacionesHoy = desglose.filter(d => d.esRenovacion);

            if (renovacionesHoy.length > 0) {
                const saldoCuotasPendientes = Number(
                    renovacionesHoy.reduce((sum, d) => sum + Number(d.monto || 0), 0).toFixed(2)
                );

                if (clienteId && saldoCuotasPendientes > 0) {
                    descuentoRenovacionPorCliente[clienteId] = Number(
                        ((descuentoRenovacionPorCliente[clienteId] || 0) + saldoCuotasPendientes).toFixed(2)
                    );
                }

                if (!esAjeno) {
                    const gananciaLiberada = Number(
                        renovacionesHoy.reduce((sum, d) => sum + Number(d.parteGanancia || 0), 0).toFixed(2)
                    );

                    if (gananciaLiberada > 0) {
                        movimientos.push({
                            id: `renov_${prestamo.id}_${fechaSeleccionada}`,
                            prestamoId: prestamo.id,
                            clienteNombre: prestamo.clientes?.nombre || 'Cliente',
                            categoria: diario ? 'diario' : 'periodico',
                            subtipo: `Renovación (${renovacionesHoy.length} cuota(s) pend. descontadas)`,
                            esRenovacion: true,
                            esSalida: false,
                            cobrador: prestamo.cobrador || 'principal',
                            esAjeno: false,
                            cobrado: 0,
                            caja: 0,
                            salidaCaja: 0,
                            ajeno: 0,
                            gananciaCobros: 0,
                            gananciaRenovacion: gananciaLiberada,
                            ganancia: gananciaLiberada
                        });
                    }
                }
            }
        }
    });

    // 2. Periódicos de interés abierto (movimientos_mensuales)
    movimientosDia.forEach(mov => {
        // Ignoramos liquidaciones virtuales de renovación antiguas para no duplicar efectivo en cobros
        if ((mov.notas || '').toLowerCase().includes('liquidación de capital por renovación')) return;

        const monto = Number(Number(mov.monto || 0).toFixed(2));
        if (monto <= 0) return;

        const p = mov.prestamos || mapaPrestamos[mov.prestamo_id] || {};
        const esAjeno = Boolean(p.es_capital_ajeno);
        const esInteres = mov.tipo === 'pago_interes';
        const ganancia = esInteres && !esAjeno ? monto : 0;

        movimientos.push({
            id: `mov_${mov.id}`,
            prestamoId: mov.prestamo_id,
            clienteNombre: p.clientes?.nombre || 'Cliente',
            categoria: 'periodico',
            subtipo: esInteres ? 'Pago de interés' : 'Abono a capital',
            esRenovacion: false,
            esSalida: false,
            cobrador: p.cobrador || 'principal',
            esAjeno,
            cobrado: monto,
            caja: esInteres ? (esAjeno ? monto : 0) : monto,
            salidaCaja: 0,
            ajeno: esAjeno ? monto : 0,
            gananciaCobros: ganancia,
            gananciaRenovacion: 0,
            ganancia
        });
    });

    // 2b. Préstamo mensual_interes renovado hoy con saldo de capital pendiente (cruce de renovación)
    prestamos.forEach(p => {
        if (p.tipo_prestamo !== 'mensual_interes' || p.estado !== 'renovado') return;
        const fechaRenovReal = resolverFechaRealRenovacion(p);
        if (fechaRenovReal !== fechaSeleccionada) return;

        const clienteId = p.clientes?.id;
        if (!clienteId) return;

        const abonos = (abonosPorPrestamo[p.id] || []).filter(
            a => !(a.notas || '').toLowerCase().includes('liquidación de capital por renovación')
        );

        const abonosPrevios = abonos
            .filter(a => {
                const fa = normalizarFechaISO(a.fecha);
                return fa && fa <= fechaSeleccionada;
            })
            .reduce((sum, a) => sum + Number(a.monto || 0), 0);

        const capitalOriginal = Number(obtenerCapitalOriginal(p).toFixed(2));
        const capitalPendiente = Number(Math.max(0, capitalOriginal - abonosPrevios).toFixed(2));

        if (capitalPendiente > 0) {
            descuentoRenovacionPorCliente[clienteId] = Number(
                ((descuentoRenovacionPorCliente[clienteId] || 0) + capitalPendiente).toFixed(2)
            );

            movimientos.push({
                id: `renov_per_${p.id}_${fechaSeleccionada}`,
                prestamoId: p.id,
                clienteNombre: p.clientes?.nombre || 'Cliente',
                categoria: 'periodico',
                subtipo: abonosPrevios > 0
                    ? `Renovación periódica ($${capitalOriginal.toFixed(2)} - $${abonosPrevios.toFixed(2)} abonado = $${capitalPendiente.toFixed(2)} descontado)`
                    : `Renovación periódica ($${capitalPendiente.toFixed(2)} capital pend. descontado)`,
                esRenovacion: true,
                esSalida: false,
                cobrador: p.cobrador || 'principal',
                esAjeno: Boolean(p.es_capital_ajeno),
                cobrado: 0,
                caja: 0,
                salidaCaja: 0,
                ajeno: 0,
                gananciaCobros: 0,
                gananciaRenovacion: 0,
                ganancia: 0,
                montoDescontadoCruce: capitalPendiente
            });
        }
    });

    // 3. Salidas de Caja: préstamos entregados en fechaSeleccionada
    const descuentoPendienteCliente = { ...descuentoRenovacionPorCliente };

    prestamos.forEach(p => {
        if (obtenerFechaDesembolsoPrestamo(p) !== fechaSeleccionada) return;

        const capitalNominal = Number(obtenerCapitalOriginal(p).toFixed(2));
        if (capitalNominal <= 0) return;

        const clienteId = p.clientes?.id;
        const descuentoDisponible = clienteId ? (descuentoPendienteCliente[clienteId] || 0) : 0;
        const descuentoAplicado = Number(Math.min(capitalNominal, descuentoDisponible).toFixed(2));

        if (clienteId && descuentoAplicado > 0) {
            descuentoPendienteCliente[clienteId] = Number(
                Math.max(0, descuentoDisponible - descuentoAplicado).toFixed(2)
            );
        }

        const efectivoEntregado = Number(Math.max(0, capitalNominal - descuentoAplicado).toFixed(2));
        const esAjeno = Boolean(p.es_capital_ajeno);
        const diario = esPrestamoDiario(p);

        movimientos.push({
            id: `salida_${p.id}`,
            prestamoId: p.id,
            clienteNombre: p.clientes?.nombre || 'Cliente',
            categoria: diario ? 'diario' : 'periodico',
            subtipo: descuentoAplicado > 0
                ? `Préstamo renovado ($${capitalNominal.toFixed(2)} - $${descuentoAplicado.toFixed(2)} pend.)`
                : 'Préstamo entregado',
            esRenovacion: false,
            esSalida: true,
            cobrador: p.cobrador || 'principal',
            esAjeno,
            cobrado: 0,
            caja: 0,
            salidaCaja: efectivoEntregado,
            capitalNominalSalida: capitalNominal,
            descuentoRenovacionSalida: descuentoAplicado,
            ajeno: esAjeno ? efectivoEntregado : 0,
            gananciaCobros: 0,
            gananciaRenovacion: 0,
            ganancia: 0
        });
    });

    return movimientos;
}

export function resumirMovimientosCuadre(movimientos = []) {
    const res = {
        cobrado: 0,
        caja: 0,
        cajaPropia: 0,
        ajeno: 0,
        salidaCaja: 0,
        salidaPropia: 0,
        salidaAjena: 0,
        balanceCaja: 0,
        gananciaCobros: 0,
        gananciaRenovacion: 0,
        gananciaTotal: 0,
        cantidadCobros: 0,
        cantidadSalidas: 0,
        cantidadRenovaciones: 0
    };

    movimientos.forEach(m => {
        if (m.esSalida) {
            res.salidaCaja += m.salidaCaja;
            if (m.esAjeno) res.salidaAjena += m.salidaCaja;
            else res.salidaPropia += m.salidaCaja;
            res.cantidadSalidas += 1;
            return;
        }

        res.cobrado += m.cobrado;
        res.caja += m.caja;
        res.ajeno += m.ajeno;
        res.gananciaCobros += m.gananciaCobros;
        res.gananciaRenovacion += m.gananciaRenovacion;
        res.gananciaTotal += m.ganancia;

        if (m.esRenovacion) {
            res.cantidadRenovaciones += 1;
        } else {
            res.cantidadCobros += 1;
        }
    });

    res.cobrado = Number(res.cobrado.toFixed(2));
    res.caja = Number(res.caja.toFixed(2));
    res.ajeno = Number(res.ajeno.toFixed(2));
    res.cajaPropia = Number(Math.max(0, res.caja - res.ajeno).toFixed(2));
    res.salidaCaja = Number(res.salidaCaja.toFixed(2));
    res.salidaPropia = Number(res.salidaPropia.toFixed(2));
    res.salidaAjena = Number(res.salidaAjena.toFixed(2));
    res.balanceCaja = Number((res.caja - res.salidaCaja).toFixed(2));
    res.gananciaCobros = Number(res.gananciaCobros.toFixed(2));
    res.gananciaRenovacion = Number(res.gananciaRenovacion.toFixed(2));
    res.gananciaTotal = Number(res.gananciaTotal.toFixed(2));

    return res;
}