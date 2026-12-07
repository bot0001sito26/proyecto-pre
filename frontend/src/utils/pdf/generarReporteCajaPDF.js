import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import supabase from '../../supabaseClient';
import {
    desglosarPagosCuotaFija,
    obtenerCapitalOriginal,
    normalizarFechaISO,
    formatearFechaLatam
} from '../calculos/finanzasCalculos';

const agregarPaginacion = (doc) => {
    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(`Página ${i} de ${pageCount}`, pageWidth - 14, pageHeight - 10, { align: 'right' });
    }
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

export const generarReporteCajaPDF = async (fechaDesde, fechaHasta, prestamistaId = null) => {
    const desdeISO = normalizarFechaISO(fechaDesde);
    const hastaISO = normalizarFechaISO(fechaHasta);

    const [prestamosPropios, pagosFijos, movimientosLibreta, inyecciones] = await Promise.all([
        fetchAllRows(() => {
            let q = supabase
                .from('prestamos')
                .select('id, tipo_prestamo, estado, monto_capital, monto_total, interes_total, valor_cuota, fecha_inicio, fecha_cierre, es_capital_ajeno, clientes(nombre)')
                .not('es_capital_ajeno', 'is', true);
            if (prestamistaId) q = q.eq('prestamista_id', prestamistaId);
            return q;
        }),
        fetchAllRows(() => {
            let q = supabase
                .from('historial_pagos')
                .select('id, prestamo_id, fecha_cobro, fecha_pago_real, monto_recibido, estado_cobro, prestamos!inner(prestamista_id, es_capital_ajeno)')
                .in('estado_cobro', ['pagado', 'renovado'])
                .not('prestamos.es_capital_ajeno', 'is', true);
            if (prestamistaId) q = q.eq('prestamos.prestamista_id', prestamistaId);
            return q;
        }),
        fetchAllRows(() => {
            let q = supabase
                .from('movimientos_mensuales')
                .select('prestamo_id, fecha, tipo, monto, notas, prestamos!inner(prestamista_id, es_capital_ajeno, clientes(nombre))')
                .in('tipo', ['pago_interes', 'abono_capital'])
                .not('prestamos.es_capital_ajeno', 'is', true);
            if (prestamistaId) q = q.eq('prestamos.prestamista_id', prestamistaId);
            return q;
        }),
        fetchAllRows(() => {
            let q = supabase
                .from('inyecciones_caja')
                .select('fecha, monto, nota');
            if (prestamistaId) q = q.eq('prestamista_id', prestamistaId);
            return q;
        })
    ]);

    const movimientos = [];
    let totalCapitalRecuperado = 0;
    let totalInteresCobrado = 0;
    let totalInyectado = 0;
    let totalCruceRenovacion = 0;
    let totalSalidasPrestamos = 0;

    const pagosPorPrestamo = {};
    pagosFijos.forEach(p => {
        if (!pagosPorPrestamo[p.prestamo_id]) pagosPorPrestamo[p.prestamo_id] = [];
        pagosPorPrestamo[p.prestamo_id].push(p);
    });

    const abonosLibretaPorPrestamo = {};
    movimientosLibreta.forEach(m => {
        if (m.tipo !== 'abono_capital') return;
        if ((m.notas || '').toLowerCase().includes('liquidación de capital por renovación')) return;
        if (!abonosLibretaPorPrestamo[m.prestamo_id]) abonosLibretaPorPrestamo[m.prestamo_id] = [];
        abonosLibretaPorPrestamo[m.prestamo_id].push(m);
    });

    prestamosPropios.forEach(prestamo => {
        const clienteNombre = prestamo.clientes?.nombre || 'Desconocido';

        // 1. Entradas por cuotas (solo créditos de cuota fija)
        if (prestamo.tipo_prestamo !== 'mensual_interes') {
            const desglose = desglosarPagosCuotaFija(prestamo, pagosPorPrestamo[prestamo.id] || []);
            desglose.forEach(item => {
                const fechaItem = normalizarFechaISO(item.fecha);
                if (fechaItem && fechaItem >= desdeISO && fechaItem <= hastaISO) {
                    if (item.esRenovacion) {
                        totalCruceRenovacion += item.monto;
                        movimientos.push({
                            fecha: fechaItem,
                            orden: 1,
                            cliente: clienteNombre,
                            detalle: 'Cruce por Renovación',
                            esSalida: false,
                            monto: item.monto
                        });
                    } else {
                        totalCapitalRecuperado += item.parteCapital;
                        totalInteresCobrado += item.parteGanancia;

                        let etiquetaTipo = 'Cuota (Capital)';
                        if (item.parteCapital > 0 && item.parteGanancia > 0) etiquetaTipo = 'Cuota (Cap. + Int.)';
                        else if (item.parteGanancia > 0) etiquetaTipo = 'Cuota (Ganancia)';

                        movimientos.push({
                            fecha: fechaItem,
                            orden: 1,
                            cliente: clienteNombre,
                            detalle: etiquetaTipo,
                            esSalida: false,
                            monto: item.monto
                        });
                    }
                }
            });
        } else if (prestamo.estado === 'renovado') {
            // Cruce por renovación en periódicos de interés abierto
            const fechaCierreISO = normalizarFechaISO(prestamo.fecha_cierre);
            if (fechaCierreISO && fechaCierreISO >= desdeISO && fechaCierreISO <= hastaISO) {
                const capitalOriginal = obtenerCapitalOriginal(prestamo);
                const abonosPrevios = (abonosLibretaPorPrestamo[prestamo.id] || [])
                    .filter(a => {
                        const fa = normalizarFechaISO(a.fecha);
                        return fa && fa <= fechaCierreISO;
                    })
                    .reduce((sum, a) => sum + Number(a.monto || 0), 0);

                const capitalCruzado = Math.max(0, Number((capitalOriginal - abonosPrevios).toFixed(2)));
                if (capitalCruzado > 0) {
                    totalCruceRenovacion += capitalCruzado;
                    movimientos.push({
                        fecha: fechaCierreISO,
                        orden: 1,
                        cliente: clienteNombre,
                        detalle: 'Cruce por Renovación (Per.)',
                        esSalida: false,
                        monto: capitalCruzado
                    });
                }
            }
        }

        // 2. Salidas por entrega de préstamos nuevos / renovados en el rango
        const fechaEntrega = normalizarFechaISO(prestamo.fecha_inicio);
        if (fechaEntrega && fechaEntrega >= desdeISO && fechaEntrega <= hastaISO) {
            const capitalEntregado = obtenerCapitalOriginal(prestamo);
            if (capitalEntregado > 0) {
                totalSalidasPrestamos += capitalEntregado;
                movimientos.push({
                    fecha: fechaEntrega,
                    orden: 2,
                    cliente: clienteNombre,
                    detalle: 'Préstamo Entregado',
                    esSalida: true,
                    monto: capitalEntregado
                });
            }
        }
    });

    // 3. Entradas de libreta (intereses y abonos a capital en efectivo)
    movimientosLibreta.forEach(m => {
        if ((m.notas || '').toLowerCase().includes('liquidación de capital por renovación')) return;
        const fechaMov = normalizarFechaISO(m.fecha);
        if (fechaMov && fechaMov >= desdeISO && fechaMov <= hastaISO) {
            const monto = Number(m.monto || 0);
            const esInteres = m.tipo === 'pago_interes';
            if (esInteres) totalInteresCobrado += monto;
            else totalCapitalRecuperado += monto;

            movimientos.push({
                fecha: fechaMov,
                orden: 1,
                cliente: m.prestamos?.clientes?.nombre || 'Desconocido',
                detalle: esInteres ? 'Pago de Interés' : 'Abono a Capital',
                esSalida: false,
                monto
            });
        }
    });

    // 4. Inyecciones de capital propio
    inyecciones.forEach(iny => {
        const fechaIny = normalizarFechaISO(iny.fecha);
        if (fechaIny && fechaIny >= desdeISO && fechaIny <= hastaISO) {
            const monto = Number(iny.monto || 0);
            totalInyectado += monto;
            movimientos.push({
                fecha: fechaIny,
                orden: 0,
                cliente: iny.nota || 'Aporte propio',
                detalle: 'Inyección de Capital',
                esSalida: false,
                monto
            });
        }
    });

    if (movimientos.length === 0) {
        alert("No hay movimientos de caja propios registrados en este rango de fechas.");
        return;
    }

    movimientos.sort((a, b) => {
        const cmpFecha = a.fecha.localeCompare(b.fecha);
        return cmpFecha !== 0 ? cmpFecha : a.orden - b.orden;
    });

    const totalEntradasEfectivo = totalCapitalRecuperado + totalInteresCobrado + totalInyectado;
    const totalEntradasConCruce = totalEntradasEfectivo + totalCruceRenovacion;
    const flujoNeto = totalEntradasConCruce - totalSalidasPrestamos;

    const desdeFmt = formatearFechaLatam(desdeISO);
    const hastaFmt = formatearFechaLatam(hastaISO);

    const doc = new jsPDF();
    doc.setFontSize(22);
    doc.setTextColor(245, 158, 11);
    doc.text("ANUBIS", 14, 20);

    doc.setFontSize(12);
    doc.setTextColor(50, 50, 50);
    doc.text("Cuadre de Caja (Entradas y Salidas - Dinero Propio)", 14, 28);
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(`Desde: ${desdeFmt}   Hasta: ${hastaFmt}`, 14, 34);

    // Bloque resumen
    doc.setFillColor(249, 250, 251);
    doc.rect(14, 40, 182, 26, 'F');

    doc.setFontSize(9.5);
    doc.setTextColor(22, 163, 74);
    doc.text(`Entradas (+): $${totalEntradasConCruce.toFixed(2)}`, 18, 47);

    doc.setTextColor(220, 38, 38);
    doc.text(`Salidas (-): $${totalSalidasPrestamos.toFixed(2)}`, 82, 47);

    doc.setFontSize(10.5);
    doc.setTextColor(flujoNeto >= 0 ? 22 : 220, flujoNeto >= 0 ? 163 : 38, flujoNeto >= 0 ? 74 : 38);
    const signoNeto = flujoNeto >= 0 ? '+' : '-';
    doc.text(`Flujo Neto: ${signoNeto}$${Math.abs(flujoNeto).toFixed(2)}`, 142, 47);

    doc.setFontSize(8.5);
    doc.setTextColor(100, 100, 100);
    const resumenDetalle = totalCruceRenovacion > 0
        ? `Cap. Recup.: $${totalCapitalRecuperado.toFixed(2)}  |  Interés: $${totalInteresCobrado.toFixed(2)}  |  Inyec.: $${totalInyectado.toFixed(2)}  |  Cruce Renov.: $${totalCruceRenovacion.toFixed(2)}`
        : `Cap. Recuperado: $${totalCapitalRecuperado.toFixed(2)}  |  Interés Cobrado: $${totalInteresCobrado.toFixed(2)}  |  Inyecciones: $${totalInyectado.toFixed(2)}`;
    doc.text(resumenDetalle, 18, 58);

    const tableColumn = ["#", "Fecha", "Cliente / Concepto", "Movimiento", "Monto ($)"];
    const tableRows = movimientos.map((m, index) => [
        index + 1,
        formatearFechaLatam(m.fecha),
        m.cliente,
        m.detalle,
        `${m.esSalida ? '-' : '+'}$${m.monto.toFixed(2)}`
    ]);

    autoTable(doc, {
        startY: 72,
        head: [tableColumn],
        body: tableRows,
        theme: 'grid',
        headStyles: { fillColor: [245, 158, 11], textColor: [255, 255, 255], fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 3 },
        alternateRowStyles: { fillColor: [250, 250, 250] },
        columnStyles: {
            0: { cellWidth: 12 },
            1: { cellWidth: 25 },
            2: { cellWidth: 64 },
            3: { cellWidth: 46 },
            4: { cellWidth: 25, fontStyle: 'bold', halign: 'right' }
        },
        didParseCell: function (data) {
            if (data.section === 'body') {
                const detalle = data.row.raw[3];
                if (data.column.index === 3 || data.column.index === 4) {
                    if (detalle === 'Préstamo Entregado') {
                        data.cell.styles.textColor = [220, 38, 38];
                    } else if (detalle.startsWith('Cruce por Renovación')) {
                        data.cell.styles.textColor = [217, 119, 6];
                    } else if (detalle.includes('Ganancia') || detalle === 'Pago de Interés') {
                        data.cell.styles.textColor = [22, 163, 74];
                    } else {
                        data.cell.styles.textColor = [37, 99, 235];
                    }
                }
            }
        }
    });

    agregarPaginacion(doc);
    doc.save(`Anubis_Cuadre_Caja_${desdeISO}_a_${hastaISO}.pdf`);
};