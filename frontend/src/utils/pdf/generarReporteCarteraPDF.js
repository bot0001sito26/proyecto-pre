import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import supabase from '../../supabaseClient';
import { calcularEstadoCapitalCuotaFija, normalizarFechaISO, formatearFechaLatam } from '../calculos/finanzasCalculos';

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

const obtenerModalidadYDuracion = (p) => {
    if (p.tipo_prestamo === 'mensual_interes') {
        return { texto: 'Mensual (Interés)', diasEstimados: null };
    }
    const f = (p.frecuencia || '').toLowerCase();
    if (f === 'diario' || f === 'dias_1') return { texto: 'Diario', diasEstimados: 30 };
    if (f === 'semanal' || f === 'dias_7') return { texto: 'Semanal', diasEstimados: 28 };
    if (f === 'quincenal' || f === 'dias_15') return { texto: 'Quincenal', diasEstimados: 30 };
    if (f === 'mensual') return { texto: 'Mensual', diasEstimados: 30 };
    if (f.startsWith('dias_')) {
        const d = parseInt(f.split('_')[1], 10) || 30;
        return { texto: `Cada ${d} días`, diasEstimados: d };
    }
    return {
        texto: p.frecuencia ? p.frecuencia.charAt(0).toUpperCase() + p.frecuencia.slice(1) : 'Diario',
        diasEstimados: 30
    };
};

