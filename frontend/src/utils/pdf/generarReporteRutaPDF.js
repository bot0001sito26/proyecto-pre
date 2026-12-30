import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatearFechaLatam } from '../calculos/finanzasCalculos';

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

const etiquetaModalidadCorta = (prestamo) => {
    if (prestamo.tipo_prestamo === 'mensual_interes') return 'Mensual';
    const f = (prestamo.frecuencia || '').toLowerCase();
    if (f === 'diario' || f === 'dias_1') return 'Diario';
    if (f === 'semanal' || f === 'dias_7') return 'Sem (7d)';
    if (f === 'quincenal' || f === 'dias_15') return 'Quinc';
    if (f === 'mensual') return 'Mensual';
    if (f.startsWith('dias_')) return `${f.split('_')[1]} días`;
    return prestamo.frecuencia ? prestamo.frecuencia.charAt(0).toUpperCase() + prestamo.frecuencia.slice(1, 5) : 'Diario';
};

export const generarReporteRutaPDF = (pagos, fecha, totalEsperado, totalCobrado, resumenExtra = {}) => {
    if (!pagos || pagos.length === 0) {
        alert("No hay datos para exportar.");
        return;
    }
    const totalAjenoCobrado = Number(resumenExtra.totalAjenoCobrado || 0);
    const totalGananciaAjena = Number(resumenExtra.totalGananciaAjena || 0);

    const doc = new jsPDF();
    doc.setFontSize(22);
    doc.setTextColor(245, 158, 11);
    doc.text("ANUBIS", 14, 20);
    doc.setFontSize(12);
    doc.setTextColor(100, 100, 100);
    doc.text(`Reporte de Ruta - Fecha: ${formatearFechaLatam(fecha)}`, 14, 28);

    const tableColumn = ["#", "Cliente", "Teléfono", "Mod.", "Cuota", "Cant.", "Total", "Estado", "Motivo"];
    const tableRows = [];

    pagos.forEach((p, index) => {
        let estadoTexto = 'Pendiente';
        if (p.estado_cobro === 'pagado') estadoTexto = 'Pagado';
        else if (p.estado_cobro === 'no_pago') estadoTexto = 'Atrasado';
        else if (p.estado_cobro === 'al_dia') estadoTexto = 'Al Día';

        const modalidadTexto = etiquetaModalidadCorta(p.prestamos);

        const valorCuotaNum = Number(p.prestamos.valor_cuota || 0);
        const montoRecibidoNum = estadoTexto === 'Pagado' ? Number(p.monto_recibido || valorCuotaNum) : 0;

        const cuotaBase = valorCuotaNum.toFixed(2);
        const totalPagado = montoRecibidoNum.toFixed(2);

        let cantidadCuotas = '-';
        if (estadoTexto === 'Pagado') {
            cantidadCuotas = p.cuotasPagadasHoy || (valorCuotaNum > 0 ? Math.max(1, Math.round(montoRecibidoNum / valorCuotaNum)) : 1);
        }

        const esAjeno = Boolean(p.prestamos.es_capital_ajeno);
        const nombreMostrar = esAjeno ? `${p.prestamos.clientes.nombre} (A)` : p.prestamos.clientes.nombre;
        const motivoTexto = p.notas || '';

        tableRows.push([
            index + 1,
            nombreMostrar,
            p.prestamos.clientes.telefono || 'S/N',
            modalidadTexto,
            `$${cuotaBase}`,
            cantidadCuotas,
            `$${totalPagado}`,
            estadoTexto,
            motivoTexto
        ]);
    });

    autoTable(doc, {
        startY: 35,
        head: [tableColumn],
        body: tableRows,
        theme: 'grid',
        headStyles: { fillColor: [245, 158, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
        styles: { fontSize: 8, cellPadding: 2 },
        alternateRowStyles: { fillColor: [250, 250, 250] },
        columnStyles: {
            0: { cellWidth: 8 }, 1: { cellWidth: 38 }, 2: { cellWidth: 20 },
            3: { cellWidth: 16 }, 4: { cellWidth: 15 }, 5: { cellWidth: 12, halign: 'center' },
            6: { cellWidth: 18, fontStyle: 'bold' }, 7: { cellWidth: 18 }, 8: { cellWidth: 'auto' }
        },
        didParseCell: function (data) {
            if (data.section === 'body') {
                const esFilaAjena = String(data.row.raw[1] || '').endsWith('(A)');
                if (data.row.raw[7] === 'Pagado') {
                    data.cell.styles.fillColor = [240, 253, 244];
                    if (data.column.index === 6) data.cell.styles.textColor = [22, 163, 74];
                } else if (data.row.raw[7] === 'Al Día') {
                    data.cell.styles.fillColor = [239, 246, 255];
                    data.cell.styles.textColor = [30, 64, 175];
                } else if (data.row.raw[7] === 'Atrasado') {
                    data.cell.styles.fillColor = [254, 242, 242];
                    if (data.column.index === 7) data.cell.styles.textColor = [220, 38, 38];
                }
                if (esFilaAjena && data.column.index === 1) {
                    data.cell.styles.textColor = [107, 33, 168];
                    data.cell.styles.fontStyle = 'bold';
                }
            }
        }
    });

    let finalY = doc.lastAutoTable?.finalY || 35;
    if (finalY + 45 > doc.internal.pageSize.getHeight()) { doc.addPage(); finalY = 20; }

    doc.setFontSize(12);
    doc.setTextColor(50, 50, 50);
    doc.text(`Total Esperado: $${Number(totalEsperado).toFixed(2)}`, 14, finalY + 15);
    doc.setFontSize(14);
    doc.setTextColor(16, 185, 129);
    doc.text(`Dinero Físico Ingresado (Total Cobrado): $${Number(totalCobrado).toFixed(2)}`, 14, finalY + 25);

    let extraY = finalY + 34;
    if (totalAjenoCobrado > 0) {
        doc.setFontSize(10);
        doc.setTextColor(107, 33, 168);
        doc.text(`Capital Ajeno Cobrado (A): $${totalAjenoCobrado.toFixed(2)}`, 14, extraY);
        extraY += 7;
    }
    if (totalGananciaAjena > 0) {
        doc.setFontSize(10);
        doc.setTextColor(126, 34, 206);
        doc.text(`Ganancia Ajena del Día (Dueño): +$${totalGananciaAjena.toFixed(2)}`, 14, extraY);
    }

    agregarPaginacion(doc);
    doc.save(`Anubis_Ruta_${fecha}.pdf`);
};