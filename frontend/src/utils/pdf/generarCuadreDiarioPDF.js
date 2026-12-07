import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatearFechaLatam } from '../calculos/finanzasCalculos';

const ETIQUETA_CATEGORIA = {
    todos: 'Todos (Diarios y Periódicos)',
    diario: 'Solo Diarios',
    periodico: 'Solo Periódicos'
};

const ETIQUETA_COBRADOR = {
    todos: 'Todos los cobradores',
    principal: 'Principal (Míos)',
    ayudante: 'Ayudante'
};

const money = (valor) => `$${Number(valor || 0).toFixed(2)}`;

export function generarCuadreDiarioPDF({
    fechaSeleccionada,
    categoriaFiltro = 'todos',
    cobradorFiltro = 'todos',
    resumen,
    cobrosDelDia = [],
    salidasDelDia = [],
    renovacionesDelDia = []
}) {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 14;

    // 1. Encabezado Anubis
    doc.setFillColor(23, 23, 23); // neutral-900
    doc.rect(0, 0, pageWidth, 28, 'F');

    doc.setFillColor(245, 158, 11); // amber-500
    doc.rect(0, 28, pageWidth, 1.5, 'F');

    doc.setTextColor(245, 158, 11);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text('ANUBIS — CUADRE DIARIO DE EFECTIVO', marginX, 12);

    doc.setTextColor(229, 229, 229);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(
        `Fecha: ${formatearFechaLatam(fechaSeleccionada)}   |   Cartera: ${ETIQUETA_CATEGORIA[categoriaFiltro] || categoriaFiltro}   |   Cobrador: ${ETIQUETA_COBRADOR[cobradorFiltro] || cobradorFiltro}`,
        marginX,
        20
    );

    const emitido = new Date().toLocaleString('es-EC', {
        timeZone: 'America/Guayaquil',
        dateStyle: 'short',
        timeStyle: 'short'
    });
    doc.setFontSize(7.5);
    doc.setTextColor(163, 163, 163);
    doc.text(`Emitido: ${emitido}`, pageWidth - marginX, 25, { align: 'right' });

    let cursorY = 36;

    const verificarSaltoPagina = (espacioMinimo = 30) => {
        if (cursorY + espacioMinimo > pageHeight - 16) {
            doc.addPage();
            cursorY = 16;
        }
    };

    // 2. Resumen Ejecutivo Global del Día
    doc.setTextColor(23, 23, 23);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('RESUMEN FINANCIERO DEL DÍA', marginX, cursorY);
    cursorY += 3;

    const filasResumen = [
        [
            'Total Recaudado en Efectivo',
            `${resumen.cantidadCobros} ${resumen.cantidadCobros === 1 ? 'cliente cobrado' : 'clientes cobrados'}`,
            money(resumen.cobrado)
        ],
        [
            'Meter a Caja (Capital recuperado)',
            resumen.ajeno > 0
                ? `Propio: ${money(resumen.cajaPropia)}  |  Ajeno: ${money(resumen.ajeno)}`
                : 'Capital recuperado en efectivo',
            money(resumen.caja)
        ],
        [
            'Salió de Caja (Préstamos entregados)',
            resumen.cantidadSalidas === 0
                ? 'Sin préstamos entregados'
                : resumen.salidaAjena > 0
                    ? `${resumen.cantidadSalidas} préstamo(s) — Propio: ${money(resumen.salidaPropia)} | Ajeno: ${money(resumen.salidaAjena)}`
                    : `${resumen.cantidadSalidas} ${resumen.cantidadSalidas === 1 ? 'préstamo entregado' : 'préstamos entregados'}`,
            `-${money(resumen.salidaCaja)}`
        ],
        [
            'Flujo Neto de Caja (Entró - Salió)',
            'Variación neta del efectivo en caja hoy',
            `${resumen.balanceCaja >= 0 ? '+' : '-'}${money(Math.abs(resumen.balanceCaja))}`
        ],
        [
            'Ganancia por Cobros',
            'Intereses / excedentes cobrados en ruta',
            `+${money(resumen.gananciaCobros)}`
        ]
    ];

    if (resumen.gananciaRenovacion > 0) {
        filasResumen.push([
            'Sacar de Caja (Renovaciones)',
            `${resumen.cantidadRenovaciones} ${resumen.cantidadRenovaciones === 1 ? 'renovación liquidada' : 'renovaciones liquidadas'}`,
            `+${money(resumen.gananciaRenovacion)}`
        ]);
        filasResumen.push([
            'Ganancia Total Realizada del Día',
            'Ganancia cobros + ganancia liberada por renovaciones',
            `+${money(resumen.gananciaTotal)}`
        ]);
    }

    autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX },
        head: [['Concepto', 'Detalle', 'Monto']],
        body: filasResumen,
        theme: 'grid',
        headStyles: {
            fillColor: [38, 38, 38],
            textColor: [245, 158, 11],
            fontStyle: 'bold',
            fontSize: 8.5
        },
        bodyStyles: {
            fontSize: 8.5,
            textColor: [38, 38, 38],
            cellPadding: 2.6
        },
        columnStyles: {
            0: { fontStyle: 'bold', cellWidth: 64 },
            1: { cellWidth: 'auto', textColor: [82, 82, 82] },
            2: { halign: 'right', fontStyle: 'bold', cellWidth: 32 }
        },
        didParseCell: (data) => {
            if (data.section !== 'body') return;
            const label = String(data.row.raw?.[0] || '');
            if (label.startsWith('Meter a Caja')) {
                data.cell.styles.fillColor = [239, 246, 255];
                if (data.column.index === 2) data.cell.styles.textColor = [30, 58, 138];
            } else if (label.startsWith('Salió de Caja')) {
                data.cell.styles.fillColor = [255, 241, 242];
                if (data.column.index === 2) data.cell.styles.textColor = [190, 18, 60];
            } else if (label.startsWith('Ganancia')) {
                data.cell.styles.fillColor = [236, 253, 245];
                if (data.column.index === 2) data.cell.styles.textColor = [4, 120, 87];
            } else if (label.startsWith('Sacar de Caja')) {
                data.cell.styles.fillColor = [255, 251, 235];
                if (data.column.index === 2) data.cell.styles.textColor = [146, 64, 14];
            }
        }
    });

    cursorY = doc.lastAutoTable.finalY + 9;

    // 3. Helper para renderizar cada bloque de cartera (Diarios / Periódicos) separado
    const renderizarBloqueCartera = ({ tituloBloque, colorBanner, cobros, salidas, renovaciones }) => {
        const hayMovimientos = cobros.length > 0 || salidas.length > 0 || renovaciones.length > 0;
        if (!hayMovimientos && categoriaFiltro !== 'todos') return;

        verificarSaltoPagina(34);

        // Banner separador de Cartera
        doc.setFillColor(...colorBanner);
        doc.roundedRect(marginX, cursorY, pageWidth - marginX * 2, 7.5, 1.5, 1.5, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.text(tituloBloque, marginX + 3.5, cursorY + 5.1);
        cursorY += 11;

        if (!hayMovimientos) {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(8.5);
            doc.setTextColor(115, 115, 115);
            doc.text('Sin movimientos registrados en esta cartera para la fecha seleccionada.', marginX, cursorY + 2);
            cursorY += 9;
            return;
        }

        // A) Cobros de esta cartera
        if (cobros.length > 0) {
            verificarSaltoPagina(26);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(23, 23, 23);
            doc.text(`Cobros (${cobros.length})`, marginX, cursorY);
            cursorY += 2.5;

            const totCobrado = cobros.reduce((s, m) => s + Number(m.cobrado || 0), 0);
            const totCaja = cobros.reduce((s, m) => s + Number(m.caja || 0), 0);
            const totGanancia = cobros.reduce((s, m) => s + Number(m.gananciaCobros || 0), 0);

            const bodyCobros = cobros.map((m, idx) => [
                String(idx + 1),
                m.clienteNombre,
                m.cobrador === 'ayudante' ? 'Ayudante' : 'Principal',
                m.esAjeno ? 'Ajeno' : 'Propio',
                m.subtipo,
                money(m.cobrado),
                money(m.caja),
                m.gananciaCobros > 0 ? `+${money(m.gananciaCobros)}` : '$0.00'
            ]);

            bodyCobros.push([
                '',
                'SUBTOTAL COBROS',
                '',
                '',
                `${cobros.length} mov.`,
                money(totCobrado),
                money(totCaja),
                `+${money(totGanancia)}`
            ]);

            autoTable(doc, {
                startY: cursorY,
                margin: { left: marginX, right: marginX },
                head: [['#', 'Cliente', 'Cobrador', 'Cap.', 'Detalle', 'Cobrado', 'A Caja', 'Ganancia']],
                body: bodyCobros,
                theme: 'striped',
                headStyles: {
                    fillColor: [38, 38, 38],
                    textColor: [255, 255, 255],
                    fontStyle: 'bold',
                    fontSize: 7.5
                },
                bodyStyles: {
                    fontSize: 7.5,
                    textColor: [38, 38, 38],
                    cellPadding: 2.1
                },
                columnStyles: {
                    0: { cellWidth: 7, halign: 'center' },
                    1: { cellWidth: 44, fontStyle: 'bold' },
                    2: { cellWidth: 18 },
                    3: { cellWidth: 14 },
                    4: { cellWidth: 'auto' },
                    5: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
                    6: { cellWidth: 20, halign: 'right', textColor: [30, 58, 138] },
                    7: { cellWidth: 20, halign: 'right', textColor: [4, 120, 87] }
                },
                didParseCell: (data) => {
                    if (data.section === 'body' && data.row.index === bodyCobros.length - 1) {
                        data.cell.styles.fillColor = [243, 244, 246];
                        data.cell.styles.fontStyle = 'bold';
                    }
                }
            });

            cursorY = doc.lastAutoTable.finalY + 6;
        }

        // B) Salidas de Caja de esta cartera
        if (salidas.length > 0) {
            verificarSaltoPagina(26);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(159, 18, 57);
            doc.text(`Salidas de Caja — Entregados (${salidas.length})`, marginX, cursorY);
            cursorY += 2.5;

            const totSalida = salidas.reduce((s, m) => s + Number(m.salidaCaja || 0), 0);

            const bodySalidas = salidas.map((m, idx) => [
                String(idx + 1),
                m.clienteNombre,
                m.cobrador === 'ayudante' ? 'Ayudante' : 'Principal',
                m.esAjeno ? 'Ajeno' : 'Propio',
                m.subtipo,
                `-${money(m.salidaCaja)}`
            ]);

            bodySalidas.push([
                '',
                'SUBTOTAL SALIDAS DE CAJA',
                '',
                '',
                `${salidas.length} préstamo(s)`,
                `-${money(totSalida)}`
            ]);

            autoTable(doc, {
                startY: cursorY,
                margin: { left: marginX, right: marginX },
                head: [['#', 'Cliente', 'Cobrador', 'Cap.', 'Detalle / Cruce', 'Efectivo Entregado']],
                body: bodySalidas,
                theme: 'striped',
                headStyles: {
                    fillColor: [159, 18, 57],
                    textColor: [255, 255, 255],
                    fontStyle: 'bold',
                    fontSize: 7.5
                },
                bodyStyles: {
                    fontSize: 7.5,
                    textColor: [38, 38, 38],
                    cellPadding: 2.1
                },
                columnStyles: {
                    0: { cellWidth: 7, halign: 'center' },
                    1: { cellWidth: 46, fontStyle: 'bold' },
                    2: { cellWidth: 18 },
                    3: { cellWidth: 14 },
                    4: { cellWidth: 'auto' },
                    5: { cellWidth: 28, halign: 'right', fontStyle: 'bold', textColor: [190, 18, 60] }
                },
                didParseCell: (data) => {
                    if (data.section === 'body' && data.row.index === bodySalidas.length - 1) {
                        data.cell.styles.fillColor = [255, 241, 242];
                        data.cell.styles.fontStyle = 'bold';
                    }
                }
            });

            cursorY = doc.lastAutoTable.finalY + 6;
        }

        // C) Renovaciones de esta cartera
        if (renovaciones.length > 0) {
            verificarSaltoPagina(26);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(146, 64, 14);
            doc.text(`Renovaciones (${renovaciones.length})`, marginX, cursorY);
            cursorY += 2.5;

            const totGananciaRenov = renovaciones.reduce((s, m) => s + Number(m.gananciaRenovacion || 0), 0);
            const totCruceRenov = renovaciones.reduce((s, m) => s + Number(m.montoDescontadoCruce || 0), 0);

            const bodyRenovaciones = renovaciones.map((m, idx) => [
                String(idx + 1),
                m.clienteNombre,
                m.cobrador === 'ayudante' ? 'Ayudante' : 'Principal',
                m.subtipo,
                m.gananciaRenovacion > 0
                    ? `+${money(m.gananciaRenovacion)}`
                    : `-${money(m.montoDescontadoCruce || 0)} cruce`
            ]);

            bodyRenovaciones.push([
                '',
                'SUBTOTAL RENOVACIONES',
                '',
                `${renovaciones.length} renovación(es)`,
                totGananciaRenov > 0
                    ? `+${money(totGananciaRenov)}`
                    : `-${money(totCruceRenov)} cruce`
            ]);

            autoTable(doc, {
                startY: cursorY,
                margin: { left: marginX, right: marginX },
                head: [['#', 'Cliente', 'Cobrador', 'Detalle', 'Ganancia / Cruce']],
                body: bodyRenovaciones,
                theme: 'striped',
                headStyles: {
                    fillColor: [180, 83, 9],
                    textColor: [255, 255, 255],
                    fontStyle: 'bold',
                    fontSize: 7.5
                },
                bodyStyles: {
                    fontSize: 7.5,
                    textColor: [38, 38, 38],
                    cellPadding: 2.1
                },
                columnStyles: {
                    0: { cellWidth: 7, halign: 'center' },
                    1: { cellWidth: 46, fontStyle: 'bold' },
                    2: { cellWidth: 20 },
                    3: { cellWidth: 'auto' },
                    4: { cellWidth: 28, halign: 'right', fontStyle: 'bold', textColor: [146, 64, 14] }
                },
                didParseCell: (data) => {
                    if (data.section === 'body' && data.row.index === bodyRenovaciones.length - 1) {
                        data.cell.styles.fillColor = [255, 251, 235];
                        data.cell.styles.fontStyle = 'bold';
                    }
                }
            });

            cursorY = doc.lastAutoTable.finalY + 8;
        } else {
            cursorY += 2;
        }
    };

    // 4. Renderizar Cartera Diaria y Cartera Periódica por separado
    if (categoriaFiltro === 'todos' || categoriaFiltro === 'diario') {
        renderizarBloqueCartera({
            tituloBloque: 'DETALLE — CARTERA DIARIA',
            colorBanner: [217, 119, 6], // amber-600
            cobros: cobrosDelDia.filter(m => m.categoria === 'diario'),
            salidas: salidasDelDia.filter(m => m.categoria === 'diario'),
            renovaciones: renovacionesDelDia.filter(m => m.categoria === 'diario')
        });
    }

    if (categoriaFiltro === 'todos' || categoriaFiltro === 'periodico') {
        renderizarBloqueCartera({
            tituloBloque: 'DETALLE — CARTERA PERIÓDICA',
            colorBanner: [23, 23, 23], // neutral-900
            cobros: cobrosDelDia.filter(m => m.categoria === 'periodico'),
            salidas: salidasDelDia.filter(m => m.categoria === 'periodico'),
            renovaciones: renovacionesDelDia.filter(m => m.categoria === 'periodico')
        });
    }

    // 5. Paginación en todas las páginas
    const totalPaginas = doc.internal.getNumberOfPages();
    for (let i = 1; i <= totalPaginas; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(
            `Anubis • Cuadre del ${formatearFechaLatam(fechaSeleccionada)} — Página ${i} de ${totalPaginas}`,
            pageWidth / 2,
            pageHeight - 8,
            { align: 'center' }
        );
    }

    doc.save(`Cuadre_Diario_${fechaSeleccionada}_${categoriaFiltro}.pdf`);
}