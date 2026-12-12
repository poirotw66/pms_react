import { Contract, PaymentCycle, Settlement } from '../types.ts';
import { localDate, addMonths, startOfDay, isDate } from './dates.ts';
import { calculateRentPeriods, rateAt } from './rentPeriods.ts';
import { recordPayment } from './payments.ts';

export const heldDeposit = (c: Contract) =>
  (c.deposit ?? 0) -
  (c.depositReturned ?? 0) -
  (c.settlement ? c.settlement.rent + c.settlement.utilities + c.settlement.damage : 0);

function dayBefore(value: Date) {
  value.setDate(value.getDate() - 1);
  return localDate(value);
}

export function annualTotal(c: Contract) {
  return Math.round(c.rentAmount * (c.annualDiscount ? 11.5 : 12));
}

export function annualIssue(c: Contract) {
  if (c.paymentCycle !== PaymentCycle.ANNUALLY) return '';
  const entries = c.annualPaymentDates ?? [];
  if (!entries.length) return '請設定年繳收款排程。';
  if (entries.some((e) => !isDate(e.date) || !Number.isSafeInteger(e.amount) || e.amount <= 0))
    return '請補齊年繳日期與正整數金額。';
  if (entries.some((e) => e.date < c.startDate || e.date > c.endDate))
    return '年繳應收日須在租期內，提前收到的款項可指定抵扣期別。';
  if (!isDate(c.startDate) || !isDate(c.endDate)) return '請確認租期。';
  const start = startOfDay(c.startDate);
  for (let year = 0; year < 100; year++) {
    const from = localDate(addMonths(start, 12 * year));
    const until = dayBefore(addMonths(start, 12 * (year + 1)));
    if (from > c.endDate) break;
    const billed = entries.filter((e) => e.date >= from && e.date <= until).reduce((s, e) => s + e.amount, 0);
    if (!billed) return `第 ${year + 1} 租約年度缺少排程。`;
    if (until <= c.endDate && billed !== annualTotal(c)) {
      return `第 ${year + 1} 租約年度應收 $${annualTotal(c).toLocaleString()}，排程合計 $${billed.toLocaleString()}，請調整分期金額。`;
    }
  }
  return '';
}

export function updateAnnualDefault(before: Contract, after: Contract) {
  const entries = before.annualPaymentDates ?? [];
  if (
    before.paymentCycle !== PaymentCycle.ANNUALLY ||
    entries.length !== 1 ||
    entries[0].amount !== annualTotal(before)
  )
    return after;
  return { ...after, annualPaymentDates: [{ ...entries[0], amount: annualTotal(after) }] };
}

export function editIssue(before: Contract | undefined, next: Contract, today = localDate()) {
  const issue = annualIssue(next);
  if (issue) return issue;
  if (!before) return '';
  if (before.settlement) return '押金已結算，請保留原合約。';
  const periods = calculateRentPeriods(next);
  const previous = calculateRentPeriods(before);
  const hasHistory = before.paymentRecords.length || before.startDate <= today || before.rates?.length;
  if (
    hasHistory &&
    (before.startDate !== next.startDate ||
      before.paymentCycle !== next.paymentCycle ||
      before.propertyId !== next.propertyId ||
      before.tenantId !== next.tenantId ||
      before.rentAmount !== next.rentAmount ||
      before.paymentDueDay !== next.paymentDueDay)
  )
    return '合約已生效或有收款，請使用調租或續約，保留原始租金、租期起點及對象。';
  if (next.rates?.some((r) => !periods.some((p) => localDate(p.startDate) === r.date)))
    return '調租日期已超出租期，請先取消未生效的調租。';
  for (const record of next.paymentRecords) {
    const index = (record.periodNumber ?? 0) - 1;
    if (
      index >= 0 &&
      (!periods[index] || (previous[index] && +periods[index].dueDate !== +previous[index].dueDate))
    ) {
      return '收款指定的期別將消失或變更，請先在合約詳情重新分配收款。';
    }
    const applied = (list: typeof periods) =>
      list
        .flatMap((p) => p.allocations)
        .reduce((sum, a) => sum + (a.payment.id === record.id ? a.amount : 0), 0);
    if (applied(periods) < applied(previous)) return '修改後會有收款無法抵扣，請先核對退款或重新分配。';
  }
  if (
    before.paymentCycle === PaymentCycle.ANNUALLY &&
    !annualIssue(before) &&
    previous.some(
      (p, i) =>
        (p.isPaid || localDate(p.dueDate) < today) &&
        (!periods[i] ||
          +periods[i].dueDate !== +p.dueDate ||
          (periods[i].amount !== p.amount &&
            (p.isPaid || !!before.annualDiscount === !!next.annualDiscount))),
    )
  ) {
    return '已到期或已繳清的年繳排程不可回溯修改。';
  }
  return '';
}

