export const checkNumberHelper = (
  value: number,
  defaultValue: number,
): number => {
  if (!value || isNaN(value)) return defaultValue;
  if (typeof value === 'string') return Number(value);
  return value;
};
