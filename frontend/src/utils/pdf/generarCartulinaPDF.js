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

const formatearModalidad = (prestamo) => {
    if (prestamo.tipo_prestamo === 'mensual_interes') return 'Mensual (Solo Interés)';
    const f = (prestamo.frecuencia || '').toLowerCase();
    if (f === 'diario' || f === 'dias_1') return 'Diario';
    if (f === 'semanal' || f === 'dias_7') return 'Semanal (7 días)';
    if (f === 'quincenal' || f === 'dias_15') return 'Quincenal (15 días)';
    if (f === 'mensual') return 'Mensual';
    if (f.startsWith('dias_')) return `Cada ${f.split('_')[1]} días`;
    return prestamo.frecuencia ? prestamo.frecuencia.charAt(0).toUpperCase() + prestamo.frecuencia.slice(1) : 'Diario';
};

export const generarCartulinaPDF = (prestamo, cuotas) => {
    if (!prestamo || !cuotas || cuotas.length === 0) {
        alert("No hay datos para generar el PDF.");
        return;
    }
    const doc = new jsPDF();
    doc.setFontSize(22);
    doc.setTextColor(245, 158, 11);
    doc.text("ANUBIS", 14, 20);
    doc.setFontSize(12);
    doc.setTextColor(50, 50, 50);
    doc.text("Cartulina de Control de Pago", 14, 28);

    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(`Cliente: ${prestamo.clientes?.nombre || 'Sin nombre'}`, 14, 35);

    const esPeriodico = prestamo.tipo_prestamo === 'mensual_interes';
    const totalMostrado = Number(esPeriodico ? prestamo.monto_capital : prestamo.monto_total || 0).toFixed(2);

    doc.text(`Total a Pagar: $${totalMostrado}`, 14, 41);
    doc.text(`Modalidad: ${formatearModalidad(prestamo)}`, 14, 47);
    doc.text(`Valor de Cuota: $${Number(prestamo.valor_cuota || 0).toFixed(2)}`, 14, 53);

    const tableColumn = ["#", "Fecha", "Estado", "Motivo"];
    const tableRows = cuotas.map((c, index) => {
        let estadoTexto = 'Pendiente';
        if (c.estado_cobro === 'pagado') estadoTexto = 'Pagado';
        else if (c.estado_cobro === 'no_pago') estadoTexto = 'Atrasado';
        else if (c.estado_cobro === 'renovado') estadoTexto = 'Renovado';

        return [
            index + 1,
            formatearFechaLatam(c.fecha_cobro),
            estadoTexto,
            c.notas || ''
        ];
    });

    autoTable(doc, {
        startY: 58,
        head: [tableColumn],
        body: tableRows,
        theme: 'grid',
        headStyles: { fillColor: [245, 158, 11], textColor: [255, 255, 255], fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 3 },
        alternateRowStyles: { fillColor: [250, 250, 250] },
        columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 26 }, 2: { cellWidth: 25 }, 3: { cellWidth: 'auto' } },
        didParseCell: (data) => {
            if (data.section === 'body' && data.column.index === 2) {
                const est = data.row.raw[2];
                if (est === 'Pagado') data.cell.styles.textColor = [22, 163, 74];
                else if (est === 'Atrasado') data.cell.styles.textColor = [220, 38, 38];
                else if (est === 'Renovado') data.cell.styles.textColor = [217, 119, 6];
            }
        }
    });

    agregarPaginacion(doc);
    doc.save(`Cartulina_${prestamo.clientes?.nombre?.replace(/\s+/g, '_')}_${prestamo.fecha_inicio}.pdf`);
};