export function renew(c: Contract): Contract {
  const start = startOfDay(c.endDate);
  start.setDate(start.getDate() + 1);
  const startDate = localDate(start);
  const next: Contract = {
    id: '',
    contractInternalId: `${c.contractInternalId}-${startDate.slice(0, 7)}`,
    renewedFrom: c.id,
    tenantId: c.tenantId,
    propertyId: c.propertyId,
    startDate,
    endDate: dayBefore(addMonths(start, 12)),
    rentAmount: rateAt(c, c.endDate),
    paymentCycle: c.paymentCycle,
    paymentDueDay: c.paymentDueDay,
    annualDiscount: c.annualDiscount,
    paymentRecords: [],
    deposit: 0,
    depositReturned: 0,
  };
  if (next.paymentCycle === PaymentCycle.ANNUALLY)
    next.annualPaymentDates = [{ date: startDate, amount: annualTotal(next) }];
  return next;
}

export function settle(c: Contract, input: Settlement, today = localDate()): Contract {
  if (c.settlement || !isDate(input.date) || input.date < c.endDate || input.date > today)
    throw new Error('請先確認退租日。結算日期須介於合約結束日與今天之間。');
  if (annualIssue(c) || c.paymentRecords.some((r) => !r.isConfirmed || r.paymentDate > input.date))
    throw new Error('請先核對年繳排程、待確認收款及結算日期。');
  const amounts = [input.rent, input.utilities, input.damage, input.refund];
  if (
    amounts.some((n) => !Number.isSafeInteger(n) || n < 0) ||
    amounts.reduce((a, b) => a + b, 0) !== heldDeposit(c)
  )
    throw new Error('扣抵與退款合計須等於剩餘押金。');
  if ((input.utilities || input.damage) && !input.notes.trim()) throw new Error('請填寫扣款原因。');
  const periods = calculateRentPeriods(c, startOfDay(input.date));
  if (
    periods.reduce((s, p) => s + p.amount - p.balance, 0) !==
    c.paymentRecords.reduce((s, p) => s + p.amount, 0)
  )
    throw new Error('仍有未分攤收款，請先核對。');
  let next = c;
  let left = input.rent;
  for (const p of periods) {
    const amount = Math.min(left, p.balance);
    if (amount)
      next = recordPayment(next, {
        id: crypto.randomUUID(),
        paymentDate: input.date,
        amount,
        method: '押金抵租',
        isConfirmed: true,
        periodNumber: p.periodNumber,
        depositOffset: true,
      });
    left -= amount;
  }
  if (left) throw new Error('押金抵租不可超過待收租金。');
  return { ...next, depositReturned: (c.depositReturned ?? 0) + input.refund, settlement: input };
}

export function removeReceipt(c: Contract, id: string, reason: string): Contract {
  const record = c.paymentRecords.find((r) => r.id === id);
  if (!record || record.depositOffset || c.settlement) throw new Error('已結算的款項不可移除。');
  return {
    ...c,
    paymentRecords: c.paymentRecords.filter((r) => r.id !== id),
    removedPayments: [...(c.removedPayments ?? []), { date: localDate(), record, reason }],
  };
}