export const generarReporteCarteraPDF = async (prestamos, fechaDesde, fechaHasta, pagosPorPrestamo = {}) => {
    if (!prestamos || prestamos.length === 0) {
        alert("No hay préstamos registrados para este reporte.");
        return;
    }

    const esModoTodosLosActivos = fechaDesde === 'INICIO';
    const desdeISO = !esModoTodosLosActivos ? normalizarFechaISO(fechaDesde) : null;
    const hastaISO = fechaHasta !== 'ACTUALIDAD' ? normalizarFechaISO(fechaHasta) : null;
    let totalInteresMovimientosPeriodicos = 0;

    if (!esModoTodosLosActivos) {
        const prestamosIds = prestamos.map(p => p.id);
        if (prestamosIds.length > 0) {
            let q = supabase
                .from('movimientos_mensuales')
                .select('monto, prestamo_id, fecha')
                .in('prestamo_id', prestamosIds)
                .eq('tipo', 'pago_interes');

            if (desdeISO) q = q.gte('fecha', desdeISO);
            if (hastaISO) q = q.lte('fecha', hastaISO);

            const { data: movimientos } = await q;

            if (movimientos) {
                totalInteresMovimientosPeriodicos = movimientos.reduce((sum, m) => sum + Number(m.monto || 0), 0);
            }
        }
    }

    const desdeFmt = esModoTodosLosActivos ? 'INICIO' : formatearFechaLatam(fechaDesde);
    const hastaFmt = fechaHasta === 'ACTUALIDAD' ? 'ACTUALIDAD' : formatearFechaLatam(fechaHasta);

    const doc = new jsPDF();
    doc.setFontSize(22);
    doc.setTextColor(245, 158, 11);
    doc.text("ANUBIS", 14, 20);
    doc.setFontSize(12);
    doc.setTextColor(50, 50, 50);

    doc.text(esModoTodosLosActivos ? "Reporte de Cartera Activa Global" : "Reporte de Cartera (Corte)", 14, 28);
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(`Desde: ${desdeFmt}   Hasta: ${hastaFmt}`, 14, 34);

    const tableColumn = ["#", "Cliente", "Inicio", "Modalidad", "Fin (Est.)", "Estado", "Capital ($)", "Interés ($)"];
    const tableRows = [];

    let totalCapital = 0;
    let totalInteresEsperado = 0;
    let totalInteresCobrado = 0;

    const prestamosOrdenados = [...prestamos].sort((a, b) =>
        (normalizarFechaISO(a.fecha_inicio) || '').localeCompare(normalizarFechaISO(b.fecha_inicio) || '')
    );

    prestamosOrdenados.forEach((p, index) => {
        const esPeriodico = p.tipo_prestamo === 'mensual_interes';
        const fechaInicioISO = normalizarFechaISO(p.fecha_inicio);
        const { texto: modalidadTexto, diasEstimados } = obtenerModalidadYDuracion(p);

        let fechaFinEstimada = 'Indefinido';
        if (!esPeriodico && fechaInicioISO && diasEstimados) {
            const fecha = new Date(`${fechaInicioISO}T12:00:00`);
            fecha.setDate(fecha.getDate() + diasEstimados);
            fechaFinEstimada = formatearFechaLatam(fecha.toISOString().split('T')[0]);
        }

        let estadoRealParaElCorte = p.estado;
        if ((p.estado === 'completado' || p.estado === 'renovado') && !esModoTodosLosActivos && hastaISO) {
            const fechaCierreISO = normalizarFechaISO(p.fecha_cierre);
            if (fechaCierreISO && fechaCierreISO > hastaISO) {
                estadoRealParaElCorte = 'activo';
            }
        }

        const capitalFila = esModoTodosLosActivos
            ? (!esPeriodico
                ? calcularEstadoCapitalCuotaFija(p, pagosPorPrestamo[p.id] || []).capitalEnCalle
                : Math.max(0, Number(p.monto_capital || 0)))
            : Math.max(0, Number(p.monto_capital || 0));

        const interesFila = esModoTodosLosActivos
            ? capitalFila * 0.20
            : Number(p.interes_total || p.valor_cuota || 0);

        if (estadoRealParaElCorte === 'activo') {
            totalCapital += capitalFila;
            totalInteresEsperado += interesFila;
        }

        let estadoTexto = 'Activo';
        const interesFilaDisplay = esPeriodico
            ? `$${interesFila.toFixed(2)} /mes`
            : `$${interesFila.toFixed(2)}`;

        if (estadoRealParaElCorte === 'completado') {
            estadoTexto = 'Liquidado';
            if (!esPeriodico) totalInteresCobrado += Number(p.interes_total || 0);
        } else if (estadoRealParaElCorte === 'renovado') {
            estadoTexto = 'Renovado';
            if (!esPeriodico) totalInteresCobrado += Number(p.interes_total || 0);
        }

        tableRows.push([
            index + 1,
            p.clientes?.nombre || 'Sin nombre',
            formatearFechaLatam(fechaInicioISO || p.fecha_inicio),
            modalidadTexto,
            fechaFinEstimada,
            estadoTexto,
            `$${capitalFila.toFixed(2)}`,
            interesFilaDisplay
        ]);
    });

    if (!esModoTodosLosActivos) {
        totalInteresCobrado += totalInteresMovimientosPeriodicos;
    }

    autoTable(doc, {
        startY: 40,
        head: [tableColumn],
        body: tableRows,
        theme: 'grid',
        headStyles: { fillColor: [245, 158, 11], textColor: [255, 255, 255], fontStyle: 'bold' },
        styles: { fontSize: 8, cellPadding: 3 },
        alternateRowStyles: { fillColor: [250, 250, 250] },
        columnStyles: { 0: { cellWidth: 12 }, 7: { cellWidth: 22 } },
        didParseCell: function (data) {
            if (data.section === 'body' && (data.row.raw[5] === 'Liquidado' || data.row.raw[5] === 'Renovado')) {
                data.cell.styles.fillColor = [220, 252, 231];
                data.cell.styles.textColor = [22, 163, 74];
            }
        }
    });

    let finalY = doc.lastAutoTable?.finalY || 40;
    if (finalY + 40 > doc.internal.pageSize.getHeight()) { doc.addPage(); finalY = 20; }

    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(
        esModoTodosLosActivos ? `Capital Total Activo (Por Recuperar): $${totalCapital.toFixed(2)}` : `Capital Total Prestado: $${totalCapital.toFixed(2)}`,
        14,
        finalY + 12
    );

    if (esModoTodosLosActivos) {
        doc.setFontSize(12);
        doc.setTextColor(245, 158, 11);
        doc.text(`Total Interés Esperado Proyectado (Fijos + Periódicos): $${totalInteresEsperado.toFixed(2)}`, 14, finalY + 20);
    } else {
        doc.text(`Interés Esperado (Proyección): $${totalInteresEsperado.toFixed(2)}`, 14, finalY + 18);
        doc.setFontSize(12);
        doc.setTextColor(245, 158, 11);
        doc.text(`Interés Liquidado (Ganancia Real Total): $${totalInteresCobrado.toFixed(2)}`, 14, finalY + 26);
    }

    agregarPaginacion(doc);
    doc.save(`Anubis_Cartera_${fechaDesde}_a_${fechaHasta}.pdf`);
};