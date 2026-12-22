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
        doc.text(`Anubis - Estado de Cuenta  |  Página ${i} de ${pageCount}`, pageWidth / 2, pageHeight - 10, { align: 'center' });
    }
};

const formatTipo = (tipo) => {
    switch (tipo) {
        case 'corte_mes': return 'Inicio / Corte';
        case 'pago_interes': return 'Pago de Interés';
        case 'abono_capital': return 'Abono a Capital';
        case 'ajuste_interes': return 'Ajuste / Negociación';
        default: return tipo || 'Movimiento';
    }
};

export const generarLibretaPDF = (prestamo, movimientos = [], calculos = {}) => {
    if (!prestamo) {
        alert("No hay datos para generar el PDF.");
        return;
    }

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    // 1. Ordenar movimientos cronológicamente (del más antiguo al más reciente)
    const movsOrdenados = [...movimientos].sort((a, b) => {
        const fa = a.fecha || '';
        const fb = b.fecha || '';
        if (fa !== fb) return fa.localeCompare(fb);
        if (a.tipo === 'corte_mes' && b.tipo !== 'corte_mes') return -1;
        if (b.tipo === 'corte_mes' && a.tipo !== 'corte_mes') return 1;
        return 0;
    });

    // Totales de movimientos
    const totalAbonadoCapital = movsOrdenados
        .filter(m => m.tipo === 'abono_capital')
        .reduce((s, m) => s + Number(m.monto || 0), 0);

    const totalPagadoInteres = Number(calculos.pagado ?? movsOrdenados
        .filter(m => m.tipo === 'pago_interes')
        .reduce((s, m) => s + Number(m.monto || 0), 0));

    const capitalActual = calculos?.capitalActualEnVivo !== undefined
        ? Number(calculos.capitalActualEnVivo)
        : Number(prestamo.monto_capital || 0);

    const movInicio = movsOrdenados.find(m => m.tipo === 'corte_mes');
    const capitalInicial = movInicio && Number(movInicio.monto) > 0
        ? Number(movInicio.monto)
        : Number((capitalActual + totalAbonadoCapital).toFixed(2));

    const interesGenerado = Number(calculos.generado || 0);
    const interesAjustes = Number(calculos.ajustes || 0);
    const interesPendiente = Number(calculos.pendiente || 0);
    const totalExigibleHoy = Number((capitalActual + interesPendiente).toFixed(2));

    // --- ENCABEZADO ---
    doc.setFillColor(23, 23, 23);
    doc.rect(0, 0, pageWidth, 26, 'F');

    doc.setFontSize(20);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(245, 158, 11);
    doc.text("ANUBIS", 14, 15);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(220, 220, 220);
    doc.text("ESTADO DE CUENTA • LIBRETA ABIERTA", 14, 21);

    const fechaEmision = new Date().toLocaleDateString('es-EC', {
        timeZone: 'America/Guayaquil',
        day: '2-digit', month: '2-digit', year: 'numeric'
    });
    doc.setFontSize(8);
    doc.setTextColor(180, 180, 180);
    doc.text(`Emitido: ${fechaEmision}`, pageWidth - 14, 15, { align: 'right' });

    // --- DATOS DEL CLIENTE ---
    const isFrecuenciaPorDias = prestamo.frecuencia?.startsWith('dias_');
    const modalidad = isFrecuenciaPorDias
        ? `Cada ${prestamo.frecuencia.split('_')[1]} días`
        : 'Mensual (Interés abierto)';

    doc.setTextColor(40, 40, 40);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(`Cliente: ${prestamo.clientes?.nombre || 'Sin nombre'}`, 14, 35);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(90, 90, 90);
    doc.text(`Fecha de Inicio: ${formatearFechaLatam(prestamo.fecha_inicio)}`, 14, 41);
    doc.text(`Modalidad: ${modalidad}`, 110, 41);

    // --- 3 TARJETAS DE RESUMEN ---
    const cardY = 46;
    const cardH = 26;
    const gap = 4;
    const cardW = (pageWidth - 28 - gap * 2) / 3;

    // Tarjeta 1: CAPITAL
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, cardY, cardW, cardH, 2, 2, 'FD');

    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text("RESUMEN DE CAPITAL", 17, cardY + 5.5);

    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text(`Inicial:`, 17, cardY + 11.5);
    doc.text(`$${capitalInicial.toFixed(2)}`, 14 + cardW - 3, cardY + 11.5, { align: 'right' });

    doc.text(`Abonado:`, 17, cardY + 16.5);
    doc.setTextColor(217, 119, 6);
    doc.text(`-$${totalAbonadoCapital.toFixed(2)}`, 14 + cardW - 3, cardY + 16.5, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(22, 163, 74);
    doc.text(`Saldo:`, 17, cardY + 22.5);
    doc.text(`$${capitalActual.toFixed(2)}`, 14 + cardW - 3, cardY + 22.5, { align: 'right' });

    // Tarjeta 2: INTERÉS
    const card2X = 14 + cardW + gap;
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(253, 224, 71);
    doc.roundedRect(card2X, cardY, cardW, cardH, 2, 2, 'FD');

    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(146, 64, 14);
    doc.text("RESUMEN DE INTERÉS", card2X + 3, cardY + 5.5);

    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text(`Generado:`, card2X + 3, cardY + 11.5);
    doc.text(`$${interesGenerado.toFixed(2)}`, card2X + cardW - 3, cardY + 11.5, { align: 'right' });

    doc.text(`Pagado${interesAjustes !== 0 ? ' / Ajustes' : ''}:`, card2X + 3, cardY + 16.5);
    doc.setTextColor(22, 163, 74);
    doc.text(`-$${(totalPagadoInteres + Math.abs(interesAjustes)).toFixed(2)}`, card2X + cardW - 3, cardY + 16.5, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(interesPendiente > 0 ? 220 : 22, interesPendiente > 0 ? 38 : 163, interesPendiente > 0 ? 38 : 74);
    doc.text(`Pendiente:`, card2X + 3, cardY + 22.5);
    doc.text(`$${interesPendiente.toFixed(2)}`, card2X + cardW - 3, cardY + 22.5, { align: 'right' });

    // Tarjeta 3: TOTAL A LA FECHA
    const card3X = card2X + cardW + gap;
    doc.setFillColor(23, 23, 23);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(card3X, cardY, cardW, cardH, 2, 2, 'FD');

    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(245, 158, 11);
    doc.text("TOTAL A CANCELAR HOY", card3X + 3, cardY + 5.5);

    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text(`$${totalExigibleHoy.toFixed(2)}`, card3X + cardW / 2, cardY + 15.5, { align: 'center' });

    doc.setFontSize(7.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(200, 200, 200);
    doc.text(`Cap. $${capitalActual.toFixed(2)} + Int. $${interesPendiente.toFixed(2)}`, card3X + cardW / 2, cardY + 22, { align: 'center' });

    // --- TABLA 1: CRONOGRAMA DE INTERÉS ---
    let currentY = cardY + cardH + 10;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(40, 40, 40);
    doc.text("1. Desglose de Interés Generado (Cortes):", 14, currentY);

    const cronoColumns = ["Período", "Fecha de Corte", "Capital Base", "Interés", "Estado"];
    const cronoRows = [];
    let sumaIntCortesGenerados = 0;

    if (calculos.mesesAgrupados && calculos.mesesAgrupados.length > 0) {
        calculos.mesesAgrupados.forEach((mes) => {
            mes.cortes.forEach((c) => {
                const esProximo = c.estado === 'proximo';
                if (!esProximo) sumaIntCortesGenerados += Number(c.interesGenerado || 0);
                const etiquetaPeriodo = mes.cortes.length > 1
                    ? `Mes ${mes.mesNumero} • Corte ${c.numeroLocal}`
                    : `Mes ${mes.mesNumero}`;

                cronoRows.push([
                    etiquetaPeriodo,
                    formatearFechaLatam(c.fecha),
                    `$${Number(mes.capitalBase || 0).toFixed(2)}`,
                    `$${Number(c.interesGenerado || 0).toFixed(2)}`,
                    esProximo ? 'Próximo' : 'Generado'
                ]);
            });
        });
    }

    if (cronoRows.length > 0) {
        cronoRows.push([
            "TOTAL GENERADO A LA FECHA",
            "",
            "",
            `$${sumaIntCortesGenerados.toFixed(2)}`,
            ""
        ]);
    } else {
        cronoRows.push(["-", "Sin cortes registrados", "-", "-", "-"]);
    }

    autoTable(doc, {
        startY: currentY + 3,
        head: [cronoColumns],
        body: cronoRows,
        theme: 'grid',
        headStyles: { fillColor: [55, 65, 81], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
        styles: { fontSize: 8.5, cellPadding: 2.5 },
        alternateRowStyles: { fillColor: [249, 250, 251] },
        columnStyles: {
            0: { cellWidth: 42 },
            1: { cellWidth: 32, halign: 'center' },
            2: { cellWidth: 32, halign: 'right', fontStyle: 'bold', textColor: [22, 163, 74] },
            3: { cellWidth: 32, halign: 'right', fontStyle: 'bold', textColor: [217, 119, 6] },
            4: { cellWidth: 'auto', halign: 'center' }
        },
        didParseCell: (data) => {
            if (data.section === 'body' && cronoRows.length > 1 && data.row.index === cronoRows.length - 1) {
                data.cell.styles.fillColor = [243, 244, 246];
                data.cell.styles.fontStyle = 'bold';
                data.cell.styles.textColor = [23, 23, 23];
            } else if (data.section === 'body' && data.column.index === 4) {
                const val = data.cell.raw;
                if (val === 'Generado') data.cell.styles.textColor = [220, 38, 38];
                else if (val === 'Próximo') data.cell.styles.textColor = [100, 116, 139];
            }
        }
    });

    currentY = doc.lastAutoTable.finalY + 10;

    // --- TABLA 2: HISTORIAL DE MOVIMIENTOS CON SALDO CORRIDO ---
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(40, 40, 40);
    doc.text("2. Historial de Pagos y Abonos (Orden Cronológico):", 14, currentY);

    let saldoCorrido = capitalInicial;
    const movRows = [];

    movsOrdenados.forEach((m) => {
        const monto = Number(m.monto || 0);
        let signoMonto = `$${monto.toFixed(2)}`;

        if (m.tipo === 'corte_mes') {
            saldoCorrido = monto > 0 ? monto : capitalInicial;
        } else if (m.tipo === 'abono_capital') {
            saldoCorrido = Math.max(0, Number((saldoCorrido - monto).toFixed(2)));
            signoMonto = `-$${monto.toFixed(2)}`;
        } else if (m.tipo === 'pago_interes') {
            signoMonto = `$${monto.toFixed(2)}`;
        }

        movRows.push([
            formatearFechaLatam(m.fecha),
            formatTipo(m.tipo),
            signoMonto,
            `$${saldoCorrido.toFixed(2)}`,
            m.notas || '-'
        ]);
    });

    if (movRows.length === 0) {
        movRows.push(["-", "Sin movimientos registrados", "-", `$${capitalActual.toFixed(2)}`, "-"]);
    } else {
        movRows.push([
            "RESUMEN",
            `Abonado cap.: $${totalAbonadoCapital.toFixed(2)}`,
            `Int.: $${totalPagadoInteres.toFixed(2)}`,
            `$${capitalActual.toFixed(2)}`,
            "Saldo final de capital"
        ]);
    }

    autoTable(doc, {
        startY: currentY + 3,
        head: [["Fecha", "Tipo de Movimiento", "Monto", "Saldo Capital", "Notas"]],
        body: movRows,
        theme: 'grid',
        headStyles: { fillColor: [245, 158, 11], textColor: [23, 23, 23], fontStyle: 'bold', halign: 'center' },
        styles: { fontSize: 8, cellPadding: 2.5 },
        alternateRowStyles: { fillColor: [250, 250, 250] },
        columnStyles: {
            0: { cellWidth: 22, halign: 'center' },
            1: { cellWidth: 34 },
            2: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
            3: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
            4: { cellWidth: 'auto' }
        },
        didParseCell: (data) => {
            if (data.section === 'body' && movsOrdenados.length > 0 && data.row.index === movRows.length - 1) {
                data.cell.styles.fillColor = [243, 244, 246];
                data.cell.styles.fontStyle = 'bold';
                data.cell.styles.textColor = [23, 23, 23];
                return;
            }
            if (data.section === 'body') {
                const tipoRaw = data.row.raw[1];
                if (data.column.index === 1 || data.column.index === 2) {
                    if (tipoRaw === 'Pago de Interés') data.cell.styles.textColor = [22, 163, 74];
                    else if (tipoRaw === 'Abono a Capital') data.cell.styles.textColor = [217, 119, 6];
                    else if (tipoRaw === 'Ajuste / Negociación') data.cell.styles.textColor = [126, 34, 206];
                    else if (tipoRaw === 'Inicio / Corte') data.cell.styles.textColor = [37, 99, 235];
                }
            }
        }
    });

    agregarPaginacion(doc);
    doc.save(`Libreta_${prestamo.clientes?.nombre?.replace(/\s+/g, '_')}_${prestamo.fecha_inicio}.pdf`);
};