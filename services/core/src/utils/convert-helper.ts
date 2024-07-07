export const checkNumberHelper = (
  value: number,
  defaultValue: number,
): number => {
  if (!value || isNaN(value)) return defaultValue;
  return value;
};
