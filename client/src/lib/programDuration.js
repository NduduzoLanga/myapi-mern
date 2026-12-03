export const getProgramDurationMonths = (program) => {
  const tuitionCents = Math.round(Number(program?.programCost) * 100);
  const installmentCents = Math.round(Number(program?.monthlyInstallment) * 100);
  if (!Number.isFinite(tuitionCents) || !Number.isFinite(installmentCents) || tuitionCents <= 0 || installmentCents <= 0) {
    return null;
  }
  return Math.ceil(tuitionCents / installmentCents) + 1;
};
