// Date rules are by calendar day in India time, matching what users pick in the date inputs.
const IST = 'Asia/Kolkata';

// 'YYYY-MM-DD' for a value; a plain date string from a date input is taken as-is.
const istDay = (value) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-CA', { timeZone: IST });
};

const todayIst = () => istDay(new Date());

const isValidDate = (value) => value !== undefined && value !== null && value !== '' && istDay(value) !== null;

// True when the value is a valid date earlier than today (India time).
const isBeforeToday = (value) => isValidDate(value) && istDay(value) < todayIst();

module.exports = { istDay, todayIst, isValidDate, isBeforeToday };
