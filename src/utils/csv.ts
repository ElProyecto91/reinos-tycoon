export function toCsv(rows: unknown[][]): string {
  const cell = (v: unknown) => {
    let s = Array.isArray(v) ? v.join(' ') : String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // evita fórmulas al abrir en una hoja de cálculo
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}

export function downloadCsv(name: string, csv: string) {
  // La marca BOM hace que las hojas de cálculo respeten las tildes.
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
