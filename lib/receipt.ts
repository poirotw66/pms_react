import type { Contract, PaymentRecord } from '../types.ts';
import { localDate } from './dates.ts';

// One image page preserves CJK glyphs without downloading fonts or sending data out.
export function receiptPdf(jpeg: Uint8Array) {
  const encoder = new TextEncoder();
  const chunks: BlobPart[] = [];
  const offsets: number[] = [];
  let size = 0;
  const append = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    size += bytes.length;
  };
  function object(text: string) {
    offsets.push(size);
    append(offsets.length + ' 0 obj\n' + text + '\nendobj\n');
  }
  append('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /XObject << /Image 5 0 R >> >> /Contents 4 0 R >>',
  );
  const command = 'q 600 0 0 800 0 0 cm /Image Do Q\n';
  object('<< /Length ' + command.length + ' >>\nstream\n' + command + 'endstream');
  offsets.push(size);
  append(
    '5 0 obj\n<< /Type /XObject /Subtype /Image /Width 1200 /Height 1600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
      jpeg.length +
      ' >>\nstream\n',
  );
  chunks.push(new Uint8Array(jpeg));
  size += jpeg.length;
  append('\nendstream\nendobj\n');
  const start = size;
  append('xref\n0 6\n0000000000 65535 f \n');
  for (const offset of offsets) append(String(offset).padStart(10, '0') + ' 00000 n \n');
  append('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF');
  return new Blob(chunks, { type: 'application/pdf' });
}

export function downloadReceipt(
  c: Contract,
  p: PaymentRecord,
  tenant: string,
  address: string,
  periods: number[],
) {
  if (!p.isConfirmed || p.depositOffset || p.paymentDate > localDate()) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 1600;
  const ctx = canvas.getContext('2d');
  if (!ctx) return alert('此裝置無法建立 PDF。');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 1200, 1600);
  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, 1200, 310);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 60px sans-serif';
  ctx.fillText('租金收據', 90, 130);
  ctx.font = '38px sans-serif';
  ctx.fillText('已收款項    NT$ ' + p.amount.toLocaleString('zh-TW'), 90, 227);
  const rows = [
    ['收款日期', p.paymentDate],
    ['承租人', tenant],
    ['租賃地址', address],
    ['合約編號', c.contractInternalId],
    ['收款方式', p.method],
    ['對應期別', periods.length ? '第 ' + periods.join('、') + ' 期' : '尚未分攤'],
    ['交易編號', p.id],
  ];
  rows.forEach(([label, value], i) => {
    const y = 435 + 128 * i;
    ctx.font = '32px sans-serif';
    ctx.fillStyle = '#486476';
    ctx.fillText(label, 90, y);
    ctx.fillStyle = '#0f2430';
    ctx.fillText(value, 325, y, 785);
    ctx.fillStyle = '#d5e2e8';
    ctx.fillRect(90, y + 45, 1020, 2);
  });
  ctx.font = '30px sans-serif';
  ctx.fillStyle = '#486476';
  ctx.fillText('開立日期    ' + localDate(), 90, 1460);
  ctx.fillText('收款人簽章    __________________', 600, 1460);
  const jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.96).split(',')[1]), (c) =>
    c.charCodeAt(0),
  );
  const url = URL.createObjectURL(receiptPdf(jpeg));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'rent-' + p.paymentDate + '-' + p.id.slice(0, 8) + '.pdf';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
