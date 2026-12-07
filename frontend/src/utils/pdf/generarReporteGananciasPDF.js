import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import supabase from '../../supabaseClient';
import { calcularGananciasEnRango, formatearFechaLatam } from '../calculos/finanzasCalculos';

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

export const generarReporteGananciasPDF = async (fechaDesde, fechaHasta, prestamistaId = null) => {
    const [todosPrestamosPropios, pagosFijos, movimientos] = await Promise.all([
        fetchAllRows(() => {
            let q = supabase
                .from('prestamos')
                .select('id, monto_capital, monto_total, interes_total, valor_cuota, fecha_cierre, tipo_prestamo, es_capital_ajeno, clientes(nombre)')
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
                .select('fecha, tipo, monto, prestamos!inner(prestamista_id, es_capital_ajeno, clientes(nombre))')
                .eq('tipo', 'pago_interes')
                .not('prestamos.es_capital_ajeno', 'is', true)
                .gte('fecha', fechaDesde)
                .lte('fecha', fechaHasta);
            if (prestamistaId) q = q.eq('prestamos.prestamista_id', prestamistaId);
            return q;
        })
    ]);

    const prestamosFijos = todosPrestamosPropios.filter(p => p.tipo_prestamo !== 'mensual_interes');

    const pagosPorPrestamo = {};
    pagosFijos.forEach(p => {
        if (!pagosPorPrestamo[p.prestamo_id]) pagosPorPrestamo[p.prestamo_id] = [];
        pagosPorPrestamo[p.prestamo_id].push(p);
    });

    const { totalGanancia, transacciones } = calcularGananciasEnRango(
        prestamosFijos,
        pagosPorPrestamo,
        movimientos,
        fechaDesde,
        fechaHasta
    );

    if (transacciones.length === 0) {
        alert("No hay ganancias liberadas en este rango de fechas.");
        return;
    }

    const desdeFmt = formatearFechaLatam(fechaDesde);
    const hastaFmt = formatearFechaLatam(fechaHasta);

    const doc = new jsPDF();
    doc.setFontSize(22);
    doc.setTextColor(245, 158, 11);
    doc.text("ANUBIS", 14, 20);

    doc.setFontSize(12);
    doc.setTextColor(50, 50, 50);
    doc.text("Reporte de Ganancias (Interés Realizado)", 14, 28);
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(`Desde: ${desdeFmt}   Hasta: ${hastaFmt}`, 14, 34);

    doc.setFillColor(254, 252, 232);
    doc.rect(14, 40, 182, 16, 'F');
    doc.setFontSize(12);
    doc.setTextColor(217, 119, 6);
    doc.text(`Utilidad Neta del Periodo: $${totalGanancia.toFixed(2)}`, 18, 50);

    const tableColumn = ["#", "Fecha", "Cliente", "Concepto (Origen de Ganancia)", "Interés ($)"];
    const tableRows = transacciones.map((t, index) => [
        index + 1,
        formatearFechaLatam(t.fecha),
        t.cliente,
        t.concepto,
        `$${t.monto.toFixed(2)}`
    ]);

    tableRows.push([
        '',
        '',
        'TOTAL UTILIDAD NETA',
        `${transacciones.length} movimiento(s)`,
        `$${totalGanancia.toFixed(2)}`
    ]);

    autoTable(doc, {
        startY: 62,
        head: [tableColumn],
        body: tableRows,
        theme: 'grid',
        headStyles: { fillColor: [217, 119, 6], textColor: [255, 255, 255], fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 3 },
        alternateRowStyles: { fillColor: [250, 250, 250] },
        columnStyles: {
            0: { cellWidth: 10 },
            1: { cellWidth: 25 },
            2: { cellWidth: 58 },
            3: { cellWidth: 62 },
            4: { cellWidth: 27, fontStyle: 'bold', halign: 'right', textColor: [22, 163, 74] }
        },
        didParseCell: (data) => {
            if (data.section === 'body' && data.row.index === tableRows.length - 1) {
                data.cell.styles.fillColor = [254, 252, 232];
                data.cell.styles.fontStyle = 'bold';
            }
        }
    });

    agregarPaginacion(doc);
    doc.save(`Anubis_Ganancias_${fechaDesde}_a_${fechaHasta}.pdf`);
};